import net from "node:net";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { Pool, type PoolClient } from "pg";
import EmbeddedPostgres from "embedded-postgres";
import { DB_DEFAULTS } from "./config";

/* 数据层唯一入口: 嵌入式 PostgreSQL 实例生命周期与连接池。
   实例由应用进程托管,随 pnpm dev / pnpm start 起停; 端口被占用时复用仍在监听的既有实例。
   应用侧时间统一按 UTC 处理,时间列使用 TIMESTAMPTZ,由驱动原生转换。作者: XiKeOx */

type Embedded = InstanceType<typeof EmbeddedPostgres>;
const holder = globalThis as unknown as {
  __xikeoxPool?: Pool;
  __xikeoxEmbed?: Embedded;
  __xikeoxBoot?: Promise<void>;
};

function portOpen(port: number, timeoutMs = 1500): Promise<boolean> {
  return new Promise(resolve => {
    const socket = net.createConnection({ host: "127.0.0.1", port });
    const done = (open: boolean) => { socket.destroy(); resolve(open); };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
  });
}

/* 连接失败时把驱动错误翻译成可执行的提示,避免只抛出原始 SQLSTATE */
function describeConnectError(error: unknown, port: number): Error {
  const code = (error as { code?: string }).code;
  if (code === "28P01" || code === "28000") {
    return new Error("端口 " + port + " 上的 PostgreSQL 不接受本应用账号,可能被其它实例占用;请关闭该实例或设置 PGPORT 换端口后重启");
  }
  if (code === "ECONNREFUSED") {
    return new Error("端口 " + port + " 没有可连接的数据库实例,请确认嵌入式实例已启动或端口未被其它程序占用");
  }
  if (code === "EPROTO" || code === "ECONNRESET") {
    return new Error("端口 " + port + " 的监听者不是可用的 PostgreSQL 实例,请释放该端口后重启应用");
  }
  return error instanceof Error ? error : new Error(String(error));
}

async function boot(): Promise<void> {
  const port = DB_DEFAULTS.port;
  if (!(await portOpen(port))) {
    const embed = new EmbeddedPostgres({
      databaseDir: DB_DEFAULTS.dataDir,
      user: DB_DEFAULTS.user,
      password: DB_DEFAULTS.password,
      port,
      persistent: true,
    });
    if (!existsSync(path.join(process.cwd(), DB_DEFAULTS.dataDir, "PG_VERSION"))) await embed.initialise();
    await embed.start();
    holder.__xikeoxEmbed = embed;
    try { await embed.createDatabase(DB_DEFAULTS.database); } catch { /* 库已存在时忽略 */ }
  }
  const pool = new Pool({
    host: "127.0.0.1",
    port,
    user: DB_DEFAULTS.user,
    password: DB_DEFAULTS.password,
    database: DB_DEFAULTS.database,
    max: 10,
  });
  holder.__xikeoxPool = pool;
  try {
    await pool.query("SELECT 1");
  } catch (error) {
    if ((error as { code?: string }).code !== "3D000") throw describeConnectError(error, port);
    /* 库不存在: 连接默认库创建后重试 */
    const admin = new Pool({
      host: "127.0.0.1",
      port,
      user: DB_DEFAULTS.user,
      password: DB_DEFAULTS.password,
      database: "postgres",
    });
    try {
      await admin.query("CREATE DATABASE " + DB_DEFAULTS.database);
    } finally { await admin.end(); }
    await pool.query("SELECT 1");
  }
  /* 首次运行时应用表结构,users 表不存在视为尚未初始化 */
  const check = await pool.query("SELECT to_regclass('public.users') AS present");
  if (check.rows[0].present) return;
  const schema = await readFile(path.join(process.cwd(), "db", "schema.sql"), "utf8");
  await pool.query(schema);
}

/* 启动并初始化数据库; 成功结果全局缓存,幂等,可在应用启动钩子中多次调用;
   失败时不缓存,外部条件恢复后下一次调用会重新尝试,避免一次故障导致进程内永久失败 */
export function startDatabase(): Promise<void> {
  if (!holder.__xikeoxBoot) {
    holder.__xikeoxBoot = boot().catch(error => {
      holder.__xikeoxBoot = undefined;
      throw error;
    });
  }
  return holder.__xikeoxBoot;
}

/* 服务层取连接池: 必须在 startDatabase 完成后调用 */
export function getPool(): Pool {
  if (!holder.__xikeoxPool) throw new Error("数据库尚未启动,请确认应用经由 next dev 或 next start 启动");
  return holder.__xikeoxPool;
}

/* 事务出口: 取独立连接执行,结束后归还连接池 */
export async function withClient<T>(run: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try { return await run(client); } finally { client.release(); }
}

/* 停止连接池与嵌入式实例; 复用的外部实例不由本进程停止 */
export async function stopDatabase(): Promise<void> {
  try { await holder.__xikeoxPool?.end(); } catch { /* 忽略停止期异常 */ }
  try { await holder.__xikeoxEmbed?.stop(); } catch { /* 忽略停止期异常 */ }
}

let hooksBound = false;
/* 注册进程信号钩子: 应用进程正常退出时一并停止嵌入式实例 */
export function registerStopHooks(): void {
  if (hooksBound) return;
  hooksBound = true;
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => { void stopDatabase().finally(() => process.exit(0)); });
  }
  process.once("exit", () => { void stopDatabase(); });
}
