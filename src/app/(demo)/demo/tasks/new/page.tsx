import type { Metadata } from "next";
import { CreateTaskView } from "@/components/create-task-view";

export const metadata: Metadata = { title: "发布求助" };

/* 演示发布求助: 提交后写入浏览器本地存储。作者: XiKeOx */
export default function DemoCreateTaskPage() {
  return <CreateTaskView />;
}
