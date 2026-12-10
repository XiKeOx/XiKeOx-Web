import { ApiError, ok, readJson, serve } from "@/lib/server/api";
import { withClient } from "@/lib/server/db";
import { hashPassword, insertSessionRow, newSessionExpiry, newSessionToken, setSessionCookie } from "@/lib/server/auth";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/lib/server/config";
import { isSettingEnabled } from "@/lib/server/settings";
import { emailInUse, emailVerificationEnabled, verifyEmailCode } from "@/lib/server/email-verification";
import { isEmail, normalizeEmail } from "@/lib/server/mailer";

/* 注册并直接登录。注册只能生成普通用户, 必须校验邮箱验证码; 用户, 验证码消费与会话在同一事务内完成。作者: XiKeOx */

type RegisterBody = { user_id?: string; display_name?: string; email?: unknown; code?: unknown; password?: string };

export async function POST(request: Request) {
  return serve(async () => {
    const body = await readJson<RegisterBody>(request);
    const userId = (body.user_id || "").trim();
    const displayName = (body.display_name || "").trim();
    const password = body.password || "";
    const email = normalizeEmail(body.email);
    const code = body.code;
    const verificationRequired = emailVerificationEnabled();
    if (!/^[A-Za-z0-9_-]{4,32}$/.test(userId)) throw new ApiError(400, "学号须为4到32位字母、数字、下划线或连字符");
    if (!displayName || displayName.length > 20) throw new ApiError(400, "昵称须为1到20字");
    if (verificationRequired && !isEmail(email)) throw new ApiError(400, "请填写有效的邮箱地址");
    if (!verificationRequired && email && !isEmail(email)) throw new ApiError(400, "请填写有效的邮箱地址");
    if (!(await isSettingEnabled("feature.registration"))) throw new ApiError(403, "系统当前未开放自助注册, 请联系管理员或开发者开通账号");
    if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
      throw new ApiError(400, "密码长度须在" + PASSWORD_MIN_LENGTH + "到" + PASSWORD_MAX_LENGTH + "位之间");
    }
    if (email && await emailInUse(email)) throw new ApiError(409, "该邮箱已被使用");
    const taken = await withClient(client => client.query("SELECT 1 FROM users WHERE user_id = $1", [userId]));
    if (taken.rowCount) throw new ApiError(409, "该学号已注册");
    if (verificationRequired) await verifyEmailCode({ email, purpose: "register", code });
    const createdAt = new Date(Math.floor(Date.now() / 1000) * 1000);
    const passwordHash = await hashPassword(password, createdAt);
    const token = newSessionToken();
    const expiresAt = newSessionExpiry();
    await withClient(async client => {
      await client.query("BEGIN");
      try {
        await client.query(
          "INSERT INTO users (user_id, display_name, email, password_hash, role, created_at) VALUES ($1, $2, $3, $4, 'user', $5)",
          [userId, displayName, email || null, passwordHash, createdAt],
        );
        await insertSessionRow(token, userId, expiresAt, client);
        await client.query("COMMIT");
      } catch (error) {
        try { await client.query("ROLLBACK"); } catch { /* 回滚失败时仅保留原异常 */ }
        if ((error as { code?: string }).code === "23505") {
          if ((error as { constraint?: string }).constraint === "ux_users_email_lower") throw new ApiError(409, "该邮箱已被使用");
          throw new ApiError(409, "该学号已注册");
        }
        throw error;
      }
    });
    await setSessionCookie(token, expiresAt);
    return ok({ user_id: userId, display_name: displayName, role: "user", status: "active", verified: true, must_change_password: false }, 201);
  });
}
