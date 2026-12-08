import { randomInt } from "node:crypto";
import type { PoolClient } from "pg";
import { getPool, withClient } from "./db";
import { ApiError } from "./api";
import { hashPassword, verifyPassword } from "./auth";
import { isEmail, normalizeEmail, sendVerificationCode } from "./mailer";

/* 邮箱验证码: 注册与邮箱变更共用一套一次性验证码。
   验证码只保存 scrypt 摘要, 10 分钟过期, 最多尝试 5 次; 同一邮箱 1 分钟内只能重发一次。
   发送失败会删除刚写入的记录, 允许用户立即重试。作者: XiKeOx */

export type VerifyPurpose = "register" | "change";

const CODE_TTL_MS = 10 * 60 * 1000;
const RESEND_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;
const MAX_PER_HOUR = 10;
/* 全局发送上限: 防止被用于给大量地址群发邮件, 进程内按小时计数 */
const GLOBAL_SEND_LIMIT = 60;

const globalSend = { count: 0, windowStart: 0 };

function checkGlobalQuota(now: number): void {
  if (!globalSend.windowStart || now - globalSend.windowStart > 60 * 60 * 1000) {
    globalSend.windowStart = now;
    globalSend.count = 0;
  }
  if (globalSend.count >= GLOBAL_SEND_LIMIT) throw new ApiError(429, "邮件发送过于频繁，请稍后再试");
}

/* 邮箱验证开关: 键或值为空时按关闭处理, 仅显式 true/1 时启用;
   只影响验证码链路, 不影响邮箱字段与已绑定邮箱 */
export function emailVerificationEnabled(): boolean {
  const raw = (process.env.EMAIL_VERIFICATION_ENABLED || "").trim().toLowerCase();
  return raw === "true" || raw === "1";
}

export function validPurpose(value: unknown): value is VerifyPurpose {
  return value === "register" || value === "change";
}

export function normalizeCode(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/* 邮箱是否已被其他账号占用 */
export async function emailInUse(email: string, excludeUserId?: string | null): Promise<boolean> {
  const result = await getPool().query(
    "SELECT 1 FROM users WHERE lower(email) = $1 AND ($2::text IS NULL OR user_id <> $2) LIMIT 1",
    [normalizeEmail(email), excludeUserId ?? null],
  );
  return Boolean(result.rowCount);
}

export async function currentEmail(userId: string): Promise<string | null> {
  const result = await getPool().query("SELECT email FROM users WHERE user_id = $1", [userId]);
  const row = result.rows[0] as { email: string | null } | undefined;
  return row?.email ?? null;
}

/* 生成并发送验证码; 调用方需先校验邮箱可用性与功能开关 */
export async function issueEmailCode(input: { email: unknown; purpose: VerifyPurpose; userId?: string | null }): Promise<void> {
  const email = normalizeEmail(input.email);
  if (!isEmail(email)) throw new ApiError(400, "请填写有效的邮箱地址");
  const now = Date.now();
  checkGlobalQuota(now);
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const codeHash = await hashPassword(code);
  const expiresAt = new Date(now + CODE_TTL_MS);
  let verificationId: string | null = null;
  try {
    verificationId = await withClient(async client => {
      await client.query("BEGIN");
      try {
        /* 顺带清理过期记录, 避免验证码表无限增长 */
        await client.query("DELETE FROM email_verifications WHERE created_at < now() - interval '7 days'");
        const recent = await client.query(
          "SELECT created_at FROM email_verifications WHERE email = $1 AND purpose = $2 ORDER BY created_at DESC LIMIT 1",
          [email, input.purpose],
        );
        const latest = recent.rows[0] as { created_at: Date } | undefined;
        if (latest && now - new Date(latest.created_at).getTime() < RESEND_MS) {
          throw new ApiError(429, "验证码发送过于频繁，请 1 分钟后再试");
        }
        const hourly = await client.query(
          "SELECT count(*)::int AS total FROM email_verifications WHERE email = $1 AND created_at > now() - interval '1 hour'",
          [email],
        );
        if (Number((hourly.rows[0] as { total?: number } | undefined)?.total ?? 0) >= MAX_PER_HOUR) {
          throw new ApiError(429, "该邮箱验证码请求过于频繁，请稍后再试");
        }
        /* 新验证码发出后, 之前未使用的同类验证码立即失效 */
        await client.query(
          "UPDATE email_verifications SET consumed_at = now() WHERE email = $1 AND purpose = $2 AND consumed_at IS NULL",
          [email, input.purpose],
        );
        const inserted = await client.query(
          "INSERT INTO email_verifications (email, purpose, user_id, code_hash, expires_at) VALUES ($1, $2, $3, $4, $5) RETURNING verification_id",
          [email, input.purpose, input.userId ?? null, codeHash, expiresAt],
        );
        await client.query("COMMIT");
        return String((inserted.rows[0] as { verification_id: string }).verification_id);
      } catch (error) {
        try { await client.query("ROLLBACK"); } catch { /* 回滚失败时仅保留原异常 */ }
        throw error;
      }
    });
    await sendVerificationCode(email, code, input.purpose);
    globalSend.count += 1;
  } catch (error) {
    if (verificationId) await getPool().query("DELETE FROM email_verifications WHERE verification_id = $1", [verificationId]).catch(() => undefined);
    if (error instanceof ApiError) throw error;
    console.error("[mail] 验证码邮件发送失败:", error instanceof Error ? error.message : String(error));
    throw new ApiError(502, "验证码邮件发送失败，请稍后重试");
  }
}

type CodeRow = { verification_id: string; code_hash: string; attempts: number };

/* 校验并消费验证码: 在独立事务中提交尝试次数与消费状态, 失败也保留计数,
   业务事务随后执行; 若业务失败, 验证码已消费, 需要重新获取。 */
export async function verifyEmailCode(input: { email: unknown; purpose: VerifyPurpose; code: unknown; userId?: string | null }): Promise<void> {
  const email = normalizeEmail(input.email);
  const code = normalizeCode(input.code);
  if (!isEmail(email)) throw new ApiError(400, "请填写有效的邮箱地址");
  if (!/^\d{6}$/.test(code)) throw new ApiError(400, "请填写 6 位验证码");
  const failure = await withClient(async client => {
    await client.query("BEGIN");
    try {
      const result = await client.query(
        "SELECT verification_id, code_hash, attempts FROM email_verifications"
        + " WHERE email = $1 AND purpose = $2 AND consumed_at IS NULL AND expires_at > now()"
        + " AND ($3::text IS NULL OR user_id = $3)"
        + " ORDER BY created_at DESC LIMIT 1 FOR UPDATE",
        [email, input.purpose, input.userId ?? null],
      );
      const row = result.rows[0] as CodeRow | undefined;
      if (!row) { await client.query("ROLLBACK"); return new ApiError(400, "验证码已失效，请重新获取"); }
      if (Number(row.attempts) >= MAX_ATTEMPTS) {
        await client.query("UPDATE email_verifications SET consumed_at = now() WHERE verification_id = $1", [row.verification_id]);
        await client.query("COMMIT");
        return new ApiError(400, "验证码尝试次数过多，请重新获取");
      }
      const matched = await verifyPassword(code, row.code_hash);
      if (!matched) {
        await client.query("UPDATE email_verifications SET attempts = attempts + 1 WHERE verification_id = $1", [row.verification_id]);
        await client.query("COMMIT");
        return new ApiError(400, "验证码不正确");
      }
      await client.query("UPDATE email_verifications SET consumed_at = now() WHERE verification_id = $1", [row.verification_id]);
      await client.query("COMMIT");
      return null;
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch { /* 回滚失败时仅保留原异常 */ }
      throw error;
    }
  });
  if (failure) throw failure;
}
