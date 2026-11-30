import { ok, serve } from "@/lib/server/api";
import { requireRole } from "@/lib/server/authz";
import { listTicketQueue } from "@/lib/server/ticket-service";

/* 工单队列: 按角色可见类型裁剪, 支持类型, 状态, 处理人与关键字筛选。作者: XiKeOx */

function parseLimit(value: string | null): number | undefined {
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export async function GET(request: Request) {
  return serve(async () => {
    const user = await requireRole("reviewer", "admin", "developer");
    const params = new URL(request.url).searchParams;
    return ok(
      await listTicketQueue(user, {
        type: params.get("type"),
        status: params.get("status"),
        assignee: params.get("assignee"),
        keyword: params.get("keyword"),
        limit: parseLimit(params.get("limit")),
        offset: parseLimit(params.get("offset")),
      }),
    );
  });
}
