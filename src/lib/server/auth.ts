import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { QueryResultRow } from "pg";
import { cookies } from "next/headers";
import { getPool } from "./db";
import { ApiError } from "./api";
import { SESSION_COOKIE_NAME, SESSION_TTL_MS } from "./config";
import type { AccountStatus, Role } from "../roles";
import type { User } from "../tasks";

/* 服务层认证: 口令派生,会话签发与校验,全部在服务端完成,不依赖前端身份提示。作者: XiKeOx */

const scrypt = promisify(scryptCallback) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
) => Promise<Buffer>;

/* 口令摘要格式: s1$盐hex$派生hex,scrypt 派生 64 字节 */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64);
  return "s1$" + salt.toString("hex") + "$" + derived.toString("hex");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [version, saltHex, hashHex] = stored.split("$");
  if (version !== "s1" || !saltHex || !hashHex) return false;
  const derived = await scrypt(password, Buffer.from(saltHex, "hex"), 64);
  const expected = Buffer.from(hashHex, "hex");
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

/* 会话行写入: 允许传入事务客户端,便于注册等场景把用户与会话放进同一事务 */
export function newSessionToken(): string {
  return randomBytes(32).toString("hex");
}

export function newSessionExpiry(): Date {
  return new Date(Date.now() + SESSION_TTL_MS);
}

export async function insertSessionRow(
  token: string,
  userId: string,
  expiresAt: Date,
  client: { query: (text: string, values: unknown[]) => Promise<unknown> } = getPool(),
): Promise<void> {
  await client.query(
    "INSERT INTO sessions (token, user_id, expires_at) VALUES ($1, $2, $3)",
    [token, userId, expiresAt],
  );
}

/* Cookie 下发: 生产环境强制 https-only,本地 http 调试可用 COOKIE_INSECURE=1 关闭 */
export async function setSessionCookie(token: string, expiresAt: Date): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
    secure: process.env.NODE_ENV === "production" && process.env.COOKIE_INSECURE !== "1",
  });
}

export async function startSession(userId: string): Promise<void> {
  const token = newSessionToken();
  const expiresAt = newSessionExpiry();
  await insertSessionRow(token, userId, expiresAt);
  await setSessionCookie(token, expiresAt);
}

export async function endSession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE_NAME)?.value;
  if (token) await getPool().query("DELETE FROM sessions WHERE token = $1", [token]);
  store.delete(SESSION_COOKIE_NAME);
}

type SessionRow = QueryResultRow & {
  user_id: string;
  display_name: string;
  role: Role;
  status: AccountStatus;
  verified: boolean;
  must_change_password: boolean;
  expires_at: Date;
};

/* 读取当前会话用户: 会话过期即删除,角色变更或会话失效后不留宽限期 */
export async function currentUser(): Promise<User | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  const result = await getPool().query(
    "SELECT u.user_id, u.display_name, u.role, u.status, u.verified, u.must_change_password, s.expires_at FROM sessions s JOIN users u ON u.user_id = s.user_id WHERE s.token = $1",
    [token],
  );
  const row = result.rows[0] as SessionRow | undefined;
  if (!row) return null;
  if (row.expires_at.getTime() <= Date.now()) {
    await getPool().query("DELETE FROM sessions WHERE token = $1", [token]);
    return null;
  }
  return { user_id: row.user_id, display_name: row.display_name, role: row.role, status: row.status, verified: row.verified === true, must_change_password: row.must_change_password === true };
}

export async function requireUser(): Promise<User> {
  const user = await currentUser();
  if (!user) throw new ApiError(401, "登录状态已失效，请先登录");
  return user;
}

/* 角色或状态变更后立即清除该账号全部会话, 不留宽限期 */
export async function deleteUserSessions(userId: string): Promise<void> {
  await getPool().query("DELETE FROM sessions WHERE user_id = $1", [userId]);
}
