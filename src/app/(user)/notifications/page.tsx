import type { Metadata } from "next";
import NotificationList from "@/components/notification-list";

/* 通知中心页面: 未读筛选, 批量已读与红点计数。作者: XiKeOx */

export const metadata: Metadata = { title: "通知中心" };

export default function NotificationsPage() {
  return <NotificationList />;
}
