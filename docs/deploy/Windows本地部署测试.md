# Windows 本地部署测试

在 Windows 开发机上完整走一遍生产构建与启动流程,用于在推送到服务器之前确认构建能通过,产物能正常运行。

日常改代码用 `pnpm dev` 即可,本流程刻意走 `build` + `start`,因为开发模式与生产模式的行为并不相同,只有跑通构建才算通过。

## 一、环境要求

| 项目 | 要求 | 开发机实测值 |
|:---:|:---:|:---:|
| 操作系统 | Windows 10 或 Windows 11 | Windows 11 |
| Node.js | `>= 20.9.0`,建议 24.x LTS | `v24.21.0` |
| pnpm | 由 `packageManager` 锁定为 `11.22.0` | 全局 `12.4.2`,运行时自动切换至 `11.22.0` |
| 浏览器 | 任意现代浏览器 | |
| 数据库 | 无需预装; 应用内置嵌入式 PostgreSQL,随应用起停,监听 `127.0.0.1:25010` | 无需安装 |

数据库为嵌入式 PostgreSQL,由应用进程通过 `embedded-postgres` 托管,随 `pnpm dev` 与 `pnpm start` 自动启动与停止,无需在本机安装任何数据库服务。形态与数据目录说明见 [数据库形态-嵌入式PostgreSQL.md](./数据库形态-嵌入式PostgreSQL.md)。

表结构由应用在首次运行时自动初始化并应用 `src/db/schema.sql`,不需要手工建库。数据目录位于 `src/.pgdata/`,承载唯一业务数据。

Node.js 版本下限来自 `next` 包 `package.json` 的 `engines` 字段。pnpm 版本由 `src/package.json` 的 `packageManager` 字段锁定,若执行 `pnpm -v` 得到的不是 `11.22.0`,说明自动切换未生效,手动对齐:

```powershell
corepack enable
corepack prepare pnpm@11.22.0 --activate
```

或:

```powershell
npm install -g pnpm@11.22.0
```

## 二、安装依赖

在 `src/` 目录下执行。工作目录根部没有包管理文件。

```powershell
cd src
pnpm install
```

## 三、开发模式运行

```powershell
pnpm dev
```

监听 `http://127.0.0.1:25011`,改动源码后页面自动刷新。

监听地址与端口取自 `src/.env` 的 `HOST` 与 `PORT`,仓库默认值即设计约定的 `127.0.0.1:25011`;首次使用时从 `src/.env.example` 复制一份 `.env`。

## 四、生产模式本地验证

开发模式不产生生产产物,验证必须在生产模式下进行。

```powershell
pnpm build
pnpm start
```

`pnpm build` 的输出落在 `src/.next/`,`pnpm start` 以生产方式启动该产物,同样监听 25011。

注意 `pnpm build` 与 `pnpm start` 之间不要执行 `pnpm dev`,开发模式会改写 `.next` 目录,导致后续 `pnpm start` 启动的不是生产产物。

## 五、代码检查

```powershell
pnpm lint
```

规则配置见 `src/eslint.config.mjs`,基于 `eslint-config-next` 的 `core-web-vitals` 与 `typescript` 两套预设。

## 六、验证清单

- 终端构建过程无报错,`pnpm build` 正常结束
- `pnpm start` 启动后浏览器打开 `http://localhost:25011` 能看到页面
- 页面字体正常渲染(`Geist` 与 `Geist_Mono`)
- 页面样式正常(Tailwind CSS 已生效)
- 浏览器控制台无资源加载失败
- `pnpm lint` 无报错

## 七、注意事项

### 7.1 PowerShell 阻止脚本执行

报错形如"无法加载文件 pnpm.ps1,因为在此系统上禁止运行脚本"时,两条路可选:

- 改用 `pnpm.cmd` 代替 `pnpm` 调用
- 放开当前用户的执行策略

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

### 7.2 端口被占用

25011 端口被占用时 `pnpm dev` 与 `pnpm start` 都会失败。排查与释放:

```powershell
netstat -ano | findstr :25011
taskkill /PID <进程号> /F
```

监听地址与端口由 `src/.env` 的 `HOST` 与 `PORT` 决定,首次使用从 `src/.env.example` 复制。也可以临时换端口启动,在命令后追加 `-- -p 其他端口`,命令行参数优先于 `.env`。嵌入式数据库监听 25010,若被占用可设置环境变量 `PGPORT` 换端口; 应用启动时会复用仍在监听的既有实例,无需手工清理。

### 7.3 Windows 防火墙弹窗

首次启动时系统会弹出防火墙授权窗口。仅本机测试时,勾选专用网络并允许即可,不需要开放公用网络。

### 7.4 构建期需要联网

`src/app/layout.tsx` 通过 `next/font/google` 加载 `Geist` 与 `Geist_Mono` 字体,`pnpm build` 会去 Google Fonts 拉取字体文件。网络无法访问 Google Fonts 时构建会失败,此时需要配置代理,或改用 `next/font/local` 加载本地字体文件。

### 7.5 大小写问题在本地不会暴露

Windows 文件名大小写不敏感,`import` 路径大小写写错在本地不会有任何报错,但在 Ubuntu 服务器上会直接导致构建失败。本地测试通过不等于服务器能通过,提交前请核对路径大小写与磁盘实际一致。

### 7.6 依赖与产物不可跨平台搬运

本机生成的 `src/node_modules/` 与 `src/.next/` 都不能上传到 Linux 服务器覆盖使用。依赖树中含平台专用的二进制包(如 `@next/swc-*`),两类系统的产物不通用,服务器上必须重新安装依赖并重新构建。

### 7.7 构建缓存异常

构建出现难以解释的报错时,先删除 `src/.next/` 再执行一次 `pnpm build`。不要删除 `src/node_modules/`,那会导致依赖重新下载。

### 7.8 环境变量

`src/.gitignore` 中忽略了 `.env*`,仓库里不含环境变量文件。本地如需配置,自行创建 `.env.local` 一类文件,但不要提交到仓库。

## 八、与 Ubuntu 部署的差异

| 方面 | Windows 本地测试 | Ubuntu 服务器 |
|:---:|:---:|:---:|
| 文件名字母大小写 | 不敏感 | 敏感 |
| 进程存活方式 | 前台窗口,关闭即停止 | systemd 或 PM2 守护 |
| 对外访问 | 直接访问 `localhost:25011` | Nginx 反向代理后对外 |
| 依赖安装 | 本地执行一次 | 必须在服务器上重新执行 |
| 构建 | 本地执行,主要用于验证 | 服务器上执行,产物直接投入使用 |

本流程的目的是验证构建与产物可用。真正对外发布只走服务器的部署流程,参见 [部署到Ubuntu服务器.md](./部署到Ubuntu服务器.md)。
