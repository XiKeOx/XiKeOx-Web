import { ok, serve } from "@/lib/server/api";
import { requireActiveUser } from "@/lib/server/authz";
import { markConversationRead } from "@/lib/server/message-service";

/* 更新本人在会话中的已读位置, 未读数由服务端重新计算。作者: XiKeOx */

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const user = await requireActiveUser();
    const { id } = await context.params;
    return ok(await markConversationRead(id, user));
  });
}
