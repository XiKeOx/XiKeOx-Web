import { serve } from "@/lib/server/api";
import { requireDeveloper } from "@/lib/server/authz";
import { setLogContext } from "@/lib/server/logging/request";
import { readRawLogFile } from "@/lib/server/system-service";

/* 下载原始日志文件: 仅开发者, 文件名白名单校验后返回原文, 写审计。作者: XiKeOx */

export async function GET(request: Request, context: { params: Promise<{ name: string }> }) {
  return serve(async () => {
    const user = await requireDeveloper();
    setLogContext({ actorId: user.user_id, actorRole: user.role });
    const { name } = await context.params;
    const file = await readRawLogFile(user, name);
    return new Response(file.content, {
      status: 200,
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Content-Disposition": `attachment; filename="${file.name}"`,
        "Cache-Control": "no-store",
      },
    });
  }, request);
}
