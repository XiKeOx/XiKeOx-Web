import { ApiError, ok, readJson, serve } from "@/lib/server/api";
import { requireActiveUser } from "@/lib/server/authz";
import { sendMessage } from "@/lib/server/message-service";

/* 发送私信: 仅会话参与人, 工单会话请在工单详情中回复。作者: XiKeOx */

type SendBody = { body?: unknown };

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const user = await requireActiveUser();
    const { id } = await context.params;
    const payload = await readJson<SendBody>(request);
    if (typeof payload.body !== "string") throw new ApiError(400, "请填写消息内容");
    return ok(await sendMessage(id, user, payload.body), 201);
  });
}
