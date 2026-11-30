import { ok, serve } from "@/lib/server/api";
import { requireUser } from "@/lib/server/authz";
import { reopenTicket, type TicketReasonInput } from "@/lib/server/ticket-service";
import { notifyTicketReopened } from "@/lib/server/ticket-notify";
import { readOptionalJson } from "../../_body";

/* 重新打开: 已解决转为处理中, 仅提交人且只能一次。作者: XiKeOx */

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const user = await requireUser();
    const input = await readOptionalJson<TicketReasonInput>(request);
    const detail = await reopenTicket(id, user, input);
    await notifyTicketReopened(detail, user);
    return ok(detail);
  });
}
