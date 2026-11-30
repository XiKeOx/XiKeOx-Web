import type { Metadata } from "next";
import { TicketDetailView } from "@/components/ticket-detail";

export const metadata: Metadata = { title: "工单详情" };

/* 我的工单详情页: 公开消息与系统事件由服务端按可见性裁剪。作者: XiKeOx */
export default async function TicketDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TicketDetailView key={id} id={id} />;
}
