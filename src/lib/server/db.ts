import mysql from "mysql2/promise";
import { DB_DEFAULTS } from "./config";

/* 数据层唯一入口: 客户端与管理端共用同一连接池,连接参数全部来自环境变量。作者: XiKeOx */

const holder = globalThis as unknown as { __xikeoxPool?: mysql.Pool };

export function getPool(): mysql.Pool {
  if (!holder.__xikeoxPool) {
    holder.__xikeoxPool = mysql.createPool({
      host: process.env.MYSQL_HOST || DB_DEFAULTS.host,
      port: Number(process.env.MYSQL_PORT) || DB_DEFAULTS.port,
      user: process.env.MYSQL_USER || DB_DEFAULTS.user,
      password: process.env.MYSQL_PASSWORD ?? DB_DEFAULTS.password,
      database: process.env.MYSQL_DATABASE || DB_DEFAULTS.database,
      /* DATETIME 统一按 UTC 解释,与 db/schema.sql 的存储约定一致 */
      timezone: "Z",
      connectionLimit: 10,
      enableKeepAlive: true,
    });
    /* 每条新连接先固定会话时区,保证 CURRENT_TIMESTAMP 等数据库端时间与 UTC 存储约定一致 */
    holder.__xikeoxPool.on("connection", connection => {
      connection.query("SET time_zone = '+00:00'");
    });
  }
  return holder.__xikeoxPool;
}
