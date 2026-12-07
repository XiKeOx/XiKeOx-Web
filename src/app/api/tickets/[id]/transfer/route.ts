import { ok, serve } from "@/lib/server/api";
import { requireUser } from "@/lib/server/authz";
import { transferTicket, type TicketTransferInput } from "@/lib/server/ticket-service";
import { notifyTicketTransferred } from "@/lib/server/ticket-notify";
import { addTicketParticipant } from "@/lib/server/message-service";
import { readOptionalJson } from "../../_body";

/* 转派工单: 仅管理员与开发者, 目标账号必须能处理该类型, 转给自己即为接管。作者: XiKeOx */

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const user = await requireUser();
    const input = await readOptionalJson<TicketTransferInput>(request);
    const detail = await transferTicket(id, user, input);
    if (detail.assignee_id) { try { await addTicketParticipant(detail.ticket_id, detail.assignee_id); } catch { /* 会话建立失败不影响转派 */ } }
    await notifyTicketTransferred(detail, user);
    return ok(detail);
  });
}
