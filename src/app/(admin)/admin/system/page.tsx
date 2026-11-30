import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/server/auth";
import { SystemConsole } from "./system-console";

export const metadata: Metadata = { title: "系统运维" };

/* 系统运维页入口: 仅开发者可见, 展示健康检查与功能开关。作者: XiKeOx */
export default async function AdminSystemPage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.role === "user") redirect("/tasks");
  if (user.must_change_password) redirect("/password");
  if (user.role !== "developer") redirect("/admin");
  if (user.status !== "active") return null;
  return <SystemConsole viewer={{ display_name: user.display_name, role: "developer" }} />;
}
