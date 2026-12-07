import { ok, serve } from "@/lib/server/api";
import { requireDeveloper } from "@/lib/server/authz";
import { setLogContext } from "@/lib/server/logging/request";
import { listRawLogFiles } from "@/lib/server/system-service";

/* 原始日志文件列表: 仅开发者, 含目录占用与保留策略。作者: XiKeOx */

export async function GET(request: Request) {
  return serve(async () => {
    const user = await requireDeveloper();
    setLogContext({ actorId: user.user_id, actorRole: user.role });
    return ok(await listRawLogFiles(user));
  }, request);
}
