import type { Metadata } from "next";
import { CreateTaskView } from "@/components/create-task-view";
export const metadata: Metadata = { title: "发布任务" };
export default function NewTaskPage() { return <CreateTaskView />; }
