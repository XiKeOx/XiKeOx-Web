import { ok, readJson, serve } from "@/lib/server/api";
import { requireUser } from "@/lib/server/authz";
import { createTicket, listMyTickets, type TicketCreateInput } from "@/lib/server/ticket-service";
import { notifyTicketCreated } from "@/lib/server/ticket-notify";
import { ensureTicketConversation } from "@/lib/server/message-service";

/* 本人工单列表与提交: 普通用户只能看到本人提交的工单, 处理队列在管理端接口。作者: XiKeOx */

function parseLimit(value: string | null): number | undefined {
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export async function GET(request: Request) {
  return serve(async () => {
    const user = await requireUser();
    const params = new URL(request.url).searchParams;
    return ok(
      await listMyTickets(user, {
        type: params.get("type"),
        status: params.get("status"),
        keyword: params.get("keyword"),
        limit: parseLimit(params.get("limit")),
        offset: parseLimit(params.get("offset")),
      }),
    );
  });
}

export async function POST(request: Request) {
  return serve(async () => {
    const user = await requireUser();
    const input = await readJson<TicketCreateInput>(request);
    const detail = await createTicket(input, user);
    try { await ensureTicketConversation(detail.ticket_id, detail.requester_id, "工单 " + detail.title); } catch { /* 会话建立失败不影响提交 */ }
    await notifyTicketCreated(detail, user);
    return ok(detail, 201);
  });
}
