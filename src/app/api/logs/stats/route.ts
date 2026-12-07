import { ok, serve } from "@/lib/server/api";
import { requireUser } from "@/lib/server/authz";
import { setLogContext } from "@/lib/server/logging/request";
import { logStats } from "@/lib/server/system-service";

/* 可见层级内的日志数量与占用统计, 不返回被裁剪层级的数量。作者: XiKeOx */

export async function GET(request: Request) {
  return serve(async () => {
    const user = await requireUser();
    setLogContext({ actorId: user.user_id, actorRole: user.role });
    return ok(await logStats(user));
  }, request);
}
