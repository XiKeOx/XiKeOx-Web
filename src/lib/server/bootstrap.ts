import { getPool } from "./db";
import { hashPassword } from "./auth";

/* 首位开发者账号引导: 仅当环境变量提供且账号不存在时创建, 口令不写入仓库与文档。作者: XiKeOx */

export async function bootstrapDeveloper(): Promise<void> {
  const raw = process.env.XIKEOX_DEVELOPER_BOOTSTRAP;
  if (!raw) return;
  const [userId, password, displayName] = raw.split(":");
  if (!userId || !password) return;
  /* 学号规则与登录入口一致, 否则会建出永远无法登录的账号 */
  if (!/^[A-Za-z0-9_-]{4,32}$/.test(userId)) {
    console.warn("[bootstrap] 学号格式不符合规则, 已跳过开发者账号创建");
    return;
  }
  const exists = await getPool().query("SELECT 1 FROM users WHERE user_id = $1", [userId]);
  if (exists.rowCount && exists.rowCount > 0) return;
  const passwordHash = await hashPassword(password);
  await getPool().query(
    "INSERT INTO users (user_id, display_name, password_hash, role, must_change_password) VALUES ($1, $2, $3, 'developer', TRUE)",
    [userId, displayName || "开发者", passwordHash],
  );
  console.log("[bootstrap] 已创建开发者账号 " + userId + ", 首次登录需要修改口令");
}
