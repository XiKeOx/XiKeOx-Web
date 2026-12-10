import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/server/auth";
import { CreateUserView } from "./create-user-view";

export const metadata: Metadata = { title: "创建账号" };

/* 创建账号独立页: 只有开发者可进入, 初始密码由本页生成或指定。作者: XiKeOx */
export default async function CreateUserPage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.role === "user") redirect("/tasks");
  if (user.must_change_password) redirect("/password");
  if (user.role !== "developer") redirect("/admin/users");
  if (user.status !== "active") return null;
  return <CreateUserView />;
}
