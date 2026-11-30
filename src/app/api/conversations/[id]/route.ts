import { ok, serve } from "@/lib/server/api";
import { requireActiveUser } from "@/lib/server/authz";
import { getConversationDetail } from "@/lib/server/message-service";

/* 会话详情: 仅会话参与人可见, 工单会话消息按提交人可见范围过滤。作者: XiKeOx */

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const user = await requireActiveUser();
    const { id } = await context.params;
    const { messages, ...conversation } = await getConversationDetail(id, user);
    return ok({ conversation, messages });
  });
}
