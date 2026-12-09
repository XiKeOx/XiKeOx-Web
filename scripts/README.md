# scripts 目录

本目录存放由 Agent 撰写并维护的辅助脚本,用于补充日常开发与部署中的重复操作。这些脚本不参与应用运行,与本项目没有耦合。

> 本项目已改用嵌入式 PostgreSQL(见 `docs/deploy/数据库形态-嵌入式PostgreSQL.md`),`apply_sql.py` 作为通用脚本保留,本项目当前不再使用,其说明仅面向其他复用场景。

## 脚本与依赖

使用下面的脚本前,需要按表安装对应的依赖。

| 依赖 | 类型 | 安装方式 | 使用该依赖的脚本 |
|:---:|:---:|:---:|:---:|
| `pymysql` | Python 包 | `pip install pymysql` | `apply_sql.py`,作为优先使用的执行后端 |
| `mysql` 命令行客户端 | 外部程序 | 随 MySQL 一起安装,并保证 `mysql` 命令在 PATH 中 | `apply_sql.py`,在 `pymysql` 缺失时作为回退后端 |
| Node.js | 运行时 | 与项目运行环境一致,无需额外安装 | `smoke-api.mjs` |

`apply_sql.py` 的两个执行后端只需要具备其中一个即可运行,脚本会自行判断;两者都没有时会直接退出并提示安装方式。

## smoke-api.mjs

用真实接口跑一遍任务闭环, 互评, 工单与通知, 用于本地改动后的回归验证。

### 职责

- 只通过 HTTP 接口操作, 不直接连接数据库, 不读写项目文件
- 需要应用已经启动, 并且准备开发者配置中的账号用于创建测试账号
- 会写入带 `smoke` 前缀的测试账号, 任务, 评价与工单, 脚本不提供清理接口, 测试记录保留在本地数据库

### 参数

| 变量 | 必填 | 默认值 | 说明 |
|:---:|:---:|:---:|:---:|
| `SMOKE_BASE` | 否 | `http://127.0.0.1:25011` | 目标服务地址 |
| `SMOKE_DEV_USER` | 否 | 无 | 开发者用户名, 固定为 dev; 缺省时只跑无需登录的检查 |
| `SMOKE_DEV_PASSWORD` | 否 | 无 | 开发者口令 |

### 使用示例

```bash
SMOKE_DEV_USER=dev SMOKE_DEV_PASSWORD=开发者口令 node scripts/smoke-api.mjs
```

```bash
SMOKE_BASE=http://127.0.0.1:25011 node scripts/smoke-api.mjs
```

### 注意

- 口令通过环境变量传入, 不要写进脚本或提交到版本库
- 脚本按顺序执行, 任一步骤失败会继续完成剩余检查, 最后汇总失败项并以非 0 退出
- 第一次登录的测试账号会被要求改密, 脚本会自动完成改密后继续

## 通用约定

- 脚本只做命令行指定的事情,不启动、不停止、不配置任何外部服务进程
- 脚本内不设任何默认值,也不读取任何隐式配置来源,所有运行时配置都由命令行显式传入
- 脚本不绑定具体项目,同一份文件可以直接拿去用在别的项目上

## apply_sql.py

把指定路径下的 SQL 文件构建或更新到指定的 MySQL 实例。

### 职责

- 只负责连接目标 MySQL 并执行 SQL
- 不负责启动 MySQL 服务,也不检测服务是否在运行,目标实例必须已经处于运行状态
- 目标实例的安装、初始化与配置不属于本脚本的范围

### 执行行为

- `--sqlpath` 可以指向单个 SQL 文件,也可以指向一个目录
- 指向目录时,执行该目录下所有 `.sql` 文件,按文件名排序后依次执行。引用顺序敏感的建表、初始化数据建议命名为 `01_schema.sql`、`02_seed.sql` 这类形式
- 执行过程中遇到错误立即停止,不继续执行后续文件,退出码非 0
- 空文件会被跳过
- 执行后端按可用性自动选择: 优先使用 Python 驱动 `pymysql`,若未安装则回退到 `mysql` 命令行客户端

### 参数

所有参数都没有默认值,调用时需要按实际环境显式给出。下表的常用取值仅供参考,不是脚本内置值。

| 参数 | 必填 | 常用取值 | 说明 |
|:---:|:---:|:---:|:---:|
| `--host` | 是 | `127.0.0.1` | MySQL 主机地址 |
| `--port` | 是 | `3306`,本项目设计约定为 `25010` | MySQL 端口 |
| `--user` | 是 | `root` | 连接用户 |
| `--password` | 是 | 无密码时传空字符串 | 连接密码 |
| `--charset` | 是 | `utf8mb4` | 连接字符集 |
| `--sqlpath` | 是 | 目录路径或单个文件路径 | SQL 文件或目录 |
| `--database` | 否 | 不传则不切换库 | 连接后切换到的库 |
| `--dry-run` | 否 | 无 | 只列出将要执行的文件与目标实例,不连接数据库 |

`--dry-run` 同样需要补齐上表中所有必填参数,因为参数校验在是否连接数据库之前统一进行。

### 使用示例

查看将要执行的内容,不连接数据库:

```bash
python scripts/apply_sql.py --host 127.0.0.1 --port 3306 --user root --password 你的密码 --charset utf8mb4 --sqlpath ./src/db --dry-run
```

把一个目录下的 SQL 执行到目标实例:

```bash
python scripts/apply_sql.py --host 127.0.0.1 --port 3306 --user root --password 你的密码 --charset utf8mb4 --sqlpath ./src/db
```

指定目标库,并只执行其中一个文件:

```bash
python scripts/apply_sql.py --host 127.0.0.1 --port 3306 --user app --password 你的密码 --charset utf8mb4 --database xikeox --sqlpath ./src/db/01_schema.sql
```

按本项目设计约定的端口连接:

```bash
python scripts/apply_sql.py --host 127.0.0.1 --port 25010 --user xikeox --password 你的密码 --charset utf8mb4 --database xikeox --sqlpath ./src/db
```

### 注意

- 传入的 SQL 文件应为 UTF-8 编码,带不带 BOM 均可
- 密码作为参数传入会留在命令行历史与进程列表中,共享环境请自行注意
- 密码中如含空格或特殊字符,用引号包起来
- 脚本按顺序执行且遇错即停,重复执行同一批文件前需要确认 SQL 是否可重复执行(例如建表语句应写成先判断再创建的形式)
