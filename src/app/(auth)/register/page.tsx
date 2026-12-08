import type { Metadata } from "next";
import { RegisterForm } from "@/components/auth-register-form";
import { emailVerificationEnabled } from "@/lib/server/email-verification";

export const metadata: Metadata = { title: "注册", description: "注册西科牛普通用户账号, 发布求助与接下顺路的小忙。" };

/* 注册入口: 公开页面, 自助注册只能得到普通用户身份。作者: XiKeOx */

export default function RegisterPage() {
  return <RegisterForm emailVerificationEnabled={emailVerificationEnabled()} />;
}
