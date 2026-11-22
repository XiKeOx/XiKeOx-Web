# MySQL 服务搭建(Ubuntu)

本文件说明如何在 Ubuntu 服务器上搭建并运行 MySQL 服务。应用本身的部署流程见 [部署到Ubuntu服务器.md](./部署到Ubuntu服务器.md),本文件只覆盖数据库服务。

## 一、安装

使用发行版自带源安装:

```bash
sudo apt update
sudo apt install -y mysql-server
```

安装过程会一并完成数据目录的初始化,不需要手工执行初始化命令。

发行版源提供的版本随系统版本而定。若需要 MySQL 8.4 LTS,改用 MySQL 官方 APT 源安装。

## 二、启动与开机自启

```bash
sudo systemctl start mysql
sudo systemctl enable mysql
sudo systemctl status mysql
```

启用开机自启后,服务器重启时数据库会自动拉起,不需要人工干预。

## 三、初始安全设置

```bash
sudo mysql_secure_installation
```

按提示依次完成: 设置 root 密码强度策略,移除匿名账号,禁止 root 从远程登录,删除测试库。

注意 Ubuntu 上的 MySQL 默认给 root 配置了 `auth_socket` 认证,本机用 `sudo mysql` 即可登录,不走密码。

## 四、实例参数

本项目按下列参数配置实例。其中端口与监听地址属于设计约定,必须与 `../spec/产物运行时细节约定.md` 保持一致。

| 配置项 | 取值 | 说明 |
|:---:|:---:|:---:|
| 监听地址 | `127.0.0.1` | 只接受本机连接,不对公网暴露 |
| 端口 | `25010` | 项目设计约定,不是 MySQL 默认的 3306 |
| 字符集 | `utf8mb4` | 应用侧连接字符集需与之一致 |
| 排序规则 | `utf8mb4_unicode_ci` | 建库时指定 |
| 服务名 | `mysql` | systemd 单元名 |
| 配置文件 | `/etc/mysql/mysql.conf.d/mysqld.cnf` | |
| 数据目录 | `/var/lib/mysql` | |
| 错误日志 | `/var/log/mysql/error.log` | |

### 4.1 修改配置文件

```bash
sudo nano /etc/mysql/mysql.conf.d/mysqld.cnf
```

把这两项改为:

```ini
bind-address = 127.0.0.1
port = 25010
```

保存后重启服务:

```bash
sudo systemctl restart mysql
```

### 4.2 确认配置已经生效

```bash
mysql -h 127.0.0.1 -P 25010 -u root -p -e "SHOW VARIABLES WHERE Variable_name IN ('port','bind_address','skip_networking');"
```

三项的含义:

- `port` 应为 `25010`
- `bind_address` 应为 `127.0.0.1`
- `skip_networking` 应为 `OFF`。若为 `ON`,MySQL 只通过本地套接字与客户端通信,不监听任何 TCP 端口,其他工具连接时会报 `ERROR 2003`,需要关闭它并重启服务

再从操作系统侧确认端口处于监听状态:

```bash
sudo ss -lntp \| grep 25010
```

连接报 `ERROR 2003` 时回到本小节逐项检查,常见原因是端口未改或服务未重启,以及 `skip_networking` 未关闭。

## 五、创建数据库与账号

用 root 登录:

```bash
sudo mysql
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

```bash
mysql -h 127.0.0.1 -P 25010 -u xikeox -p -e "SELECT VERSION();"
```

能输出数据库版本即表示服务已经就绪。

表结构的导入方式见 [scripts/README.md](../../scripts/README.md#apply_sqlpy)。

## 七、常用运维命令

| 操作 | 命令 |
|:---:|:---:|
| 启动 | `sudo systemctl start mysql` |
| 停止 | `sudo systemctl stop mysql` |
| 重启 | `sudo systemctl restart mysql` |
| 查看状态 | `sudo systemctl status mysql` |
| 查看错误日志 | `sudo tail -n 50 /var/log/mysql/error.log` |
| 查看监听端口 | `sudo ss -lntp \| grep 25010` |
