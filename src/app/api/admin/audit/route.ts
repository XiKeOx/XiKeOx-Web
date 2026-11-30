import { ok, serve } from "@/lib/server/api";
import { requireAdmin } from "@/lib/server/authz";
import { listAuditLogs } from "@/lib/server/users-service";

/* 审计日志检索: 按时间, 操作者与动作筛选, 只读。作者: XiKeOx */
export async function GET(request: Request) {
  return serve(async () => {
    const actor = await requireAdmin();
    const params = new URL(request.url).searchParams;
    return ok(await listAuditLogs(actor, {
      from: params.get("from"),
      to: params.get("to"),
      actor: params.get("actor"),
      action: params.get("action"),
      page: params.get("page"),
      pageSize: params.get("pageSize"),
    }));
  });
}
