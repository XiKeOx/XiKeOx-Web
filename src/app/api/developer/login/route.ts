import { ApiError, ok, readJson, serve } from "@/lib/server/api";
import { startSession } from "@/lib/server/auth";
import { withClient } from "@/lib/server/db";
import { writeAudit } from "@/lib/server/audit";
import { DEVELOPER_ACCOUNT } from "@/lib/server/developer.config";
import { isDeveloperUsername, verifyDeveloperPassword } from "@/lib/server/developer-auth";
import { clearLoginFailures, loginGate, recordLoginFailure } from "@/lib/server/rate-limit";

/* 开发者独立登录: 用户名与密码缺一不可, 凭证只来自配置文件, 不读取数据库密码。作者: XiKeOx */

/* 审计动作标识: 管理端审计页按同一取值展示中文标签 */
const LOGIN_ACTION = "account.developer_login";

export async function POST(request: Request) {
  return serve(async () => {
    const body = await readJson<{ username?: string; password?: string }>(request);
    const username = (body.username || "").trim();
    const password = body.password || "";
    if (!username || !password) throw new ApiError(400, "请填写用户名与口令");
    /* 未配置的用户名直接按凭证错误返回, 不进入限流表: 任意用户名无法撑大失败记录 */
    if (!isDeveloperUsername(username)) throw new ApiError(401, "用户名或口令不正确");
    /* 只有配置用户名才进入限流: 计数键取配置值, 与请求中书写形式无关 */
    const key = "developer:" + DEVELOPER_ACCOUNT.username;
    const gate = loginGate(key);
    if (!gate.allowed) {
      const minutes = Math.ceil(gate.retryAfterSeconds / 60);
      throw new ApiError(429, "登录尝试过于频繁，请 " + minutes + " 分钟后再试");
    }
    if (!verifyDeveloperPassword(password)) {
      recordLoginFailure(key);
      throw new ApiError(401, "用户名或密码不正确");
    }
    clearLoginFailures(key);
    /* 开发者身份就绪检查在事务外: 未就绪时不删除任何既有会话 */
    const exists = await withClient(client =>
      client.query("SELECT 1 FROM users WHERE user_id = $1 AND role = 'developer'", [DEVELOPER_ACCOUNT.username]),
    );
    if (!exists.rowCount) throw new ApiError(503, "开发者身份未就绪，请稍后重试");
    /* 清理该账号全部既有会话并写登录审计: 删除与审计同事务提交, 结果只保留全部成功或全部回滚 */
    await withClient(async client => {
      await client.query("BEGIN");
      try {
        const removed = await client.query("DELETE FROM sessions WHERE user_id = $1", [DEVELOPER_ACCOUNT.username]);
        const revoked = removed.rowCount ?? 0;
        await writeAudit({
          actorId: DEVELOPER_ACCOUNT.username,
          actorRole: "developer",
          action: LOGIN_ACTION,
          targetType: "user",
          targetId: DEVELOPER_ACCOUNT.username,
          detail: { sessions_revoked: revoked },
        }, client);
        await client.query("COMMIT");
      } catch (error) {
        try { await client.query("ROLLBACK"); } catch { /* 回滚失败时仅保留原异常 */ }
        throw error;
      }
    });
    /* 新会话在审计提交后签发: 签发失败即无会话, 下次登录会再次清理残留 */
    await startSession(DEVELOPER_ACCOUNT.username);
    return ok({
      user_id: DEVELOPER_ACCOUNT.username,
      display_name: DEVELOPER_ACCOUNT.displayName,
      role: "developer",
      status: "active",
      verified: true,
      must_change_password: false,
    });
  });
}
