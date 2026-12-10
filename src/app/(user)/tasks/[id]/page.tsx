import type { Metadata } from "next";
import { TaskDetailView } from "@/components/task-detail-view";
export const metadata: Metadata = { title: "求助详情" };
export default async function DetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TaskDetailView key={id} id={id} />;
}
