# 西科牛用户端

韩萱宁负责的校园跑腿平台用户前端,使用仓库既有的 Next.js App Router、React、TypeScript 与 Tailwind CSS

## 本地运行

在本目录执行:

```powershell
pnpm install --frozen-lockfile
pnpm dev --port 25011
```

浏览器打开 [http://localhost:25011](http://localhost:25011),首页进入任务大厅

若 Windows 环境未能安装 Next.js 原生 SWC 组件,可使用框架提供的 Webpack 回退:

```powershell
pnpm dev --webpack --port 25011
pnpm build --webpack
pnpm start --port 25011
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

传输与字段适配集中在 `lib/client/tasks-api.ts`,接口提案尚待后端组员确认

后端需完成 `/api/auth/me`、任务列表/创建/详情及 claim、progress、confirm、cancel 接口,返回 `{data: ...}`,错误返回非2xx与 `{message: ...}`

服务端须自行完成身份校验、归属授权、参数校验、原子接单和状态迁移,禁止依赖客户端判断

`lib/tasks.ts` 集中定义任务类型、状态、字段、地点列表与页面作者信息,`lib/client/demo.ts` 仅用于本地演示

演示地点须与组内真实校园白名单统一,`title` 摘要字段、取消接口及凭证存储形式也须确认

当前未实现真实登录认证、管理后台、数据库、在线支付、自动确认、评价和投诉

## 开发检查

```powershell
pnpm exec tsc --noEmit
pnpm lint
pnpm build
```

页面支持桌面及手机,保留键盘焦点、表单错误关联与减少动态效果设置,按项目规范隐藏滚动条,仍可正常滚动

前端实现: 韩萱宁 / 项目作者: XiKeOx
