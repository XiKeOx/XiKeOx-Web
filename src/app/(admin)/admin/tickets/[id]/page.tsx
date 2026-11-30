import type { Metadata } from "next";
import { TicketConsoleView } from "@/components/ticket-console";

export const metadata: Metadata = { title: "工单处理" };

/* 工单处理页: 处理角色可进入, 动作与可见性由服务端判定。作者: XiKeOx */
export default async function AdminTicketDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TicketConsoleView key={id} id={id} />;
}
