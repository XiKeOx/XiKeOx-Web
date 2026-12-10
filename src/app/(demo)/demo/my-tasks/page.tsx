import type { Metadata } from "next";
import { MyTasksView } from "@/components/my-tasks-view";

export const metadata: Metadata = { title: "我的求助" };

/* 演示我的求助: 与正式页面共用视图, 数据由演示提供者注入。作者: XiKeOx */
export default function DemoMyTasksPage() {
  return <MyTasksView />;
}
