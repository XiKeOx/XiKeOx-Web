import { ApiError, ok, readJson, serve } from "@/lib/server/api";
import { requireUser } from "@/lib/server/authz";
import { countUnreadConversations } from "@/lib/server/message-service";
import { unreadSummary, markNotificationsRead } from "@/lib/server/notification-service";

/* 标记通知已读: 按编号或全部未读, 返回剩余未读数。作者: XiKeOx */

type ReadBody = { ids?: unknown; all?: unknown };

export async function POST(request: Request) {
  return serve(async () => {
    const user = await requireUser();
    const body = await readJson<ReadBody>(request).catch(() => ({} as ReadBody));
    const all = body.all === true;
    let ids: string[] | null = null;
    if (!all) {
      if (!Array.isArray(body.ids) || !body.ids.length) throw new ApiError(400, "请选择要标记的通知");
      ids = body.ids.map(value => String(value));
    }
    const updated = await markNotificationsRead(user.user_id, ids);
    const summary = await unreadSummary(user.user_id);
    const conversationsUnread = await countUnreadConversations(user.user_id);
    return ok({
      updated,
      unread: summary.total,
      unread_by_category: summary.byCategory,
      conversations_unread: conversationsUnread,
      badge: summary.total + conversationsUnread,
    });
  });
}
