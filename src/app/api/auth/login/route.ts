import type { QueryResultRow } from "pg";
import { ApiError, ok, readJson, serve } from "@/lib/server/api";
import { getPool } from "@/lib/server/db";
import { startSession, verifyPassword } from "@/lib/server/auth";

/* 学号与口令登录,签发会话 Cookie。作者: XiKeOx */

type LoginBody = { user_id?: string; password?: string };

type AccountRow = QueryResultRow & {
  user_id: string;
  display_name: string;
  role: "publisher" | "runner";
  verified: boolean;
  password_hash: string;
};

export async function POST(request: Request) {
  return serve(async () => {
    const body = await readJson<LoginBody>(request);
    const userId = (body.user_id || "").trim();
    const password = body.password || "";
    if (!userId || !password) throw new ApiError(400, "请填写学号与口令");
    const result = await getPool().query(
      "SELECT user_id, display_name, role, verified, password_hash FROM users WHERE user_id = $1",
      [userId],
    );
    const account = result.rows[0] as AccountRow | undefined;
    if (!account || !(await verifyPassword(password, account.password_hash))) {
      throw new ApiError(401, "学号或口令不正确");
    }
    await startSession(account.user_id);
    return ok({ user_id: account.user_id, display_name: account.display_name, role: account.role, verified: account.verified === true });
  });
}
