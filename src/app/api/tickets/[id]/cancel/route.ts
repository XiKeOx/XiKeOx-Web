import { ok, serve } from "@/lib/server/api";
import { requireUser } from "@/lib/server/authz";
import { cancelTicket, type TicketReasonInput } from "@/lib/server/ticket-service";
import { notifyTicketCancelled } from "@/lib/server/ticket-notify";
import { readOptionalJson } from "../../_body";

/* 撤销工单: 仅提交人, 已解决与终态不可撤销。作者: XiKeOx */

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const user = await requireUser();
    const input = await readOptionalJson<TicketReasonInput>(request);
    const detail = await cancelTicket(id, user, input);
    await notifyTicketCancelled(detail, user);
    return ok(detail);
  });
}
