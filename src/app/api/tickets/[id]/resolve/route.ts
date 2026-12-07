import { ok, readJson, serve } from "@/lib/server/api";
import { requireUser } from "@/lib/server/authz";
import { resolveTicket, type TicketResolveInput } from "@/lib/server/ticket-service";
import { notifyTicketResolved } from "@/lib/server/ticket-notify";

/* 给出结论: decision 为 resolve 时标记已解决, 为 reject 时驳回, 必须填写结论。作者: XiKeOx */

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const user = await requireUser();
    const input = await readJson<TicketResolveInput>(request);
    const detail = await resolveTicket(id, user, input);
    await notifyTicketResolved(detail, user);
    return ok(detail);
  });
}
