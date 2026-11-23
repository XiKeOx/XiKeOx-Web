/* 服务端运行配置与设计细节常量,修改取值前先核对 docs/spec/产物运行时细节约定.md。作者: XiKeOx */

/* 登录会话: 凭证名称与有效期 */
export const SESSION_COOKIE_NAME = "xikeox_session";
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/* 任务编号外观: 前缀与随机段长度 */
export const ORDER_ID_PREFIX = "XKO-";
export const ORDER_ID_RANDOM_BYTES = 4;

/* 送达凭证限制,与前端 validateProof 的约定保持一致 */
export const PROOF_MAX_BYTES = 5 * 1024 * 1024;

/* 口令策略 */
export const PASSWORD_MIN_LENGTH = 6;
export const PASSWORD_MAX_LENGTH = 64;

/* 嵌入式 PostgreSQL 默认值: 端口可用环境变量 PGPORT 覆盖,数据目录可用 PGDATA_DIR 覆盖(相对 src/ 运行目录) */
export const DB_DEFAULTS = {
  port: Number(process.env.PGPORT) || 25010,
  user: "xikeox",
  password: "xikeox-local",
  database: "xikeox_web",
  dataDir: process.env.PGDATA_DIR || ".pgdata",
} as const;
