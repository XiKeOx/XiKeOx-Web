import type { Metadata } from "next";
import { SettingsView } from "@/components/settings-view";
import { emailVerificationEnabled } from "@/lib/server/email-verification";

export const metadata: Metadata = { title: "个人设置" };

/* 个人设置页: 当前仅提供邮箱查看与变更, 口令修改仍走独立页面。作者: XiKeOx */
export default function SettingsPage() {
  return <SettingsView emailVerificationEnabled={emailVerificationEnabled()} />;
}
