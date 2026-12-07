# 部署到 Ubuntu 服务器

本项目是 Next.js 应用,源码集中在 `src/`,部署形态为 Node.js 常驻进程配合 Nginx 反向代理。以下流程适用于 Ubuntu 20.04 及以上的服务器。

## 一、部署前提

| 项目 | 要求 | 依据 |
|:---:|:---:|:---:|
| 操作系统 | Ubuntu 20.04 及以上 | Node.js 与 pnpm 对 glibc 版本的要求 |
| Node.js | `>= 20.9.0`,建议 24.x LTS | `next` 包 `package.json` 的 `engines` 字段 |
| 包管理器 | `pnpm 11.22.0` | `src/package.json` 的 `packageManager` 字段 |
| 数据库 | 无需预装; 应用内置嵌入式 PostgreSQL,随应用起停,监听 `127.0.0.1:25010` | 项目数据层的运行依赖 |
| 进程守护 | systemd 或 PM2 | 二选一 |
| 反向代理 | Nginx | 对外暴露 80/443,应用只监听回环地址 |

技术栈构成: `Next.js 16.3.5` + `React 19.2.8` + `Tailwind CSS 4`(经 `@tailwindcss/postcss` 处理)。

数据库为嵌入式 PostgreSQL,由应用进程通过 `embedded-postgres` 托管,随应用启动与停止,无需在服务器上安装任何数据库服务,监听设计约定的 `127.0.0.1:25010`。形态与数据目录说明见 [数据库形态-嵌入式PostgreSQL.md](./数据库形态-嵌入式PostgreSQL.md)。

表结构由应用在首次运行时自动初始化并应用 `src/db/schema.sql`,不需要手工建库。数据库数据目录位于 `src/.pgdata/`,承载唯一业务数据,纳入日常备份范围。

## 二、准备服务器环境

### 2.1 安装 Node.js

方式一,NodeSource 源:

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs
```

方式二,nvm:

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/master/install.sh | bash
source ~/.bashrc
nvm install 24
```

国内网络受限时,nvm 可指定镜像源:

```bash
export NVM_NODEJS_ORG_MIRROR=https://npmmirror.com/mirrors/node
nvm install 24
```

安装后核对版本,确认满足 `>= 20.9.0`:

```bash
node -v
```

### 2.2 启用 pnpm

`src/package.json` 已声明 `packageManager` 为 `pnpm@11.22.0`,corepack 会按该字段自动切换到对应版本:

```bash
corepack enable
```

若服务器上的 Node.js 已移除 corepack,改用独立安装:

```bash
npm install -g pnpm@11.22.0
```

核对:

```bash
pnpm -v
```

### 2.3 安装 Nginx

```bash
sudo apt install -y nginx
```

## 三、获取源码

```bash
git clone https://github.com/XiKeOx/XiKeOx-Web.git /srv/XiKeOx-Web
cd /srv/XiKeOx-Web/src
```

注意工作目录根部没有包管理文件,所有依赖相关的命令都在 `src/` 内执行。

## 四、安装依赖

```bash
cd /srv/XiKeOx-Web/src
pnpm install --frozen-lockfile
```

`--frozen-lockfile` 保证安装严格按 `pnpm-lock.yaml` 解析,不修改锁文件,适合部署环境。

## 五、构建

```bash
pnpm build
```

构建产物输出到 `src/.next/`。

构建过程需要访问外网: `src/app/layout.tsx` 通过 `next/font/google` 加载 `Geist` 与 `Geist_Mono` 字体,`next build` 会去 Google Fonts 拉取字体文件。服务器无法访问 Google Fonts 时构建会失败,处理办法见第九节。

## 六、启动进程

### 6.1 前台试跑

```bash
pnpm start
```

确认可访问后再交给守护进程。监听地址与端口取自 `src/.env` 的 `HOST` 与 `PORT`,仓库默认 `127.0.0.1:25011`,只监听回环地址,由 Nginx 承接外部流量,避免应用端口直接暴露。服务器首次部署时从 `src/.env.example` 复制一份 `.env` 并按需修改。

### 6.2 使用 systemd 守护

新建 `/etc/systemd/system/xikeox-web.service`:

```ini
[Unit]
Description=XiKeOx-Web Next.js service
After=network.target

[Service]
Type=simple
User=www-data
WorkingDirectory=/srv/XiKeOx-Web/src
ExecStart=/usr/bin/env pnpm start
Restart=on-failure
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
```

启用与启动:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now xikeox-web
sudo systemctl status xikeox-web
```

若 `pnpm` 不在 systemd 的默认 PATH 内,把 `ExecStart` 改成 `which pnpm` 得到的绝对路径。

注意服务以 `www-data` 身份运行,需要保证该用户对 `/srv/XiKeOx-Web` 有读取与执行权限,且对 `src/.next` 有写入权限。

### 6.3 使用 PM2 守护

```bash
npm install -g pm2
cd /srv/XiKeOx-Web/src
pm2 start pnpm --name xikeox-web -- start
pm2 save
pm2 startup
```

## 七、配置 Nginx 反向代理

新建 `/etc/nginx/sites-available/xikeox-web`:

```nginx
server {
    listen 80;
    server_name example.com;

    location / {
        proxy_pass http://127.0.0.1:25011;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

启用并重载:

```bash
sudo ln -s /etc/nginx/sites-available/xikeox-web /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

`Upgrade` 与 `Connection` 两个头用于支持 WebSocket,Next.js 的开发模式与后续引入的实时功能都依赖它。

对外开放端口:

```bash
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
```

HTTPS 证书可用 certbot 签发,签发后把 80 端口重定向到 443。

## 八、更新已有部署

```bash
cd /srv/XiKeOx-Web
git pull
cd src
pnpm install --frozen-lockfile
pnpm build
sudo systemctl restart xikeox-web
```

顺序不可颠倒,必须在构建成功后再重启服务。使用 PM2 时最后一步改为 `pm2 restart xikeox-web`。

## 九、注意事项

### 9.1 构建期无法访问 Google Fonts

`next/font/google` 在构建时下载字体,国内服务器通常连不上。三种处理办法,按侵入性从低到高:

- 给构建机配置代理,让 `next build` 能访问 `fonts.googleapis.com` 与 `fonts.gstatic.com`
- 在服务器上单独构建,再用产物更新运行目录
- 把字体改为 `next/font/local`,字体文件放进 `src/public/` 或 `src/app/`,彻底去掉构建期的外网依赖

### 9.2 依赖与产物不可跨平台搬运

不要在 Windows 上装好 `node_modules` 或构建出 `.next` 后直接上传覆盖。依赖树中包含平台专用的二进制包(如 `@next/swc-*`),Windows 与 Linux 的产物不通用。`.next` 若在 Windows 上构建再拷到 Linux,同样可能因平台差异运行异常。正确做法是在目标服务器上执行 `pnpm install` 与 `pnpm build`。

### 9.3 文件名大小写敏感

Linux 区分文件名大小写,Windows 不区分。本地能跑通的 `import` 路径若大小写与实际文件不一致(例如写 `./Components/Foo` 而磁盘上是 `components/Foo`),本地不会有任何报错,服务器构建会直接失败。发现构建报找不到模块而本地正常时,优先排查这一项。

`src/tsconfig.json` 配置了 `@/*` 别名指向 `src/` 根部,使用别名时同样要保证后半段路径大小写正确。

### 9.4 pnpm 的依赖构建脚本白名单

`src/pnpm-workspace.yaml` 中有如下配置:

```yaml
allowBuilds:
  sharp: false
  unrs-resolver: false
```

这是 pnpm 的构建脚本白名单机制,`false` 表示显式禁止对应依赖运行安装期脚本。该配置与平台无关,Linux 上行为一致,通常无需改动。若后续为图像优化引入 `sharp` 并需要它执行安装脚本,再把对应值改为 `true` 后重新安装。

### 9.5 环境变量

`src/.gitignore` 中忽略了 `.env*`,仓库里不含任何环境变量文件。应用没有必须配置的环境变量; 若需要自定义数据库端口或数据目录,可设置 `PGPORT` `PGDATA_DIR`。其他敏感配置可在服务器上手动创建 `.env` 或 `.env.production` 存放,并保证守护进程能读到。配置文件不要提交到仓库。

### 9.6 运行安全

- 应用不要以 `root` 身份运行
- 应用端口不要直接对外,统一走 Nginx
- 服务器上只装生产依赖时不要执行 `pnpm prune` 之类的清理动作后再删除源码目录,`next start` 依赖 `src/` 下的完整目录结构

### 9.7 缓存与残留

`src/.next/` 是构建产物兼缓存,可以安全删除后重新构建。构建出现难以解释的异常时,先删掉 `.next` 再跑一次 `pnpm build`。不要删除 `src/node_modules/`,否则需要重新下载全部依赖。不要删除 `src/.pgdata/`,那是唯一业务数据,除非确认不再需要历史数据。

### 9.8 端口占用

应用端口为设计约定的 25011。若被占用,改动启动命令的 `-p` 参数并把 Nginx 的 `proxy_pass` 同步改掉:

```bash
ss -lntp | grep 25011
```

嵌入式数据库监听 25010。若被占用,调整 `src/lib/server/config.ts` 的数据库端口常量,或设置环境变量 `PGPORT`。应用启动时会探测端口并复用仍在监听的既有实例,残留进程可通过该端口排查:

```bash
ss -lntp | grep 25010
```
