import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/server/auth";
import { AdminShell } from "@/components/admin-shell";
import { FRONTEND_AUTHOR, PROJECT_AUTHOR } from "@/lib/tasks";
import "./admin/admin.css";

/* 管理端布局: 服务端读取会话与角色, 页面层只负责跳转与展示, 真实权限仍由服务层与接口校验。作者: XiKeOx */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.role === "user") redirect("/tasks");
  if (user.must_change_password) redirect("/password");
  if (user.status !== "active") return <RestrictedAccountNotice />;
  return <AdminShell user={user}>{children}</AdminShell>;
}

/* 受限会话不能进入管理端, 只保留申诉入口, 不暴露管理端结构 */
function RestrictedAccountNotice() {
  return <main className="standalone-state"><span className="eyebrow">ACCOUNT RESTRICTED</span><h1>账号已停用</h1><p>当前账号只能提交申诉与查看本人信息, 暂不能进入管理端。请先提交账号申诉, 等待管理员处理。</p><a className="button primary" href="/appeal">提交账号申诉</a><footer>{PROJECT_AUTHOR} · 前端实现：{FRONTEND_AUTHOR}</footer></main>;
}
