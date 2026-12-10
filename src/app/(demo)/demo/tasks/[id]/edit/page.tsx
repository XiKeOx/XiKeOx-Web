import type { Metadata } from "next";
import { EditTaskView } from "@/components/create-task-view";

export const metadata: Metadata = { title: "修改求助" };

/* 演示修改求助: 与发布页共用表单, 重新提交后自动通过审核。作者: XiKeOx */
export default async function DemoEditTaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EditTaskView key={id} id={id} />;
}
