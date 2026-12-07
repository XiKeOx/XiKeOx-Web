import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/server/auth";
import { AdminTasksView } from "./tasks-view";

export const metadata: Metadata = { title: "任务管理" };

/* 任务管理页面入口: 全量任务, 强制取消与软删除, 任务业务由任务模块服务实现。作者: XiKeOx */
export default async function AdminTasksPage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.role === "user") redirect("/tasks");
  if (user.must_change_password) redirect("/password");
  if (user.role !== "admin" && user.role !== "developer") redirect("/admin");
  if (user.status !== "active") return null;
  return <AdminTasksView actor={user} />;
}
