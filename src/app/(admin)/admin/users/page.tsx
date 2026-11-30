import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/server/auth";
import { UsersView } from "./users-view";

export const metadata: Metadata = { title: "账号管理" };

/* 账号管理页面入口: 服务端先做页面级跳转, 具体权限由接口与服务层再次校验。作者: XiKeOx */
export default async function AdminUsersPage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.role === "user") redirect("/tasks");
  if (user.must_change_password) redirect("/password");
  if (user.role !== "admin" && user.role !== "developer") redirect("/admin");
  if (user.status !== "active") return null;
  return <UsersView actor={user} />;
}
