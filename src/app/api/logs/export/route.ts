import { ApiError, serve } from "@/lib/server/api";
import { requireRole } from "@/lib/server/authz";
import { setLogContext } from "@/lib/server/logging/request";
import { exportLogs } from "@/lib/server/system-service";

/* 导出可见层级日志: 仅管理员与开发者, 结果按可见范围裁剪并写审计。作者: XiKeOx */

function numberParam(value: string | null): number | undefined {
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : undefined;
}

export async function GET(request: Request) {
  return serve(async () => {
    const user = await requireRole("admin", "developer");
    setLogContext({ actorId: user.user_id, actorRole: user.role });
    const params = new URL(request.url).searchParams;
    const result = await exportLogs(user, {
      scope: params.getAll("scope"),
      level: params.get("level") ?? undefined,
      from: params.get("from") ?? undefined,
      to: params.get("to") ?? undefined,
      keyword: params.get("keyword") ?? undefined,
      actorId: params.get("actorId") ?? undefined,
      path: params.get("path") ?? undefined,
    });
    if (result.count === 0) throw new ApiError(404, "当前筛选条件下没有可导出的日志");
    return new Response(result.content + "\n", {
      status: 200,
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Content-Disposition": `attachment; filename="${result.filename}"`,
        "Cache-Control": "no-store",
      },
    });
  }, request);
}
