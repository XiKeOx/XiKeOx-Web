import type { Metadata } from "next";
import { LoginForm } from "@/components/auth-login-form";

export const metadata: Metadata = { title: "登录", description: "使用学号与口令登录西科牛校内学生跑腿互助平台。" };

/* 登录入口: 公开页面, 按登录结果的角色分流由表单组件完成。作者: XiKeOx */

export default function LoginPage() {
  return <LoginForm />;
}
