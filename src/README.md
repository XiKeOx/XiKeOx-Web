# XiKeOx-Web 应用

本目录是西科牛平台的 Next.js 应用。客户端与管理端由同一个应用承载,单进程、单端口。

## 快速开始

安装依赖:

```bash
pnpm install --frozen-lockfile
```

开发模式:

```bash
pnpm dev -p 25011
```

浏览器打开 [http://localhost:25011](http://localhost:25011),首页进入任务大厅

生产模式:

```bash
pnpm build
pnpm start --hostname 127.0.0.1 -p 25011
```

代码检查:

```bash
pnpm lint
```

生产模式下修改源码不会生效,需要重新执行构建。端口与监听地址的完整约定见 `../docs/spec/产物运行时细节约定.md`。

若 Windows 环境未能安装 Next.js 原生 SWC 组件,可使用框架提供的 Webpack 回退:

```powershell
pnpm dev --webpack --port 25011
pnpm build --webpack
pnpm start --hostname 127.0.0.1 --port 25011
```

## 页面与操作

| 页面 | 路径 | 功能 |
|:---:|:---:|:---:|
| 任务大厅 | `/tasks` | 代取、代送、代买筛选,标题/地点/编号搜索,排序,接单 |
| 发布任务 | `/tasks/new` | 地点、未来送达时间、费用精度及物品说明校验 |
| 我的任务 | `/my-tasks` | 查看本人发布或接取的任务,状态筛选及统计 |
| 任务详情 | `/tasks/[id]` | 查看进度,接单、开始配送、提交送达照片、确认完成、按规则取消 |

默认演示模式使用虚构任务和浏览器 localStorage,顶部可切换发布者林同学与跑腿员周同学

体验完整流程: 发布者发布任务 → 切换跑腿员并接单 → 详情中确认取件 → 上传送达照片 → 切回发布者确认完成

接单、进度变更、取消和重置使用原按钮两次点击确认,第二次需在3秒内点击

演示数据仅属于当前浏览器,清除浏览器数据会移除记录,可使用重置演示恢复示例

演示身份切换不是真实登录,浏览器存储和前端权限提示不构成服务端安全措施,也不保证多客户端原子接单

## 后端对接

设置公开环境变量后重新启动开发服务,生产构建时也须设置:

```powershell
$env:NEXT_PUBLIC_API_MODE = 'api'
pnpm dev --port 25011
```

恢复演示模式:

```powershell
Remove-Item Env:NEXT_PUBLIC_API_MODE -ErrorAction SilentlyContinue
pnpm dev --port 25011
```

接口模式调用同源 `/api` 并使用会话 Cookie,不会在接口失败时切换到虚构数据

传输与字段适配集中在 `lib/client/tasks-api.ts`

### 服务端组成

- `lib/server/config.ts`: 服务端常量,会话名称与有效期,任务编号外观,凭证与口令限制,数据库连接默认值
- `lib/server/db.ts`: 数据层唯一入口,嵌入式 PostgreSQL 实例生命周期与连接池管理
- `lib/server/auth.ts`: 口令派生与校验,会话签发与读取
- `lib/server/tasks-service.ts`: 任务业务,授权,参数校验,原子接单与状态迁移
- `app/api/`: 接口路由,成功返回 `{data: ...}`,错误返回非 2xx 与 `{message: ...}`

### 认证

- 学号即登录账号,口令以 scrypt 派生存储,注册时确定业务身份,默认视为已认证
- 会话凭证为 HttpOnly Cookie,有效期 7 天,过期即失效,不留宽限期
- 服务端自行完成身份校验、归属授权、参数校验、原子接单和状态迁移,禁止依赖客户端判断
- `/api/auth/register` 注册并登录, `/api/auth/login` 登录, `/api/auth/logout` 登出, `/api/auth/me` 当前用户

### 数据库

- 形态: PostgreSQL 嵌入式实例,由 `embedded-postgres` 随应用进程自动拉起与停止,无需安装或配置任何数据库服务
- 数据目录: `src/.pgdata/`(列入 git 忽略规则),首次运行自动初始化并应用 `db/schema.sql`,可重复执行
- 端口 `25010` 与库名等取值见 `lib/server/config.ts`,可通过环境变量 `PGPORT` `PGDATA_DIR` 覆盖
- 应用侧与数据库统一按 UTC 处理时间
- 结构定义位于 `db/schema.sql`,含用户表、会话表与任务表,可重复执行
- 数据目录承载唯一业务数据,注意备份; 生产环境同样使用嵌入式形态,形态说明见 `../docs/deploy/数据库形态-嵌入式PostgreSQL.md`

### 任务接口

| 接口 | 方法 | 说明 |
|:---:|:---:|:---:|
| `/api/tasks?scope=market` | GET | 待接单任务,非参与者隐藏物品说明等隐私字段 |
| `/api/tasks?scope=mine` | GET | 本人发布或接取的任务 |
| `/api/tasks` | POST | 发布任务,仅发布者,服务端复用 `lib/tasks.ts` 同一套校验规则 |
| `/api/tasks/[id]` | GET | 任务详情,参与者可见全部字段 |
| `/api/tasks/[id]/claim` | POST | 接单,单条 UPDATE 保证不重复接取,冲突返回 409 |
| `/api/tasks/[id]/progress` | POST | JSON `{status: "进行中"}` 开始配送; FormData `{status: "待确认", proof: 图片}` 提交凭证 |
| `/api/tasks/[id]/confirm` | POST | 发布者确认完成,要求已存在送达凭证 |
| `/api/tasks/[id]/cancel` | POST | `{reason: "..."}` 取消,按规则校验发起人身份与任务状态 |

`lib/tasks.ts` 集中定义任务类型、状态、字段、地点列表与页面作者信息,`lib/client/demo.ts` 仅用于本地演示

演示地点须与组内真实校园白名单统一,`title` 摘要字段须确认;送达凭证当前以 data URL 形式存于任务表

当前未实现管理后台、在线支付、自动确认、评价和投诉

## 目录组织

```
src/
├── app/                # 页面、路由与服务接口
│   ├── (user)/         # 用户端路由组
│   ├── (admin)/        # 管理端路由组,对外路径前缀为 /admin
│   └── api/            # 服务层接口
├── components/         # 用户端交互组件
├── lib/                # 任务模型、演示数据与客户端接口适配
├── db/                 # 数据库结构定义与初始化数据
├── public/             # 静态资源
├── package.json        # 依赖与脚本定义
├── tsconfig.json       # TypeScript 配置
├── next.config.ts      # Next.js 配置
└── eslint.config.mjs   # 代码检查配置
```

路由组只用于源码目录的组织,其名称不出现在实际访问路径中。管理端、API与数据库目录为设计约定,当前尚未落地。

## 客户端与管理端

- 客户端面向普通用户,管理端面向管理人员与运营人员
- 管理端以路径前缀 `/admin` 与其他部分区分,不单独部署,不单独占用端口
- 两端共用同一套服务层与数据层,差异只体现在页面层与访问控制

## 鉴权与权限约定

- 系统权限角色分两级:普通用户、管理员
- 当前前端演示的发布者与跑腿员是业务身份,尚未接入后端系统角色与真实认证
- 管理端的路径在进入页面前完成身份校验与角色校验,校验不通过时不渲染管理内容
- 校验失败的响应统一指向登录入口,不区分路径不存在与无权限两种情况
- 管理端入口不出现在用户端的导航与页面中

## 数据层

- 数据库为嵌入式 PostgreSQL,实例由应用进程托管,形态说明见 `lib/server/` 与 `../docs/deploy/数据库形态-嵌入式PostgreSQL.md`
- 数据库结构定义与初始化数据放在 `src/db/` 目录内
- 端口与数据目录取值集中在 `lib/server/config.ts`,敏感配置不提交到仓库
- 客户端与管理端共用同一套数据访问逻辑,不各自建立数据库连接

## 相关文档

| 文档 | 内容 |
|:---:|:---:|
| [`v0.1.0-客户端与管理端设计规范.md`](../docs/v0.1.0-客户端与管理端设计规范.md) | 客户端与管理端的设计规范 |
| [`产物运行时细节约定.md`](../docs/spec/产物运行时细节约定.md) | 端口分配、监听地址与运行目录 |
| [`仓库提交与贡献流程.md`](../docs/developer/仓库提交与贡献流程.md) | 分支、提交与合并流程 |
| [`部署到Ubuntu服务器.md`](../docs/deploy/部署到Ubuntu服务器.md) | 服务器部署流程 |

## 技术栈

`Next.js 16.3.5` + `React 19.2.8` + `Tailwind CSS 4` + `PostgreSQL`(嵌入式),包管理器为 `pnpm`。

## 开发检查

```powershell
pnpm exec tsc --noEmit
pnpm lint
pnpm build
```

页面支持桌面及手机,保留键盘焦点、表单错误关联与减少动态效果设置,按项目规范隐藏滚动条,仍可正常滚动

前端实现: 韩萱宁 / 项目作者: XiKeOx

## 参考

- [Next.js 文档](https://nextjs.org/docs)
- [Next.js 学习教程](https://nextjs.org/learn)
