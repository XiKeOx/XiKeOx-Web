import { ok, serve } from "@/lib/server/api";
import { requireUser } from "@/lib/server/authz";
import { claimTicket } from "@/lib/server/ticket-service";
import { notifyTicketClaimed } from "@/lib/server/ticket-notify";
import { addTicketParticipant } from "@/lib/server/message-service";

/* 认领工单: 单条原子更新, 只有第一个认领成功的处理人生效。作者: XiKeOx */

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const user = await requireUser();
    const detail = await claimTicket(id, user);
    try { await addTicketParticipant(detail.ticket_id, user.user_id); } catch { /* 会话建立失败不影响认领 */ }
    await notifyTicketClaimed(detail, user);
    return ok(detail);
  });
}
