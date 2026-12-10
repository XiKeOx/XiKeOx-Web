import type { Metadata } from "next";
import { MyTasksView } from "@/components/my-tasks-view";
export const metadata: Metadata = { title: "我的求助" };
export default function MyTasksPage() { return <MyTasksView />; }
