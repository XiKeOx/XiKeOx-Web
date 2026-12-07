import { ok, readJson, serve } from "@/lib/server/api";
import { requireUser } from "@/lib/server/authz";
import { requestSupplementTicket, type TicketNoteInput } from "@/lib/server/ticket-service";
import { notifyTicketSupplement } from "@/lib/server/ticket-notify";

/* 要求补充: 处理中转为待补充, 必须填写补充说明。作者: XiKeOx */

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const user = await requireUser();
    const input = await readJson<TicketNoteInput>(request);
    const detail = await requestSupplementTicket(id, user, input);
    await notifyTicketSupplement(detail, user);
    return ok(detail);
  });
}
