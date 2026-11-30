import { ok, serve } from "@/lib/server/api";
import { requireUser } from "@/lib/server/authz";
import { setLogContext } from "@/lib/server/logging/request";
import { queryLogs } from "@/lib/server/system-service";

/* 分级日志检索: 服务端按角色裁剪可见层级, 越级请求返回 403, 普通用户强制为本人记录。作者: XiKeOx */

function numberParam(value: string | null): number | undefined {
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : undefined;
}

export async function GET(request: Request) {
  return serve(async () => {
    const user = await requireUser();
    setLogContext({ actorId: user.user_id, actorRole: user.role });
    const params = new URL(request.url).searchParams;
    const data = await queryLogs(user, {
      scope: params.getAll("scope"),
      level: params.get("level") ?? undefined,
      from: params.get("from") ?? undefined,
      to: params.get("to") ?? undefined,
      keyword: params.get("keyword") ?? undefined,
      actorId: params.get("actorId") ?? undefined,
      path: params.get("path") ?? undefined,
      page: numberParam(params.get("page")),
      pageSize: numberParam(params.get("pageSize")),
      source: params.get("source") ?? undefined,
    });
    return ok(data);
  }, request);
}
