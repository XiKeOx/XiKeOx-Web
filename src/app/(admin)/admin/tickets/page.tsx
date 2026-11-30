import type { Metadata } from "next";
import { TicketInboxView } from "@/components/ticket-inbox";

export const metadata: Metadata = { title: "工单中心" };

/* 工单中心: 处理角色可进入, 队列与筛选由 /api/admin/tickets 提供。作者: XiKeOx */
export default function AdminTicketsPage() {
  return <TicketInboxView />;
}
