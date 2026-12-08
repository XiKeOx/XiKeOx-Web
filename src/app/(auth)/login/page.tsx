import type { Metadata } from "next";
import { LoginForm } from "@/components/auth-login-form";

export const metadata: Metadata = { title: "登录", description: "使用学号与口令登录西科牛校内学生跑腿互助平台。" };

/* 登录入口: 公开页面, 按登录结果的角色分流由表单组件完成。
   next 为登录前的目标站内路径, 仅作回跳提示, 实际回跳范围由表单再校验。作者: XiKeOx */

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const params = await searchParams;
  const nextPath = typeof params.next === "string" ? params.next : "";
  return <LoginForm nextPath={nextPath} />;
}
