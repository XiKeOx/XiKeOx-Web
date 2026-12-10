import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SettingsView } from "@/components/settings-view";
import { emailVerificationEnabled } from "@/lib/server/email-verification";
import { currentUser } from "@/lib/server/auth";

export const metadata: Metadata = { title: "个人设置" };

/* 管理端个人设置: 复用用户端设置组件, 仅审核员与管理员可进入。
   开发者资料由后端配置维护, 不提供个人设置, 直接回到管理端工作台。作者: XiKeOx */
export default async function AdminSettingsPage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.role !== "reviewer" && user.role !== "admin") redirect("/admin");
  return <SettingsView emailVerificationEnabled={emailVerificationEnabled()} />;
}
