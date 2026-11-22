import { ok, serve } from "@/lib/server/api";
import { endSession } from "@/lib/server/auth";

/* 登出: 删除会话记录并清除凭证。作者: XiKeOx */

export async function POST() {
  return serve(async () => {
    await endSession();
    return ok(null);
  });
}
