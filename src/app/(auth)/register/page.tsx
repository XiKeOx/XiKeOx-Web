import type { Metadata } from "next";
import { RegisterForm } from "@/components/auth-register-form";
import { emailVerificationEnabled } from "@/lib/server/email-verification";
import { isSettingEnabled } from "@/lib/server/settings";

export const metadata: Metadata = { title: "注册", description: "注册西科牛普通用户账号, 发布求助与接下顺路的小忙。" };

/* 注册入口: 公开页面, 自助注册只能得到普通用户身份。
   邮箱验证开关与注册开关都在请求期读取, 不在构建期固化。作者: XiKeOx */

export const dynamic = "force-dynamic";

export default async function RegisterPage() {
  const registrationEnabled = await isSettingEnabled("feature.registration");
  return <RegisterForm emailVerificationEnabled={emailVerificationEnabled()} registrationEnabled={registrationEnabled} />;
}
