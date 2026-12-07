import { ok, readJson, serve } from "@/lib/server/api";
import { requireUser } from "@/lib/server/authz";
import { postTicketMessage, type TicketMessageInput } from "@/lib/server/ticket-service";
import { notifyTicketReplied } from "@/lib/server/ticket-notify";

/* 工单消息: 提交人公开回复, 处理角色可写内部备注; 待补充状态的公开回复回到处理中。作者: XiKeOx */

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const user = await requireUser();
    const input = await readJson<TicketMessageInput>(request);
    const detail = await postTicketMessage(id, user, input);
    await notifyTicketReplied(detail, user);
    return ok(detail);
  });
}
