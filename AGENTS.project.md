# 项目信息

> 本文件按 AGENTS.md 第二部项目信息模板启用, 只记录本项目的实际信息; 守则与行为规则仍以 AGENTS.md 为准。

## 概述

- 项目名称: XiKeOx-Web, 中文名西科牛
- 产品定位: 校内学生跑腿互助平台, 普通用户发布代取, 代送, 代买类小需求, 由顺路的同学接单完成, 费用线下当面结算
- 交付形态: 客户端与管理端由同一个 Next.js 应用承载, 单进程单端口, 管理端以 `/admin` 前缀内嵌
- 项目性质: 课程实践项目, 当前工作版本 `v0.2.0`
- 角色: 普通用户, 审核员, 管理员, 开发者; 业务能力仅普通用户与开发者持有
- 运行数据: 嵌入式 PostgreSQL 随应用进程起停, 业务数据只落在 `src/.pgdata/`

## 技术栈

| 技术项 | 取值 | 说明 |
|:---:|:---:|:---:|
| 语言环境 | `Node.js v24.21.0 LTS` | 服务端与构建工具链 |
| 前后端框架 | `Next.js v16.3.5` | App Router, 页面与接口同进程 |
| UI 运行时 | `React 19.2.8` | 客户端组件 |
| 样式 | `Tailwind CSS 4` 与全局 CSS | 全局样式集中在 `src/app/globals.css` |
| 数据库 | `PostgreSQL 17` | 嵌入式部署, 由 `embedded-postgres` 托管 |
| 数据访问 | `pg` 连接池 | 事务与行锁在服务层显式管理 |
| 包管理器 | `pnpm` | 锁文件为 `src/pnpm-lock.yaml` |

## 架构

### 分层

| 层 | 位置 | 职责 |
|:---:|:---:|:---:|
| 页面 | `src/app/` | 路由分组, 服务端布局鉴权与页面装配 |
| 交互组件 | `src/components/` | 客户端交互, 只做体验判定, 不作为权限边界 |
| 客户端适配 | `src/lib/client/` | 接口封装, 响应校验, 演示数据 |
| 接口路由 | `src/app/api/` | 参数读取, 鉴权入口, 调用服务层并统一信封 |
| 服务层 | `src/lib/server/` | 业务规则, 状态机, 事务, 审计与通知 |
| 数据层 | `src/lib/server/db.ts`, `src/db/` | 连接池, 迁移执行, 基线与增量结构 |

### 鉴权与权限

- 登录成功后签发随机会话 Cookie `xikeox_session`, 会话落在 `sessions` 表, 有效期 7 天
- `src/proxy.ts` 只做乐观校验: 检查会话 Cookie 是否存在, 不查询数据库
- 页面布局按会话读取真实身份, 处理强制改密, 停用账号与角色跳转
- 接口统一经 `src/lib/server/authz.ts` 判定, 页面隐藏不作为权限边界
- 角色或账号状态变更后清除该账号全部会话
- 只有存在的账号在口令错误时计数; 连续失败达到上限后暂时拒绝登录, 限流在进程内计数
- 页面与接口统一添加基础安全响应头, 不依赖反向代理配置

### 注册与邮箱

- 自助注册必须填写学号, 昵称, 邮箱与一次性验证码, 邮箱全局唯一
- 验证码通过外部 SMTP 发送, 6 位数字, 10 分钟内有效, 同一验证码最多尝试 5 次
- 邮箱验证由 `EMAIL_VERIFICATION_ENABLED` 控制, 键或值缺失时按关闭处理; 关闭后注册免邮箱, 换邮箱只需口令
- 个人设置支持更换邮箱, 需要新邮箱验证码与当前口令, 成功后清除其他设备会话

### 数据

- 基线结构 `src/db/schema.sql`, 增量迁移 `src/db/migrations/`, 启动时按版本执行并记录到 `schema_migrations`
- 时间列统一 `TIMESTAMPTZ`, 应用侧与数据库统一按 UTC 处理, 展示时转换为 Asia/Shanghai
- 任务状态机: 待审核, 待接单, 已接单, 进行中, 待确认, 已完成, 已取消, 已驳回
- 任务事件表记录每次状态迁移, 任务详情以时间线展示处理记录

### 日志与审计

- 分级系统日志: `src/lib/server/logging/`, JSONL 落盘 `src/.logs/`, 按身份层级裁剪可见范围
- 业务审计: `audit_logs` 表, 与业务写操作同事务追加, 不提供删除入口

## 目录结构

```text
XiKeOx-Web/
├── .gitignore      # 工程级 git 忽略规则
├── .skills/        # 开发时 Agent 使用的 SKILL 集合
├── AGENTS.md       # Agent 开发协作守则
├── AGENTS.project.md # 项目信息文档(本文件)
├── CONTRIBUTING.md # 贡献流程指引
├── COPYRIGHT       # 版权文件
├── LICENSE         # 许可证文件
├── README.md       # 主 README 文档
├── docs/           # 项目文档
├── scripts/        # 辅助脚本
└── src/            # Next.js 应用, 内部结构见 src/README.md
```

## 工作流程

### 任务闭环

```text
发布 -> 待审核 -> 审核通过 -> 待接单 -> 已接单 -> 进行中 -> 待确认 -> 已完成
                 -> 审核驳回 -> 已驳回 -> 发布者修改后重新提交 -> 待审核
待接单超过期望送达时间 -> 已取消(系统自动下架)
```

- 发布与接单要求账号正常, 已通过校内认证, 且具备业务角色
- 接单使用单条原子 UPDATE, 并发请求只有一条命中
- 审核通过与驳回都必须填写意见; 驳回后发布者可修改并重新提交
- 取消按状态规则限制发起人; 审核员与管理员可从审核或工单处置入口下架违规任务
- 待接单任务超过期望送达时间自动下架; 已接单与进行中的任务在到期前 30 分钟提醒接单者

### 开发者登录

- 开发者凭证只来自 `src/lib/server/developer.config.ts`, 不写入数据库, 不通过环境变量注入
- 登录入口 `/developer/login` 要求用户名与口令, 普通学号登录拒绝开发者角色
- 数据库只保留一条不可登录的技术身份行, 用于外键, 通知, 审核留痕与会话
- 开发者口令只能通过同目录 `pwd.html` 重新生成密文并由后端配置替换, 前端不提供改密

### 工单流转

```text
待受理 -> 处理中 -> 待补充 -> 处理中 -> 已解决 -> 已关闭
        -> 已驳回
待受理 -> 已撤销(提交人撤回)
```

- 类型: 举报, 账号申诉, 任务争议, 认证申请, 系统反馈; 每类按职责路由到审核员, 管理员或开发者
- 认领为原子更新, 同一工单只有一名处理人; 已解决可由提交人重新打开一次, 也可复制为新工单
- 每次流转写入 `ticket_events`, 通知按职责分层投递

### 完成互评

- 任务进入已完成状态后, 发布者与接单者各可提交一次评价, 包含 1 到 5 星评分, 标签与可选说明
- 评价写入 `task_reviews`, 同一条任务同一评价人只能提交一次, 提交后不可修改
- 评价汇总用于用户公开主页的信用展示, 任务详情展示双方评价
- 个人主页只展示昵称, 角色, 任务统计与评分汇总, 不展示学号与联系方式

## 开发时配置文件

| 文件 | 说明 |
|:---:|:---:|
| `src/package.json` | 依赖, 脚本与包管理器版本 |
| `src/next.config.ts` | Next.js 配置, 外部包白名单 |
| `src/tsconfig.json` | TypeScript 严格模式与路径别名 `@/*` |
| `src/eslint.config.mjs` | ESLint 规则入口 |
| `src/postcss.config.mjs` | Tailwind CSS 4 的 PostCSS 接入 |
| `src/.env.example` | 运行配置示例, 需要提交 |
| `src/.env` | 本机运行配置, 不提交 |
| `src/db/schema.sql` | 数据库基线结构 |
| `src/db/migrations/` | 增量迁移文件, 只追加不修改 |

## 设计细节

| 细节 | 取值 | 落地位置 |
|:---:|:---:|:---:|
| 项目产物形态 | 单体 Next.js 应用, 无独立后端进程 | `src/package.json`, `src/scripts/serve.mjs` |
| 应用监听地址与端口 | `127.0.0.1:25011`, 可用 `.env` 覆盖 | `src/scripts/serve.mjs`, `src/.env.example` |
| 数据库监听地址与端口 | `127.0.0.1:25010` | `src/lib/server/config.ts` 的 `DB_DEFAULTS` |
| 数据库数据目录 | `src/.pgdata/`, 不提交 | `src/lib/server/config.ts` 的 `DB_DEFAULTS` |
| 会话凭证名称与有效期 | `xikeox_session`, 7 天 | `src/lib/server/config.ts` |
| 任务编号外观 | 前缀 `XKO-`, 随机段 4 字节 | `src/lib/server/config.ts` |
| 送达凭证大小上限 | 5MB | `src/lib/server/config.ts` 的 `PROOF_MAX_BYTES` |
| 登录失败限流 | 15 分钟内 5 次失败, 拦截 15 分钟 | `src/lib/server/rate-limit.ts` |
| 口令长度 | 6 到 64 位 | `src/lib/server/config.ts` |
| 普通用户口令摘要 | SHA-512(系统固定盐 + 注册时间秒级 ISO + 口令), 保存 `s2$摘要` | `src/lib/server/auth.ts`, `src/lib/server/password.config.ts` |
| 旧口令兼容 | `s1# 项目信息

> 本文件按 AGENTS.md 第二部项目信息模板启用, 只记录本项目的实际信息; 守则与行为规则仍以 AGENTS.md 为准。

## 概述

- 项目名称: XiKeOx-Web, 中文名西科牛
- 产品定位: 校内学生跑腿互助平台, 普通用户发布代取, 代送, 代买类小需求, 由顺路的同学接单完成, 费用线下当面结算
- 交付形态: 客户端与管理端由同一个 Next.js 应用承载, 单进程单端口, 管理端以 `/admin` 前缀内嵌
- 项目性质: 课程实践项目, 当前工作版本 `v0.2.0`
- 角色: 普通用户, 审核员, 管理员, 开发者; 业务能力仅普通用户与开发者持有
- 运行数据: 嵌入式 PostgreSQL 随应用进程起停, 业务数据只落在 `src/.pgdata/`

## 技术栈

| 技术项 | 取值 | 说明 |
|:---:|:---:|:---:|
| 语言环境 | `Node.js v24.21.0 LTS` | 服务端与构建工具链 |
| 前后端框架 | `Next.js v16.3.5` | App Router, 页面与接口同进程 |
| UI 运行时 | `React 19.2.8` | 客户端组件 |
| 样式 | `Tailwind CSS 4` 与全局 CSS | 全局样式集中在 `src/app/globals.css` |
| 数据库 | `PostgreSQL 17` | 嵌入式部署, 由 `embedded-postgres` 托管 |
| 数据访问 | `pg` 连接池 | 事务与行锁在服务层显式管理 |
| 包管理器 | `pnpm` | 锁文件为 `src/pnpm-lock.yaml` |

## 架构

### 分层

| 层 | 位置 | 职责 |
|:---:|:---:|:---:|
| 页面 | `src/app/` | 路由分组, 服务端布局鉴权与页面装配 |
| 交互组件 | `src/components/` | 客户端交互, 只做体验判定, 不作为权限边界 |
| 客户端适配 | `src/lib/client/` | 接口封装, 响应校验, 演示数据 |
| 接口路由 | `src/app/api/` | 参数读取, 鉴权入口, 调用服务层并统一信封 |
| 服务层 | `src/lib/server/` | 业务规则, 状态机, 事务, 审计与通知 |
| 数据层 | `src/lib/server/db.ts`, `src/db/` | 连接池, 迁移执行, 基线与增量结构 |

### 鉴权与权限

- 登录成功后签发随机会话 Cookie `xikeox_session`, 会话落在 `sessions` 表, 有效期 7 天
- `src/proxy.ts` 只做乐观校验: 检查会话 Cookie 是否存在, 不查询数据库
- 页面布局按会话读取真实身份, 处理强制改密, 停用账号与角色跳转
- 接口统一经 `src/lib/server/authz.ts` 判定, 页面隐藏不作为权限边界
- 角色或账号状态变更后清除该账号全部会话
- 只有存在的账号在口令错误时计数; 连续失败达到上限后暂时拒绝登录, 限流在进程内计数
- 页面与接口统一添加基础安全响应头, 不依赖反向代理配置

### 注册与邮箱

- 自助注册必须填写学号, 昵称, 邮箱与一次性验证码, 邮箱全局唯一
- 验证码通过外部 SMTP 发送, 6 位数字, 10 分钟内有效, 同一验证码最多尝试 5 次
- 邮箱验证由 `EMAIL_VERIFICATION_ENABLED` 控制, 键或值缺失时按关闭处理; 关闭后注册免邮箱, 换邮箱只需口令
- 个人设置支持更换邮箱, 需要新邮箱验证码与当前口令, 成功后清除其他设备会话

### 数据

- 基线结构 `src/db/schema.sql`, 增量迁移 `src/db/migrations/`, 启动时按版本执行并记录到 `schema_migrations`
- 时间列统一 `TIMESTAMPTZ`, 应用侧与数据库统一按 UTC 处理, 展示时转换为 Asia/Shanghai
- 任务状态机: 待审核, 待接单, 已接单, 进行中, 待确认, 已完成, 已取消, 已驳回
- 任务事件表记录每次状态迁移, 任务详情以时间线展示处理记录

### 日志与审计

- 分级系统日志: `src/lib/server/logging/`, JSONL 落盘 `src/.logs/`, 按身份层级裁剪可见范围
- 业务审计: `audit_logs` 表, 与业务写操作同事务追加, 不提供删除入口

## 目录结构

```text
XiKeOx-Web/
├── .gitignore      # 工程级 git 忽略规则
├── .skills/        # 开发时 Agent 使用的 SKILL 集合
├── AGENTS.md       # Agent 开发协作守则
├── AGENTS.project.md # 项目信息文档(本文件)
├── CONTRIBUTING.md # 贡献流程指引
├── COPYRIGHT       # 版权文件
├── LICENSE         # 许可证文件
├── README.md       # 主 README 文档
├── docs/           # 项目文档
├── scripts/        # 辅助脚本
└── src/            # Next.js 应用, 内部结构见 src/README.md
```

## 工作流程

### 任务闭环

```text
发布 -> 待审核 -> 审核通过 -> 待接单 -> 已接单 -> 进行中 -> 待确认 -> 已完成
                 -> 审核驳回 -> 已驳回 -> 发布者修改后重新提交 -> 待审核
待接单超过期望送达时间 -> 已取消(系统自动下架)
```

- 发布与接单要求账号正常, 已通过校内认证, 且具备业务角色
- 接单使用单条原子 UPDATE, 并发请求只有一条命中
- 审核通过与驳回都必须填写意见; 驳回后发布者可修改并重新提交
- 取消按状态规则限制发起人; 审核员与管理员可从审核或工单处置入口下架违规任务
- 待接单任务超过期望送达时间自动下架; 已接单与进行中的任务在到期前 30 分钟提醒接单者

### 开发者登录

- 开发者凭证只来自 `src/lib/server/developer.config.ts`, 不写入数据库, 不通过环境变量注入
- 登录入口 `/developer/login` 要求用户名与口令, 普通学号登录拒绝开发者角色
- 数据库只保留一条不可登录的技术身份行, 用于外键, 通知, 审核留痕与会话
- 开发者口令只能通过同目录 `pwd.html` 重新生成密文并由后端配置替换, 前端不提供改密

### 工单流转

```text
待受理 -> 处理中 -> 待补充 -> 处理中 -> 已解决 -> 已关闭
        -> 已驳回
待受理 -> 已撤销(提交人撤回)
```

- 类型: 举报, 账号申诉, 任务争议, 认证申请, 系统反馈; 每类按职责路由到审核员, 管理员或开发者
- 认领为原子更新, 同一工单只有一名处理人; 已解决可由提交人重新打开一次, 也可复制为新工单
- 每次流转写入 `ticket_events`, 通知按职责分层投递

### 完成互评

- 任务进入已完成状态后, 发布者与接单者各可提交一次评价, 包含 1 到 5 星评分, 标签与可选说明
- 评价写入 `task_reviews`, 同一条任务同一评价人只能提交一次, 提交后不可修改
- 评价汇总用于用户公开主页的信用展示, 任务详情展示双方评价
- 个人主页只展示昵称, 角色, 任务统计与评分汇总, 不展示学号与联系方式

## 开发时配置文件

| 文件 | 说明 |
|:---:|:---:|
| `src/package.json` | 依赖, 脚本与包管理器版本 |
| `src/next.config.ts` | Next.js 配置, 外部包白名单 |
| `src/tsconfig.json` | TypeScript 严格模式与路径别名 `@/*` |
| `src/eslint.config.mjs` | ESLint 规则入口 |
| `src/postcss.config.mjs` | Tailwind CSS 4 的 PostCSS 接入 |
| `src/.env.example` | 运行配置示例, 需要提交 |
| `src/.env` | 本机运行配置, 不提交 |
| `src/db/schema.sql` | 数据库基线结构 |
| `src/db/migrations/` | 增量迁移文件, 只追加不修改 |

## 设计细节

| 细节 | 取值 | 落地位置 |
|:---:|:---:|:---:|
| 项目产物形态 | 单体 Next.js 应用, 无独立后端进程 | `src/package.json`, `src/scripts/serve.mjs` |
| 应用监听地址与端口 | `127.0.0.1:25011`, 可用 `.env` 覆盖 | `src/scripts/serve.mjs`, `src/.env.example` |
| 数据库监听地址与端口 | `127.0.0.1:25010` | `src/lib/server/config.ts` 的 `DB_DEFAULTS` |
| 数据库数据目录 | `src/.pgdata/`, 不提交 | `src/lib/server/config.ts` 的 `DB_DEFAULTS` |
| 会话凭证名称与有效期 | `xikeox_session`, 7 天 | `src/lib/server/config.ts` |
| 任务编号外观 | 前缀 `XKO-`, 随机段 4 字节 | `src/lib/server/config.ts` |
| 送达凭证大小上限 | 5MB | `src/lib/server/config.ts` 的 `PROOF_MAX_BYTES` |
| 登录失败限流 | 15 分钟内 5 次失败, 拦截 15 分钟 | `src/lib/server/rate-limit.ts` |
 scrypt 摘要继续可登录, 成功后升级为 `s2# 项目信息

> 本文件按 AGENTS.md 第二部项目信息模板启用, 只记录本项目的实际信息; 守则与行为规则仍以 AGENTS.md 为准。

## 概述

- 项目名称: XiKeOx-Web, 中文名西科牛
- 产品定位: 校内学生跑腿互助平台, 普通用户发布代取, 代送, 代买类小需求, 由顺路的同学接单完成, 费用线下当面结算
- 交付形态: 客户端与管理端由同一个 Next.js 应用承载, 单进程单端口, 管理端以 `/admin` 前缀内嵌
- 项目性质: 课程实践项目, 当前工作版本 `v0.2.0`
- 角色: 普通用户, 审核员, 管理员, 开发者; 业务能力仅普通用户与开发者持有
- 运行数据: 嵌入式 PostgreSQL 随应用进程起停, 业务数据只落在 `src/.pgdata/`

## 技术栈

| 技术项 | 取值 | 说明 |
|:---:|:---:|:---:|
| 语言环境 | `Node.js v24.21.0 LTS` | 服务端与构建工具链 |
| 前后端框架 | `Next.js v16.3.5` | App Router, 页面与接口同进程 |
| UI 运行时 | `React 19.2.8` | 客户端组件 |
| 样式 | `Tailwind CSS 4` 与全局 CSS | 全局样式集中在 `src/app/globals.css` |
| 数据库 | `PostgreSQL 17` | 嵌入式部署, 由 `embedded-postgres` 托管 |
| 数据访问 | `pg` 连接池 | 事务与行锁在服务层显式管理 |
| 包管理器 | `pnpm` | 锁文件为 `src/pnpm-lock.yaml` |

## 架构

### 分层

| 层 | 位置 | 职责 |
|:---:|:---:|:---:|
| 页面 | `src/app/` | 路由分组, 服务端布局鉴权与页面装配 |
| 交互组件 | `src/components/` | 客户端交互, 只做体验判定, 不作为权限边界 |
| 客户端适配 | `src/lib/client/` | 接口封装, 响应校验, 演示数据 |
| 接口路由 | `src/app/api/` | 参数读取, 鉴权入口, 调用服务层并统一信封 |
| 服务层 | `src/lib/server/` | 业务规则, 状态机, 事务, 审计与通知 |
| 数据层 | `src/lib/server/db.ts`, `src/db/` | 连接池, 迁移执行, 基线与增量结构 |

### 鉴权与权限

- 登录成功后签发随机会话 Cookie `xikeox_session`, 会话落在 `sessions` 表, 有效期 7 天
- `src/proxy.ts` 只做乐观校验: 检查会话 Cookie 是否存在, 不查询数据库
- 页面布局按会话读取真实身份, 处理强制改密, 停用账号与角色跳转
- 接口统一经 `src/lib/server/authz.ts` 判定, 页面隐藏不作为权限边界
- 角色或账号状态变更后清除该账号全部会话
- 只有存在的账号在口令错误时计数; 连续失败达到上限后暂时拒绝登录, 限流在进程内计数
- 页面与接口统一添加基础安全响应头, 不依赖反向代理配置

### 注册与邮箱

- 自助注册必须填写学号, 昵称, 邮箱与一次性验证码, 邮箱全局唯一
- 验证码通过外部 SMTP 发送, 6 位数字, 10 分钟内有效, 同一验证码最多尝试 5 次
- 邮箱验证由 `EMAIL_VERIFICATION_ENABLED` 控制, 键或值缺失时按关闭处理; 关闭后注册免邮箱, 换邮箱只需口令
- 个人设置支持更换邮箱, 需要新邮箱验证码与当前口令, 成功后清除其他设备会话

### 数据

- 基线结构 `src/db/schema.sql`, 增量迁移 `src/db/migrations/`, 启动时按版本执行并记录到 `schema_migrations`
- 时间列统一 `TIMESTAMPTZ`, 应用侧与数据库统一按 UTC 处理, 展示时转换为 Asia/Shanghai
- 任务状态机: 待审核, 待接单, 已接单, 进行中, 待确认, 已完成, 已取消, 已驳回
- 任务事件表记录每次状态迁移, 任务详情以时间线展示处理记录

### 日志与审计

- 分级系统日志: `src/lib/server/logging/`, JSONL 落盘 `src/.logs/`, 按身份层级裁剪可见范围
- 业务审计: `audit_logs` 表, 与业务写操作同事务追加, 不提供删除入口

## 目录结构

```text
XiKeOx-Web/
├── .gitignore      # 工程级 git 忽略规则
├── .skills/        # 开发时 Agent 使用的 SKILL 集合
├── AGENTS.md       # Agent 开发协作守则
├── AGENTS.project.md # 项目信息文档(本文件)
├── CONTRIBUTING.md # 贡献流程指引
├── COPYRIGHT       # 版权文件
├── LICENSE         # 许可证文件
├── README.md       # 主 README 文档
├── docs/           # 项目文档
├── scripts/        # 辅助脚本
└── src/            # Next.js 应用, 内部结构见 src/README.md
```

## 工作流程

### 任务闭环

```text
发布 -> 待审核 -> 审核通过 -> 待接单 -> 已接单 -> 进行中 -> 待确认 -> 已完成
                 -> 审核驳回 -> 已驳回 -> 发布者修改后重新提交 -> 待审核
待接单超过期望送达时间 -> 已取消(系统自动下架)
```

- 发布与接单要求账号正常, 已通过校内认证, 且具备业务角色
- 接单使用单条原子 UPDATE, 并发请求只有一条命中
- 审核通过与驳回都必须填写意见; 驳回后发布者可修改并重新提交
- 取消按状态规则限制发起人; 审核员与管理员可从审核或工单处置入口下架违规任务
- 待接单任务超过期望送达时间自动下架; 已接单与进行中的任务在到期前 30 分钟提醒接单者

### 开发者登录

- 开发者凭证只来自 `src/lib/server/developer.config.ts`, 不写入数据库, 不通过环境变量注入
- 登录入口 `/developer/login` 要求用户名与口令, 普通学号登录拒绝开发者角色
- 数据库只保留一条不可登录的技术身份行, 用于外键, 通知, 审核留痕与会话
- 开发者口令只能通过同目录 `pwd.html` 重新生成密文并由后端配置替换, 前端不提供改密

### 工单流转

```text
待受理 -> 处理中 -> 待补充 -> 处理中 -> 已解决 -> 已关闭
        -> 已驳回
待受理 -> 已撤销(提交人撤回)
```

- 类型: 举报, 账号申诉, 任务争议, 认证申请, 系统反馈; 每类按职责路由到审核员, 管理员或开发者
- 认领为原子更新, 同一工单只有一名处理人; 已解决可由提交人重新打开一次, 也可复制为新工单
- 每次流转写入 `ticket_events`, 通知按职责分层投递

### 完成互评

- 任务进入已完成状态后, 发布者与接单者各可提交一次评价, 包含 1 到 5 星评分, 标签与可选说明
- 评价写入 `task_reviews`, 同一条任务同一评价人只能提交一次, 提交后不可修改
- 评价汇总用于用户公开主页的信用展示, 任务详情展示双方评价
- 个人主页只展示昵称, 角色, 任务统计与评分汇总, 不展示学号与联系方式

## 开发时配置文件

| 文件 | 说明 |
|:---:|:---:|
| `src/package.json` | 依赖, 脚本与包管理器版本 |
| `src/next.config.ts` | Next.js 配置, 外部包白名单 |
| `src/tsconfig.json` | TypeScript 严格模式与路径别名 `@/*` |
| `src/eslint.config.mjs` | ESLint 规则入口 |
| `src/postcss.config.mjs` | Tailwind CSS 4 的 PostCSS 接入 |
| `src/.env.example` | 运行配置示例, 需要提交 |
| `src/.env` | 本机运行配置, 不提交 |
| `src/db/schema.sql` | 数据库基线结构 |
| `src/db/migrations/` | 增量迁移文件, 只追加不修改 |

## 设计细节

| 细节 | 取值 | 落地位置 |
|:---:|:---:|:---:|
| 项目产物形态 | 单体 Next.js 应用, 无独立后端进程 | `src/package.json`, `src/scripts/serve.mjs` |
| 应用监听地址与端口 | `127.0.0.1:25011`, 可用 `.env` 覆盖 | `src/scripts/serve.mjs`, `src/.env.example` |
| 数据库监听地址与端口 | `127.0.0.1:25010` | `src/lib/server/config.ts` 的 `DB_DEFAULTS` |
| 数据库数据目录 | `src/.pgdata/`, 不提交 | `src/lib/server/config.ts` 的 `DB_DEFAULTS` |
| 会话凭证名称与有效期 | `xikeox_session`, 7 天 | `src/lib/server/config.ts` |
| 任务编号外观 | 前缀 `XKO-`, 随机段 4 字节 | `src/lib/server/config.ts` |
| 送达凭证大小上限 | 5MB | `src/lib/server/config.ts` 的 `PROOF_MAX_BYTES` |
| 登录失败限流 | 15 分钟内 5 次失败, 拦截 15 分钟 | `src/lib/server/rate-limit.ts` |
 | `src/lib/server/auth.ts` |
| 开发者账号 | 凭证在配置文件中, 数据库仅保留技术身份行 | `src/lib/server/developer.config.ts`, `src/lib/server/developer-seed.ts` |
| 开发者密文生成 | 本地静态页面, 输入盐值, 注册时间与密码 | `src/lib/server/pwd.html` |
| 系统日志目录与保留 | `src/.logs/`, 单文件 5MB, 保留 14 天或 14 个文件 | `src/.env.example` 与 `src/lib/server/logging/config.ts` |
| 前端作者信息 | 由常量集中定义 | `src/lib/tasks.ts` 的 `FRONTEND_AUTHOR` 与 `PROJECT_AUTHOR` |
| 演示入口 | `/demo` 独立路由, 数据只写在浏览器 localStorage | `src/app/(demo)/demo/`, `src/components/demo-provider.tsx` |
| 邮件服务 | SMTP 环境变量配置, 正文末尾署名 `XiKeOx · 西科牛` | `src/lib/server/mailer.ts`, `src/lib/server/email-verification.ts` |
| 校园地点清单 | 集中定义的常量数组 | `src/lib/tasks.ts` 的 `CAMPUS_LOCATIONS` |

## 版本号索引

- 当前版本: `v0.2.0`
- 版本号出现位置: `README.md` 的版本徽章, `src/package.json` 的 `version`, `docs/v0.2.0-*.md` 的文档名与标题

## 快捷命令

以下命令均在 `src/` 下执行。

```text
pnpm install --frozen-lockfile     # 安装依赖
cp .env.example .env               # 首次准备本机配置
pnpm dev                           # 开发模式, 读取 .env 的 HOST 与 PORT
pnpm build                         # 生产构建
pnpm start                         # 生产模式启动
pnpm exec tsc --noEmit             # 类型检查
pnpm lint                          # 代码检查
```

## 辅助脚本

| 脚本 | 说明 |
|:---:|:---:|
| `src/scripts/serve.mjs` | 启动器, 解析 `.env` 并拉起 `next dev` 或 `next start`, 命令行参数优先 |
| `scripts/apply_sql.py` | 将 SQL 文件应用到数据库, 用于本地排查与数据修复 |
| `scripts/README.md` | 辅助脚本的功能与用法说明 |
