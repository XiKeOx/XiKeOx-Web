import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SettingsView } from "@/components/settings-view";
import { emailVerificationEnabled } from "@/lib/server/email-verification";
import { currentUser } from "@/lib/server/auth";

export const metadata: Metadata = { title: "个人设置" };

/* 个人设置页: 当前仅提供邮箱查看与变更, 口令修改仍走独立页面。作者: XiKeOx */
export default async function SettingsPage() {
  const user = await currentUser();
  if (user?.role === "developer") redirect("/admin");
  return <SettingsView emailVerificationEnabled={emailVerificationEnabled()} />;
}
