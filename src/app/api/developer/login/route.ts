import { ApiError, ok, readJson, serve } from "@/lib/server/api";
import { startSession } from "@/lib/server/auth";
import { getPool } from "@/lib/server/db";
import { DEVELOPER_ACCOUNT } from "@/lib/server/developer.config";
import { isDeveloperUsername, verifyDeveloperPassword } from "@/lib/server/developer-auth";
import { clearLoginFailures, loginGate, recordLoginFailure } from "@/lib/server/rate-limit";

/* 开发者独立登录: 用户名与密码缺一不可, 凭证只来自配置文件, 不读取数据库密码。作者: XiKeOx */

export async function POST(request: Request) {
  return serve(async () => {
    const body = await readJson<{ username?: string; password?: string }>(request);
    const username = (body.username || "").trim();
    const password = body.password || "";
    if (!username || !password) throw new ApiError(400, "请填写用户名与密码");
    const key = "developer:" + username;
    const gate = loginGate(key);
    if (!gate.allowed) {
      const minutes = Math.ceil(gate.retryAfterSeconds / 60);
      throw new ApiError(429, "登录尝试过于频繁，请 " + minutes + " 分钟后再试");
    }
    if (!isDeveloperUsername(username) || !verifyDeveloperPassword(password)) {
      recordLoginFailure(key);
      throw new ApiError(401, "用户名或密码不正确");
    }
    clearLoginFailures(key);
    const exists = await getPool().query("SELECT 1 FROM users WHERE user_id = $1 AND role = 'developer'", [DEVELOPER_ACCOUNT.username]);
    if (!exists.rowCount) throw new ApiError(503, "开发者身份未就绪，请稍后重试");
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
