import { cookies } from "next/headers";
import { ApiError, ok, readJson, serve } from "@/lib/server/api";
import { requireActiveUser } from "@/lib/server/authz";
import { withClient } from "@/lib/server/db";
import { verifyPassword } from "@/lib/server/auth";
import { writeAudit } from "@/lib/server/audit";
import { SESSION_COOKIE_NAME } from "@/lib/server/config";
import { currentEmail, emailInUse, emailVerificationEnabled, verifyEmailCode } from "@/lib/server/email-verification";
import { isEmail, normalizeEmail } from "@/lib/server/mailer";
import { safeNotifyEvent } from "@/lib/server/notify-events";

/* 当前邮箱读取与变更: 变更必须同时提供新邮箱验证码与当前密码, 成功后清除其他会话。作者: XiKeOx */

export async function GET() {
  return serve(async () => {
    const user = await requireActiveUser();
    if (user.role === "developer") throw new ApiError(403, "开发者账号资料由后端配置维护");
    return ok({ email: await currentEmail(user.user_id) });
  });
}

export async function PATCH(request: Request) {
  return serve(async () => {
    const user = await requireActiveUser();
    if (user.role === "developer") throw new ApiError(403, "开发者账号资料由后端配置维护");
    const body = await readJson<{ email?: unknown; code?: unknown; password?: unknown }>(request);
    const email = normalizeEmail(body.email);
    const code = body.code;
    const password = typeof body.password === "string" ? body.password : "";
    const verificationRequired = emailVerificationEnabled();
    if (!isEmail(email)) throw new ApiError(400, "请填写有效的邮箱地址");
    if (!password) throw new ApiError(400, "请输入当前密码");
    const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value || "";
    const current = await withClient(async client => {
      const result = await client.query("SELECT email, password_hash, created_at FROM users WHERE user_id = $1", [user.user_id]);
      return result.rows[0] as { email: string | null; password_hash: string; created_at: Date } | undefined;
    });
    if (!current) throw new ApiError(404, "账号不存在");
    if (current.email && normalizeEmail(current.email) === email) throw new ApiError(400, "新邮箱与当前邮箱相同");
    if (await emailInUse(email, user.user_id)) throw new ApiError(409, "该邮箱已被其他账号使用");
    if (!(await verifyPassword(password, current.password_hash, current.created_at))) throw new ApiError(400, "当前密码不正确");
    if (verificationRequired) await verifyEmailCode({ email, purpose: "change", code, userId: user.user_id });
    const saved = await withClient(async client => {
      await client.query("BEGIN");
      try {
        if (await emailInUse(email, user.user_id)) throw new ApiError(409, "该邮箱已被其他账号使用");
        await client.query("UPDATE users SET email = $1, updated_at = now() WHERE user_id = $2", [email, user.user_id]);
        /* 邮箱属于安全信息, 变更后清除其他设备的会话 */
        if (token) await client.query("DELETE FROM sessions WHERE user_id = $1 AND token <> $2", [user.user_id, token]);
        await writeAudit({
          actorId: user.user_id,
          actorRole: user.role,
          action: "account.email_change",
          targetType: "user",
          targetId: user.user_id,
          detail: { had_email: Boolean(current.email) },
        }, client);
        await client.query("COMMIT");
        return email;
      } catch (error) {
        try { await client.query("ROLLBACK"); } catch { /* 回滚失败时仅保留原异常 */ }
        if ((error as { code?: string }).code === "23505") throw new ApiError(409, "该邮箱已被其他账号使用");
        throw error;
      }
    });
    await safeNotifyEvent(
      "account.updated",
      { title: "邮箱已更新", body: "你的账号邮箱已更新, 如非本人操作请立即联系管理员", refType: "user", refId: user.user_id, dedupeKey: String(Date.now()) },
      { targetUserId: user.user_id },
    );
    return ok({ email: saved });
  });
}
