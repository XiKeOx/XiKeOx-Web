import type { Metadata } from "next";
import { EditTaskView } from "@/components/create-task-view";

export const metadata: Metadata = { title: "修改求助" };

/* 被驳回求助的修改入口, 与发布表单共用组件。作者: XiKeOx */

export default async function EditTaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EditTaskView key={id} id={id} />;
}
