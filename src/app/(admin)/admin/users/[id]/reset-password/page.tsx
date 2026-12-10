import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/server/auth";
import { ResetPasswordView } from "./reset-password-view";

export const metadata: Metadata = { title: "重置密码" };

/* 重置密码独立页: 管理员与开发者可用, 目标权限由服务层再次判定。作者: XiKeOx */
export default async function ResetPasswordPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ name?: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.role === "user") redirect("/tasks");
  if (user.must_change_password) redirect("/password");
  if (user.role !== "admin" && user.role !== "developer") redirect("/admin");
  if (user.status !== "active") return null;
  const { id } = await params;
  const { name } = await searchParams;
  return <ResetPasswordView userId={id} displayName={typeof name === "string" ? name : undefined} />;
}
