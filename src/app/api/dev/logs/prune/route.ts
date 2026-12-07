import { ok, serve } from "@/lib/server/api";
import { requireDeveloper } from "@/lib/server/authz";
import { setLogContext } from "@/lib/server/logging/request";
import { pruneRawLogs } from "@/lib/server/system-service";

/* 按保留策略清理日志文件: 仅开发者, 写审计与系统级日志。作者: XiKeOx */

export async function POST(request: Request) {
  return serve(async () => {
    const user = await requireDeveloper();
    setLogContext({ actorId: user.user_id, actorRole: user.role });
    return ok(await pruneRawLogs(user));
  }, request);
}
