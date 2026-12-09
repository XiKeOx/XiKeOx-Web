import type { Metadata } from "next";
import { CreateTaskView } from "@/components/create-task-view";

export const metadata: Metadata = { title: "发布任务" };

/* 演示发布任务: 提交后写入浏览器本地存储。作者: XiKeOx */
export default function DemoCreateTaskPage() {
  return <CreateTaskView />;
}
