import { ApiError, ok, serve } from "@/lib/server/api";
import { requireUser } from "@/lib/server/authz";
import { countUnreadConversations } from "@/lib/server/message-service";
import { listNotifications } from "@/lib/server/notification-service";
import { isNotificationCategory } from "@/lib/notify-routing";

/* 本人通知列表与未读数: 支持未读筛选, 类别筛选与分页。红点由服务端聚合。作者: XiKeOx */

export async function GET(request: Request) {
  return serve(async () => {
    const user = await requireUser();
    const params = new URL(request.url).searchParams;
    const unreadOnly = params.get("unread") === "1" || params.get("unread") === "true";
    const categoryValue = params.get("category");
    if (categoryValue && !isNotificationCategory(categoryValue)) throw new ApiError(400, "通知类别无效");
    const limit = Number(params.get("limit"));
    const offset = Number(params.get("offset"));
    const list = await listNotifications(user.user_id, {
      unreadOnly,
      category: categoryValue && isNotificationCategory(categoryValue) ? categoryValue : undefined,
      limit: Number.isFinite(limit) && limit > 0 ? Math.trunc(limit) : undefined,
      offset: Number.isFinite(offset) && offset > 0 ? Math.trunc(offset) : undefined,
    });
    const conversationsUnread = await countUnreadConversations(user.user_id);
    return ok({
      items: list.items,
      total: list.total,
      unread: list.unread,
      unread_by_category: list.unreadByCategory,
      conversations_unread: conversationsUnread,
      badge: list.unread + conversationsUnread,
    });
  });
}
