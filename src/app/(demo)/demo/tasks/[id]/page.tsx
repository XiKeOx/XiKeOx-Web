import type { Metadata } from "next";
import { TaskDetailView } from "@/components/task-detail-view";

export const metadata: Metadata = { title: "任务详情" };

/* 演示任务详情: 按本地数据渲染, 不请求接口。作者: XiKeOx */
export default async function DemoTaskDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TaskDetailView key={id} id={id} />;
}
