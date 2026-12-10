import { cookies } from "next/headers";
import { ApiError, ok, readJson, serve } from "@/lib/server/api";
import { requireUser } from "@/lib/server/authz";
import { getPool, withClient } from "@/lib/server/db";
import { hashPassword, verifyPassword } from "@/lib/server/auth";
import { writeAudit } from "@/lib/server/audit";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, SESSION_COOKIE_NAME } from "@/lib/server/config";
import type { Role } from "@/lib/roles";
import { nextPathForRole } from "@/lib/redirect";

/* 本人修改密码: 校验当前密码后更新摘要, 清除强制改密标记, 仅保留当前会话。作者: XiKeOx */

type PasswordBody = { current_password?: string; new_password?: string; next?: string };

/* 审计动作名与账号管理的 account.* 命名空间保持一致 */
const AUDIT_ACTION = "account.change_password";

const HOME_BY_ROLE: Record<Role, string> = { user: "/tasks", reviewer: "/admin", admin: "/admin", developer: "/tasks" };
/* 回跳规则与登录共用: 白名单前缀加角色收窄, 不匹配时回角色首页 */
function returnTarget(raw: unknown, role: Role): string {
  return nextPathForRole(raw, role) || HOME_BY_ROLE[role];
}

export async function POST(request: Request) {
  return serve(async () => {
    const user = await requireUser();
    if (user.role === "developer") throw new ApiError(403, "开发者账号密码只能通过后端配置修改");
    const body = await readJson<PasswordBody>(request);
    const currentPassword = body.current_password || "";
    const newPassword = body.new_password || "";
    if (!currentPassword || !newPassword) throw new ApiError(400, "请填写当前密码与新密码");
    if (newPassword.length < PASSWORD_MIN_LENGTH || newPassword.length > PASSWORD_MAX_LENGTH) {
      throw new ApiError(400, "新密码长度须在" + PASSWORD_MIN_LENGTH + "到" + PASSWORD_MAX_LENGTH + "位之间");
    }
    if (currentPassword === newPassword) throw new ApiError(400, "新密码不能与当前密码相同");
    const stored = await getPool().query("SELECT password_hash, created_at FROM users WHERE user_id = $1", [user.user_id]);
    const storedHash = stored.rows[0]?.password_hash;
    const createdAt = stored.rows[0]?.created_at;
    if (typeof storedHash !== "string" || !(await verifyPassword(currentPassword, storedHash, createdAt))) {
      throw new ApiError(400, "当前密码不正确");
    }
    const passwordHash = await hashPassword(newPassword, createdAt);
    const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value || "";
    await withClient(async client => {
      await client.query("BEGIN");
      try {
        await client.query(
          "UPDATE users SET password_hash = $1, must_change_password = FALSE, updated_at = now() WHERE user_id = $2",
          [passwordHash, user.user_id],
        );
        /* 密码变更后清除其他会话, 当前设备保持登录 */
        const removed = token ? await client.query("DELETE FROM sessions WHERE user_id = $1 AND token <> $2", [user.user_id, token]) : null;
        await writeAudit({
          actorId: user.user_id,
          actorRole: user.role,
          action: AUDIT_ACTION,
          targetType: "user",
          targetId: user.user_id,
          detail: { forced: user.must_change_password === true, sessions_revoked: removed?.rowCount ?? 0 },
        }, client);
        await client.query("COMMIT");
      } catch (error) {
        try { await client.query("ROLLBACK"); } catch { /* 回滚失败时仅保留原异常 */ }
        throw error;
      }
    });
    return ok({
      user: { ...user, must_change_password: false },
      redirect: returnTarget(body.next, user.role),
    });
  });
}
