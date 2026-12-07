import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AppealForm } from "@/components/auth-appeal-form";
import { currentUser } from "@/lib/server/auth";

export const metadata: Metadata = { title: "账号申诉", description: "为被停用的西科牛账号提交申诉说明。" };

/* 账号申诉页: 登录后即可访问, 停用账号的受限会话同样可提交, 页面按账号状态说明受限原因。作者: XiKeOx */

export default async function AppealPage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  return <AppealForm displayName={user.display_name} restricted={user.status !== "active"} />;
}
