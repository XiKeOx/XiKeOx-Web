import { ok, serve } from "@/lib/server/api";
import { requireActiveUser } from "@/lib/server/authz";
import { openTaskConversation } from "@/lib/server/tasks-service";
import { validateTaskId } from "@/lib/server/tasks/validation";

/* 求助会话入口: 参与方取得与对方的会话编号, 不存在时建立, 页面据此跳转消息详情。作者: XiKeOx */

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const user = await requireActiveUser();
    return ok(await openTaskConversation(validateTaskId(id), user));
  });
}
