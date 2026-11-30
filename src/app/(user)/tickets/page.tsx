import type { Metadata } from "next";
import { TicketListView } from "@/components/ticket-list";

export const metadata: Metadata = { title: "我的工单" };

/* 我的工单列表页: 只读本人提交的工单, 不出现处置入口。作者: XiKeOx */
export default function TicketsPage() {
  return <TicketListView />;
}
