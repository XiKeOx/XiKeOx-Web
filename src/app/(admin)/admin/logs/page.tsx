import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/server/auth";
import { LogConsole } from "./log-console";

export const metadata: Metadata = { title: "分级日志" };

/* 分级日志页面入口: 审核员, 管理员与开发者可见; 页面只做跳转与展示, 判定在接口层。作者: XiKeOx */
export default async function AdminLogsPage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.role === "user") redirect("/tasks");
  if (user.must_change_password) redirect("/password");
  if (user.status !== "active") return null;
  return <LogConsole viewer={{ user_id: user.user_id, display_name: user.display_name, role: user.role }} />;
}
