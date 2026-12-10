import type { Metadata } from "next";
import { TicketNewView } from "@/components/ticket-new";

export const metadata: Metadata = { title: "新建工单" };

/* 新建工单页: 支持从求助详情带入 type=report 与 taskId, 页面只负责预填与展示。作者: XiKeOx */
export default async function NewTicketPage({ searchParams }: { searchParams: Promise<{ type?: string; taskId?: string }> }) {
  const { type, taskId } = await searchParams;
  return <TicketNewView key={(type || "") + ":" + (taskId || "")} initialType={type} initialTaskId={taskId} />;
}
