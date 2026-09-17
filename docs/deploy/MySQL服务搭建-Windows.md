# MySQL 服务搭建(Windows)

本文件说明如何在 Windows 开发机上搭建并运行 MySQL 服务。应用本身的本地测试流程见 [Windows本地部署测试.md](./Windows本地部署测试.md),本文件只覆盖数据库服务。

## 一、安装

从 MySQL 官方下载页获取 Windows 安装包(MySQL Installer),按向导完成安装:

- 安装类型选 Server only 或 Developer Default
- 向导会要求设置 root 密码,并提示是否把 MySQL 注册为 Windows 服务,建议注册
- 字符集选择 `utf8mb4`

安装完成后,MySQL 会出现在 Windows 的服务列表中。

## 二、启动与开机自启

图形界面: 打开服务管理器,找到 MySQL 对应的服务,启动它,并把启动类型设为自动。

命令行方式,需要以管理员身份执行:

```powershell
net start MySQL
```

服务名以安装时设定的为准,通常形如 `MySQL95` 这类带版本号的名称,可在服务列表中确认。

## 三、初始安全设置

安装向导中已经设置过 root 密码。需要补充安全设置时执行:

```powershell
mysql_secure_installation
```

## 四、实例参数

本项目按下列参数配置实例。其中端口与监听地址属于设计约定,必须与 `../spec/产物运行时细节约定.md` 保持一致。

| 配置项 | 取值 | 说明 |
|:---:|:---:|:---:|
| 监听地址 | `127.0.0.1` | 只接受本机连接,不对公网暴露 |
| 端口 | `25010` | 项目设计约定,不是 MySQL 默认的 3306 |
| 字符集 | `utf8mb4` | 应用侧连接字符集需与之一致 |
| 排序规则 | `utf8mb4_unicode_ci` | 建库时指定 |
| 服务名 | 安装时设定的名称 | 形如 `MySQL95`,可在服务列表中确认 |
| 配置文件 | 数据目录同级的 `my.ini` | 定位方式见 4.1 |
| 数据目录 | 安装时指定的路径 | 常见为 `C:\ProgramData\MySQL\MySQL Server <版本号>\Data` |
| 错误日志 | 数据目录下的 `.err` 文件 | |

### 4.1 定位并修改配置文件

配置文件通常是数据目录同级的 `my.ini`,常见位置:

```
C:\ProgramData\MySQL\MySQL Server <版本号>\my.ini
```

实际位置以安装时指定为准。该处找不到时,打开服务列表中 MySQL 服务的属性,从"可执行文件的路径"一栏找到 `--defaults-file=` 参数,其后的路径即为配置文件位置。

以管理员权限编辑该文件,把这两项改为:

```ini
bind-address = 127.0.0.1
port = 25010
```

保存后重启服务:

```powershell
net stop MySQL
net start MySQL
```

### 4.2 确认配置已经生效

```powershell
mysql -h 127.0.0.1 -P 25010 -u root -p -e "SHOW VARIABLES WHERE Variable_name IN ('port','bind_address','skip_networking');"
```

三项的含义:

- `port` 应为 `25010`
- `bind_address` 应为 `127.0.0.1`
- `skip_networking` 应为 `OFF`。若为 `ON`,MySQL 只通过命名管道或共享内存与客户端通信,不监听任何 TCP 端口。此时 `mysql -u root` 这类默认走本机通道的方式仍能连上,但凡是以 `127.0.0.1` 连接的客户端都会报 `ERROR 2003`,需要关闭它并重启服务

再从操作系统侧确认端口处于监听状态:

```powershell
netstat -ano \| findstr :25010
```

连接报 `ERROR 2003` 时回到本小节逐项检查,常见原因是端口未改或服务未重启,以及 `skip_networking` 未关闭。

## 五、创建数据库与账号

用 root 登录:

```powershell
mysql -h 127.0.0.1 -P 25010 -u root -p
```

执行建库与授权语句。库名,账号与密码按项目实际情况替换:

```sql
CREATE DATABASE xikeox DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'xikeox'@'127.0.0.1' IDENTIFIED BY '换成强密码';
GRANT ALL PRIVILEGES ON xikeox.* TO 'xikeox'@'127.0.0.1';
FLUSH PRIVILEGES;
```

字符集统一使用 `utf8mb4`,与应用侧的连接字符集保持一致。

## 六、验证

```powershell
mysql -h 127.0.0.1 -P 25010 -u xikeox -p -e "SELECT VERSION();"
```

能输出数据库版本即表示服务已经就绪。

表结构的导入方式见 [scripts/README.md](../../scripts/README.md#apply_sqlpy)。

## 七、常用运维命令

| 操作 | 命令 |
|:---:|:---:|
| 启动服务 | `net start MySQL` |
| 停止服务 | `net stop MySQL` |
| 查看端口占用 | `netstat -ano \| findstr :25010` |
| 查看错误日志 | 数据目录下的 `.err` 文件 |
