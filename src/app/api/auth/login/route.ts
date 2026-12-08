import type { QueryResultRow } from "pg";
import { ApiError, ok, readJson, serve } from "@/lib/server/api";
import { getPool } from "@/lib/server/db";
import { startSession, verifyPassword } from "@/lib/server/auth";
import { clearLoginFailures, loginGate, recordLoginFailure } from "@/lib/server/rate-limit";
import type { AccountStatus, Role } from "@/lib/roles";

/* 学号与口令登录。停用账号仍可登录, 但只获得受限会话, 仅能申诉与查看本人信息。作者: XiKeOx */

/* 学号格式与注册, 账号创建保持一致, 格式不合法直接按登录失败处理, 不进入限流表 */
const USER_ID_PATTERN = /^[A-Za-z0-9_-]{4,32}$/;

type LoginBody = { user_id?: string; password?: string };

type AccountRow = QueryResultRow & {
  user_id: string;
  display_name: string;
  role: Role;
  status: AccountStatus;
  verified: boolean;
  must_change_password: boolean;
  password_hash: string;
};

export async function POST(request: Request) {
  return serve(async () => {
    const body = await readJson<LoginBody>(request);
    const userId = (body.user_id || "").trim();
    const password = body.password || "";
    if (!userId || !password) throw new ApiError(400, "请填写学号与口令");
    if (!USER_ID_PATTERN.test(userId)) throw new ApiError(401, "学号或口令不正确");
    /* 同一学号连续失败过多时暂时拒绝, 不区分账号是否存在 */
    const gate = loginGate(userId);
    if (!gate.allowed) {
      const minutes = Math.ceil(gate.retryAfterSeconds / 60);
      throw new ApiError(429, "登录尝试过于频繁，请 " + minutes + " 分钟后再试");
    }
    const result = await getPool().query(
      "SELECT user_id, display_name, role, status, verified, must_change_password, password_hash FROM users WHERE user_id = $1",
      [userId],
    );
    const account = result.rows[0] as AccountRow | undefined;
    /* 不存在的学号不进入失败计数: 未认证请求无法占用限流容量, 也就无法把真实账号的封禁挤掉 */
    if (!account) throw new ApiError(401, "学号或口令不正确");
    if (!(await verifyPassword(password, account.password_hash))) {
      recordLoginFailure(userId);
      throw new ApiError(401, "学号或口令不正确");
    }
    clearLoginFailures(userId);
    await startSession(account.user_id);
    return ok({
      user_id: account.user_id,
      display_name: account.display_name,
      role: account.role,
      status: account.status,
      verified: account.verified === true,
      must_change_password: account.must_change_password === true,
      restricted: account.status !== "active",
    });
  });
}
