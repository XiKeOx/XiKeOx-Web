import { ApiError, ok, readJson, serve } from "@/lib/server/api";
import { getPool } from "@/lib/server/db";
import { hashPassword, startSession } from "@/lib/server/auth";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/lib/server/config";

/* 注册并直接登录。学号即登录账号,业务身份在注册时确定。作者: XiKeOx */

type RegisterBody = { user_id?: string; display_name?: string; password?: string; role?: string };

export async function POST(request: Request) {
  return serve(async () => {
    const body = await readJson<RegisterBody>(request);
    const userId = (body.user_id || "").trim();
    const displayName = (body.display_name || "").trim();
    const password = body.password || "";
    if (!/^[A-Za-z0-9_-]{4,32}$/.test(userId)) throw new ApiError(400, "学号须为4到32位字母、数字、下划线或连字符");
    if (!displayName || displayName.length > 20) throw new ApiError(400, "昵称须为1到20字");
    if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
      throw new ApiError(400, "口令长度须在" + PASSWORD_MIN_LENGTH + "到" + PASSWORD_MAX_LENGTH + "位之间");
    }
    if (body.role !== "publisher" && body.role !== "runner") throw new ApiError(400, "请选择有效的业务身份");
    const passwordHash = await hashPassword(password);
    try {
      await getPool().execute(
        "INSERT INTO users (user_id, display_name, password_hash, role) VALUES (?, ?, ?, ?)",
        [userId, displayName, passwordHash, body.role],
      );
    } catch (error) {
      if ((error as { code?: string }).code === "ER_DUP_ENTRY") throw new ApiError(409, "该学号已注册");
      throw error;
    }
    await startSession(userId);
    return ok({ user_id: userId, display_name: displayName, role: body.role, verified: true }, 201);
  });
}
