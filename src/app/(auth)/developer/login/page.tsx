import type { Metadata } from "next";
import { DeveloperLoginForm } from "@/components/developer-login-form";

export const metadata: Metadata = { title: "开发者登录", robots: { index: false, follow: false } };

/* 开发者独立登录入口: 凭证由后端配置文件校验, 与学号登录入口分离。作者: XiKeOx */
export default function DeveloperLoginPage() {
  return <DeveloperLoginForm />;
}
