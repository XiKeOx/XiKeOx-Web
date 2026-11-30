import type { Metadata } from "next";
import MessageThread from "@/components/message-thread";

/* 会话详情页面: 参与人, 消息与发送入口, 工单会话指向工单详情。作者: XiKeOx */

export const metadata: Metadata = { title: "会话详情" };

export default async function MessageDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <MessageThread conversationId={id} />;
}
