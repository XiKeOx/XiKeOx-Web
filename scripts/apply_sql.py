#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把指定路径下的 SQL 文件构建或更新到指定的 MySQL 实例。

职责边界:
    本脚本只负责连接 MySQL 并执行 SQL,不负责启动、停止或管理 MySQL 服务进程。
    目标实例必须已经在运行,服务端配置由使用方自行维护。

通用性:
    脚本不绑定任何具体项目,所有运行时配置都由命令行显式传入,脚本内不设任何默认值,
    也不读取任何隐式配置来源。取值由调用方按实际环境给出。

执行后端按可用性自动选择:
    1. pymysql 驱动(优先)
    2. mysql 命令行客户端(回退)

执行行为:
    传目录时按文件名排序后依次执行,引用顺序敏感的文件建议命名为 01_xxx.sql、02_xxx.sql。
    执行过程中遇到错误立即停止,不继续执行后续文件。

用法示例:
    python apply_sql.py --host 127.0.0.1 --port 3306 --user root --password 你的密码 --charset utf8mb4 --sqlpath ./db
    python apply_sql.py --host 127.0.0.1 --port 25010 --user app --password 你的密码 --charset utf8mb4 --database xikeox --sqlpath ./db/01_schema.sql
"""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
from pathlib import Path

SQL_SUFFIX = ".sql"
FILE_ENCODING = "utf-8-sig"


def parse_args(argv=None):
    parser = argparse.ArgumentParser(
        description="把 SQL 文件按顺序执行到指定的 MySQL 实例",
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--host", required=True, help="MySQL 主机地址")
    parser.add_argument("--port", required=True, type=int, help="MySQL 端口")
    parser.add_argument("--user", required=True, help="连接用户")
    parser.add_argument("--password", required=True, help="连接密码,无密码时传空字符串")
    parser.add_argument("--charset", required=True, help="连接字符集,例如 utf8mb4")
    parser.add_argument("--sqlpath", required=True, help="SQL 文件或目录路径。传目录时执行该目录下所有 SQL 文件,按文件名排序")
    parser.add_argument("--database", default=None, help="连接后切换到的库;不传则不切换,由 SQL 文件自行决定")
    parser.add_argument("--dry-run", action="store_true", help="只列出将要执行的文件与目标实例,不连接数据库")
    return parser.parse_args(argv)


def collect_sql_files(sqlpath):
    path = Path(sqlpath).expanduser()
    if not path.exists():
        raise SystemExit(f"错误: 路径不存在 {path}")
    if path.is_file():
        if path.suffix.lower() != SQL_SUFFIX:
            raise SystemExit(f"错误: 不是 SQL 文件 {path}")
        return [path]
    files = [f for f in path.iterdir() if f.is_file() and f.suffix.lower() == SQL_SUFFIX]
    files.sort(key=lambda f: f.name.casefold())
    if not files:
        raise SystemExit(f"错误: 目录下没有 {SQL_SUFFIX} 文件 {path}")
    return files


def pick_backend():
    try:
        import pymysql  # noqa: F401

        return "pymysql"
    except ImportError:
        pass
    if shutil.which("mysql"):
        return "mysql-cli"
    raise SystemExit(
        "错误: 没有可用的执行后端。\n"
        "  方案一: 安装 Python 驱动,执行 pip install pymysql\n"
        "  方案二: 安装 MySQL 客户端,并保证 mysql 命令在 PATH 中"
    )


def run_with_pymysql(files, args):
    import pymysql
    from pymysql.constants import CLIENT

    try:
        conn = pymysql.connect(
            host=args.host,
            port=args.port,
            user=args.user,
            password=args.password,
            database=args.database,
            charset=args.charset,
            client_flag=CLIENT.MULTI_STATEMENTS,
            autocommit=True,
        )
    except Exception as exc:
        print(f"错误: 连接 {args.host}:{args.port} 失败 -> {exc}", file=sys.stderr)
        return 1

    try:
        with conn.cursor() as cursor:
            for file in files:
                sql = file.read_text(encoding=FILE_ENCODING)
                if not sql.strip():
                    print(f"跳过空文件: {file.name}")
                    continue
                try:
                    cursor.execute(sql)
                    while cursor.nextset():
                        pass
                except Exception as exc:
                    print(f"错误: 执行 {file.name} 失败 -> {exc}", file=sys.stderr)
                    return 1
                print(f"已执行: {file.name}")
    finally:
        conn.close()
    return 0


def run_with_mysql_cli(files, args):
    exe = shutil.which("mysql")
    env = os.environ.copy()
    env["MYSQL_PWD"] = args.password
    base = [
        exe,
        f"--host={args.host}",
        f"--port={args.port}",
        f"--user={args.user}",
        f"--default-character-set={args.charset}",
    ]
    if args.database:
        base.append(f"--database={args.database}")

    for file in files:
        with open(file, "rb") as handle:
            result = subprocess.run(base, stdin=handle, env=env)
        if result.returncode != 0:
            print(f"错误: 执行 {file.name} 失败,退出码 {result.returncode}", file=sys.stderr)
            return 1
        print(f"已执行: {file.name}")
    return 0


def main(argv=None):
    args = parse_args(argv)
    files = collect_sql_files(args.sqlpath)

    print(f"目标实例: {args.host}:{args.port}  用户: {args.user}")
    if args.database:
        print(f"目标库:   {args.database}")
    print(f"待执行 {len(files)} 个 SQL 文件:")
    for file in files:
        print(f"  - {file}")

    if args.dry_run:
        print("dry-run: 未连接数据库,未执行任何语句。")
        return 0

    backend = pick_backend()
    print(f"执行后端: {backend}")

    if backend == "pymysql":
        code = run_with_pymysql(files, args)
    else:
        code = run_with_mysql_cli(files, args)

    if code == 0:
        print("全部执行完成。")
    return code


if __name__ == "__main__":
    sys.exit(main())
