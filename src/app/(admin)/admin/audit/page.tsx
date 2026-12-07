import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/server/auth";
import { AuditView } from "./audit-view";

export const metadata: Metadata = { title: "审计日志" };

/* 审计日志页面入口: 只读展示, 权限由服务端与接口判定。作者: XiKeOx */
export default async function AdminAuditPage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.role === "user") redirect("/tasks");
  if (user.must_change_password) redirect("/password");
  if (user.role !== "admin" && user.role !== "developer") redirect("/admin");
  if (user.status !== "active") return null;
  return <AuditView actor={user} />;
}
