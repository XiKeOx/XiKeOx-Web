# XiKeOx-Web 应用

本目录是西科牛平台的 Next.js 应用。客户端与管理端由同一个应用承载, 单进程、单端口, 管理端以 `/admin` 前缀内嵌。

## 快速开始

安装依赖:

```bash
pnpm install --frozen-lockfile
```

准备本机配置, 首次使用时从示例复制:

```bash
cp .env.example .env
```

`.env` 指定监听地址与端口, 其余可选变量见下文环境变量一节。`.env` 不进入版本库, `.env.example` 需要提交。

开发模式:

```bash
pnpm dev
```

`pnpm dev` 与 `pnpm start` 都经由 `scripts/serve.mjs` 读取 `.env` 中的 `HOST` 与 `PORT`, 默认 `127.0.0.1:25011`。

浏览器打开 [http://127.0.0.1:25011](http://127.0.0.1:25011), 未登录会进入登录页; 正式页面全部使用真实接口与账号体系。
只查看求助流程时可在登录页进入 [演示入口](/demo), 演示数据仅保存在当前浏览器, 不影响正式数据。

生产模式:

```bash
pnpm build
pnpm start
```

临时覆盖监听参数时直接透传命令行参数, 此时以命令行取值为准:

```bash
pnpm dev -- -H 0.0.0.0 -p 3000
```

类型检查:

```bash
pnpm exec tsc --noEmit
```

端口与监听地址的完整约定见 `../docs/spec/产物运行时细节约定.md`。若 Windows 环境未能安装 Next.js 原生 SWC 组件, 可使用 `--webpack` 回退。

## 角色与权限

|:---:|:---:|:---|
| 角色 | 标识 | 权限概要 |
| 普通用户 | user | 发布求助, 接单, 执行, 确认完成, 提交举报与工单, 查看本人数据 |
| 审核员 | reviewer | 求助审核, 举报与工单处置, 违规求助下架, 查看对应层级日志 |
| 管理员 | admin | 账号治理, 求助治理, 审计查询, 举报与申诉处置, 查看管理级及以下日志 |
| 开发者 | developer | 全部权限, 账号创建, 系统运维, 查看全部层级日志 |

- 业务能力仅普通用户与开发者持有; 审核员与管理员不能发布求助或接单
- 注册只能生成普通用户; 其他账号由开发者创建, 使用临时口令并强制首次改密
- 开发者凭证只来自 `src/lib/server/developer.config.ts`, 通过 `/developer/login` 独立登录; 普通学号登录拒绝开发者角色
- 数据库只为开发者保留一条不可登录的技术身份行, 用于外键, 通知, 审核留痕与会话; 账号列表不展示该身份
- 开发者登录成功会撤销该账号此前全部会话并写入登录审计; 开发者口令只能通过后端配置与 `pwd.html` 重新生成密文, 前端不提供任何改密入口
- 管理员只能在普通用户与审核员之间调整角色, 不能操作本人、管理员与开发者账号
- 停用账号仍可登录, 但只获得受限会话, 仅能提交申诉与查看本人工单和通知

## 页面与操作

用户端:

|:---:|:---:|
| 页面 | 路径 |
| 登录 / 注册 / 改密 / 申诉 | `/login` `/register` `/password` `/appeal` |
| 开发者登录 | `/developer/login` |
| 个人设置 | `/settings` |
| 求助大厅 / 发布 / 我的求助 / 详情 / 修改 | `/tasks` `/tasks/new` `/my-tasks` `/tasks/[id]` `/tasks/[id]/edit` |
| 个人主页 | `/profile/[id]` |
| 演示入口 | `/demo` `/demo/tasks/new` `/demo/tasks/[id]` `/demo/my-tasks` |
| 我的工单 / 新建 / 详情 | `/tickets` `/tickets/new` `/tickets/[id]` |
| 通知中心 / 私信 | `/notifications` `/messages` `/messages/[id]` |

管理端:

|:---:|:---:|
| 页面 | 路径 |
| 工作台 | `/admin` |
| 审核工作台 | `/admin/review` |
| 工单中心 | `/admin/tickets` `/admin/tickets/[id]` |
| 账号管理 | `/admin/users` |
| 创建账号 | `/admin/users/new` |
| 重置密码 | `/admin/users/[id]/reset-password` |
| 求助管理 | `/admin/tasks` |
| 审计日志 | `/admin/audit` |
| 分级日志 | `/admin/logs` |
| 个人设置 | `/admin/settings` |
| 系统运维 | `/admin/system` |

管理端入口按角色裁剪, 未授权路径在布局与接口两处拒绝。用户端页面不出现任何管理端链接。

## 求助流程

```
发布 -> 待审核 -> 审核通过 -> 待接单 -> 已接单 -> 进行中 -> 待确认 -> 已完成
     -> 待审核期间发布者可修正内容
                 -> 审核驳回 -> 已驳回 -> 发布者修改后重新提交 -> 待审核
待接单超过期望送达时间 -> 已取消(系统自动下架)
```

- 列表与详情按角色裁剪字段; 物品说明, 送达凭证与取消原因只对参与方与处理角色可见
- 接单使用单条原子 UPDATE 保证同一求助只被接取一次
- 取消按状态规则限制发起人; 审核员与管理员可从审核或工单处置入口下架违规求助
- 求助审核通过或驳回都必须填写意见; 驳回后发布者可修改并重新提交
- 待审核求助在审核前允许发布者修正内容, 修改不会重复提醒审核队列
- 超过期望送达时间仍未接单的求助由服务进程按分钟自动下架, 接单与大厅同步拦截过期求助
- 接单与进行中的求助在期望送达前 30 分钟内提醒接单者一次, 求助详情展示剩余时间
- 待确认超过 24 小时的求助提醒发布者确认一次
- 已完成求助由发布者与接单者各互评一次, 评分与标签汇总到个人主页, 评价不可修改

## 工单流程

|:---:|:---:|:---:|
| 类型 | 默认职责 | 说明 |
| 举报 report | 审核员 | 求助或账号违规, 管理员与开发者可查看并介入 |
| 账号申诉 appeal | 管理员 | 停用账号在受限会话中提交 |
| 求助争议 dispute | 管理员 | 求助参与方对交付结果有异议 |
| 认证申请 verify | 审核员 | 默认关闭, 由功能开关启用 |
| 系统反馈 feedback | 开发者 | 缺陷与使用建议 |

状态: 待受理 - 处理中 - 待补充 - 已解决 - 已关闭, 另有已驳回与已撤销。认领为原子更新, 同一工单只有一名处理人; 已解决可由提交人重新打开一次, 也可复制为新工单; 开发者可代建任意工单。

## 通知与私信

- 系统通知按职责路由: 新举报只通知审核员, 管理员与开发者可查看但不默认通知
- 站内信分求助会话, 工单会话与员工会话; 用户之间只能在共同求助或工单内通信
- 导航红点由服务端聚合未读通知与未读会话, 面板读取 `/api/notifications`

## 服务端组成

|:---:|:---|
| 文件 | 职责 |
| `lib/server/config.ts` | 会话, 求助编号, 口令与数据库默认值 |
| `lib/server/db.ts` | 嵌入式 PostgreSQL 生命周期, 连接池与迁移执行 |
| `lib/server/auth.ts` | 口令派生, 会话签发与读取 |
| `lib/server/authz.ts` | 登录, 账号状态与角色判定 |
| `lib/server/audit.ts` | 业务审计写入 |
| `lib/server/tasks-service.ts` | 求助状态机, 可见性与原子操作 |
| `lib/server/ticket-service.ts` | 工单创建, 流转, 认领, 复制与代建 |
| `lib/server/review-service.ts` | 审核队列, 审核判定与违规下架 |
| `lib/server/task-review-service.ts` | 求助互评提交, 明细读取与评分汇总 |
| `lib/server/profile-service.ts` | 个人主页的求助统计与信用汇总 |
| `lib/server/tasks/events.ts` | 求助事件写入与处理记录读取 |
| `lib/server/tasks/expiry.ts` | 超时求助扫描, 到期提醒与自动下架 |
| `lib/server/rate-limit.ts` | 登录失败限流 |
| `lib/server/users-service.ts` | 账号治理与审计检索 |
| `lib/server/mailer.ts` | SMTP 邮件发送与署名 |
| `lib/server/password.config.ts` | 普通用户口令的系统固定盐 |
| `lib/server/developer.config.ts` | 开发者用户名, 专属盐, 注册时间与口令密文 |
| `lib/server/developer-auth.ts` | 开发者凭证校验 |
| `lib/server/developer-seed.ts` | 开发者技术身份引导 |
| `lib/server/email-verification.ts` | 邮箱验证码签发, 限频, 校验与消费 |
| `lib/server/notification-service.ts`, `message-service.ts` | 通知与私信 |
| `lib/server/logging/` | 分级日志, 落盘轮转与访问日志 |
| `lib/server/system-service.ts`, `settings.ts` | 健康检查与功能开关 |

## 接口清单

|:---:|:---|
| 分组 | 路径 |
| 认证 | `POST /api/auth/register` `login` `logout` `password`, `POST /api/auth/register/code`, `GET /api/auth/me` |
| 个人设置 | `GET/PATCH /api/account/email`, `POST /api/account/email/code` |
| 求助 | `GET/POST /api/tasks`, `GET/PATCH /api/tasks/[id]`, `claim` `cancel` `confirm` `progress` |
| 互评 | `GET/POST /api/tasks/[id]/reviews` |
| 处理记录 | `GET /api/tasks/[id]/events`, `GET /api/tasks/[id]/conversation` |
| 个人主页 | `GET /api/users/[id]/profile`, `GET /api/admin/staff` |
| 工单 | `GET/POST /api/tickets`, `GET /api/tickets/[id]`, `messages` `claim` `supplement` `resolve` `transfer` `close` `reopen` `cancel` `copy`, `POST /api/appeals` |
| 审核 | `GET /api/review/tasks`, `POST /api/review/tasks/[id]/decision`, `takedown` |
| 账号治理 | `GET /api/admin/users`, `POST /api/dev/users`, `PATCH /api/admin/users/[id]` `/api/dev/users/[id]`, `reset-password`(可传初始密码), `revoke-sessions` |
| 求助治理 | `GET /api/admin/tasks`, `POST /api/admin/tasks/[id]/force-cancel`, `DELETE /api/admin/tasks/[id]` |
| 工单中心 | `GET /api/admin/tickets`, `POST /api/dev/tickets` |
| 审计 | `GET /api/admin/audit` |
| 通知 | `GET /api/notifications`, `POST /api/notifications/read` |
| 私信 | `GET/POST /api/conversations`, `GET /api/conversations/[id]`, `messages`, `read` |
| 日志 | `GET /api/logs`, `stats`, `export`, `GET /api/dev/logs/files`, `files/[name]`, `POST /api/dev/logs/prune` |
| 系统 | `GET /api/dev/system`, `PATCH /api/dev/settings` |

接口成功返回 `{data: ...}`, 失败返回非 2xx 与 `{message: ...}`。

## 数据库

- 形态: 嵌入式 PostgreSQL, 由 `embedded-postgres` 随应用进程拉起与停止
- 数据目录: `src/.pgdata/`, 列入 git 忽略规则
- 基线结构: `db/schema.sql`; 增量迁移: `db/migrations/`, 启动时按版本执行并记录到 `schema_migrations`
- 表: users, sessions, tasks, task_events, task_reviews, tickets, ticket_messages, ticket_events, notifications, conversations, conversation_members, conversation_messages, audit_logs, settings
- 应用侧与数据库统一按 UTC 处理时间

## 系统日志

- 目录 `src/.logs/`, 每日一个 `app-YYYY-MM-DD.log`, 单文件 5MB 轮转, 默认保留 14 天或 14 个文件
- 记录为 JSONL, 字段含时间, 身份层级, 级别, 事件, 请求编号, 路径, 状态, 耗时, 操作者与错误堆栈
- 身份层级: system, admin, review, business, user; 高身份可查看同级与更低层级, 普通用户只能查看本人
- 面板 `/admin/logs` 按角色裁剪层级, 支持筛选, 实时跟随与导出; 原始文件仅开发者可下载与清理
- 敏感字段, 请求体与送达凭证原文不落盘

## 环境变量

配置来源依次为外部环境变量, `src/.env`, 内置默认值, 前者优先。

|:---:|:---:|
| 变量 | 说明 |
| `HOST` `PORT` | 应用监听地址与端口, 由 `scripts/serve.mjs` 读取, dev 与 start 共用; 默认 `127.0.0.1:25011` |
| `PGPORT` `PGDATA_DIR` | 数据库端口与数据目录 |
| `LOG_LEVEL` `LOG_DIR` `LOG_MAX_BYTES` `LOG_RETENTION_DAYS` `LOG_MAX_FILES` `LOG_RING_SIZE` `LOG_ACCESS` | 日志级别, 目录, 轮转与保留 |
| `COOKIE_INSECURE` | 设为 `1` 时本地 http 调试可关闭 Cookie 的 secure 标记 |
| `EMAIL_VERIFICATION_ENABLED` | 邮箱验证开关; 键或值缺失时按 false, 仅 true/1 启用; 关闭后注册免邮箱与验证码, 更换邮箱只需当前口令 |
| `SMTP_HOST` `SMTP_PORT` `SMTP_SECURE` | 邮件服务器地址, 端口与是否隐式 TLS; 默认 465 与 true |
| `SMTP_USER` `SMTP_PASSWORD` `SMTP_FROM` | 发件账号, 口令与发件地址; 未配置时验证码接口返回 502 |

## 目录组织

```
src/
├── app/                页面与接口
│   ├── (auth)/         登录, 注册, 改密, 申诉
│   ├── (user)/         用户端页面
│   ├── (admin)/        管理端页面, 对外前缀 /admin
│   └── api/            服务层接口
├── components/         用户端与管理端交互组件
├── lib/                角色, 求助模型, 客户端适配与服务层
├── db/                 数据库基线与迁移
├── scripts/            启动器, 读取 .env 后拉起 next dev 或 next start
├── .logs/              运行期日志目录(不提交)
├── .env                本机运行配置(不提交)
├── .env.example        运行配置示例(需要提交)
├── public/             静态资源
├── proxy.ts            页面级乐观登录校验
└── 配置文件
```

## 已知边界

- 未实现在线支付, 邮件与浏览器推送
- 互评只做展示, 不提供修改, 删除, 追评与信用分换算, 也没有公开排行榜
- 个人主页只展示汇总与最近评价, 不提供完整求助历史列表
- 演示入口独立于正式站点, 只覆盖求助发布与接取, 保留普通用户双身份; 不覆盖审核, 工单, 通知, 私信与互评
- 认证申请工单默认关闭, 需要在系统运维页开启
- 注册与邮箱变更依赖外部 SMTP; 未提供通过邮箱找回口令的流程
- 邮件只用于验证码, 不发送求助, 工单或通知类的订阅邮件
- 关闭邮箱验证后, 注册与更换邮箱不再校验邮件, 但邮箱字段与唯一性仍然保留
- 日志面板不展示业务审计表, 两者职责分离

## 技术栈

`Next.js 16.3.5` + `React 19.2.8` + `Tailwind CSS 4` + `PostgreSQL`(嵌入式), 包管理器为 `pnpm`。

## 开发检查

```bash
pnpm exec tsc --noEmit
pnpm lint
pnpm build
```

接口冒烟在应用启动后于 src/ 下执行, 提供开发者账号可跑完整检查, 会写入带 `smoke` 前缀的测试记录:

```bash
SMOKE_DEV_USER=dev SMOKE_DEV_PASSWORD=<开发者口令> node ../scripts/smoke-api.mjs
```

页面支持桌面及手机, 保留键盘焦点, 表单错误关联与减少动态效果设置, 按项目规范隐藏滚动条, 仍可正常滚动。

前端实现: 韩萱宁 / 项目作者: XiKeOx
