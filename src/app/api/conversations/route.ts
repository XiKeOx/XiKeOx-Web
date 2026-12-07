import { ApiError, ok, readJson, serve } from "@/lib/server/api";
import { requireActiveUser, requireStaff } from "@/lib/server/authz";
import { countUnreadConversations, createStaffConversation, listConversations } from "@/lib/server/message-service";

/* 会话列表与员工会话创建: 列表只返回本人参与的会话, 用户之间不能主动发起私信。作者: XiKeOx */

type CreateBody = { target_user_id?: unknown; title?: unknown };

export async function GET() {
  return serve(async () => {
    const user = await requireActiveUser();
    const items = await listConversations(user.user_id);
    return ok({ items, unread: await countUnreadConversations(user.user_id) });
  });
}

export async function POST(request: Request) {
  return serve(async () => {
    const user = await requireStaff();
    const body = await readJson<CreateBody>(request);
    const targetUserId = typeof body.target_user_id === "string" ? body.target_user_id : "";
    if (!targetUserId.trim()) throw new ApiError(400, "请填写需要联系的账号");
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (title.length > 80) throw new ApiError(400, "会话标题不能超过80字");
    return ok(await createStaffConversation(user, targetUserId, title || undefined), 201);
  });
}
