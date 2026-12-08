import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PasswordForm } from "@/components/auth-password-form";
import { currentUser } from "@/lib/server/auth";

export const metadata: Metadata = { title: "修改口令", description: "修改西科牛账号的登录口令。" };

/* 修改口令页: 必须先登录, next 为改密后回跳的站内路径, 由接口再次校验。作者: XiKeOx */

export default async function PasswordPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.role === "developer") redirect("/admin");
  const params = await searchParams;
  const nextPath = typeof params.next === "string" ? params.next : "";
  return <PasswordForm displayName={user.display_name} forced={user.must_change_password} nextPath={nextPath} />;
}
