import type { Metadata } from "next";
import { ProfileView } from "@/components/profile-view";

export const metadata: Metadata = { title: "个人主页", description: "查看同学在校园互助中的任务记录与互评信用。" };

/* 用户公开主页: 只展示昵称与信用信息, 账号编号出现在地址栏但不参与页面展示。作者: XiKeOx */
export default async function ProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProfileView userId={id} />;
}
