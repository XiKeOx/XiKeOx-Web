import type { Metadata } from "next";
import { ConversationInbox } from "@/components/message-thread";

/* 会话列表页面: 本人参与的任务, 工单与员工会话。作者: XiKeOx */

export const metadata: Metadata = { title: "会话" };

export default function MessagesPage() {
  return <ConversationInbox />;
}
