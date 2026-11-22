import { ok, serve } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";

/* 当前登录用户。作者: XiKeOx */

export async function GET() {
  return serve(async () => {
    const user = await requireUser();
    return ok(user);
  });
}
