import { ok, serve } from "@/lib/server/api";
import { requireDeveloper } from "@/lib/server/authz";
import { setLogContext } from "@/lib/server/logging/request";
import { systemHealth } from "@/lib/server/system-service";

/* 系统健康检查: 数据库连通, 运行时长, 版本, 表计数与日志占用, 仅开发者。作者: XiKeOx */

export async function GET(request: Request) {
  return serve(async () => {
    const user = await requireDeveloper();
    setLogContext({ actorId: user.user_id, actorRole: user.role });
    return ok(await systemHealth());
  }, request);
}
