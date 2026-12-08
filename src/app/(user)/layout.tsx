import type { ReactNode } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { TaskProvider } from "@/components/task-provider";
import { API_MODE } from "@/lib/tasks";
import { currentUser } from "@/lib/server/auth";

/* 用户端页面外框: 接口模式先按会话判定登录与改密, 演示模式保持本地演示身份, 不强制登录。作者: XiKeOx */

/* 与 src/proxy.ts 约定的原始路径请求头 */
const PATH_HEADER = "x-xikeox-path";

/* 还原代理写入的原始路径, 无法还原时返回空串 */
function originalPath(raw: string | null): string {
  if (!raw) return "";
  try {
    const path = decodeURI(raw);
    return path.startsWith("/") && !path.startsWith("//") ? path : "";
  } catch {
    return "";
  }
}

/* 任务大厅与我的任务属于业务页面, 停用账号与审核员, 管理员都不能进入 */
function taskHallPath(path: string): boolean {
  return path === "/tasks" || path.startsWith("/tasks/") || path === "/my-tasks" || path.startsWith("/my-tasks/");
}

/* 受限会话只能查看本人信息, 公开主页与业务页面都属于受限范围 */
function restrictedPath(path: string): boolean {
  return taskHallPath(path) || path === "/profile" || path.startsWith("/profile/");
}

export default async function UserLayout({ children }: { children: ReactNode }) {
  if (API_MODE === "api") {
    const user = await currentUser();
    if (!user) redirect("/login");
    const path = originalPath((await headers()).get(PATH_HEADER));
    if (user.must_change_password) redirect("/password" + (path ? "?next=" + encodeURIComponent(path) : ""));
    if (restrictedPath(path) && user.status !== "active") redirect("/appeal");
    if (taskHallPath(path) && (user.role === "reviewer" || user.role === "admin")) redirect("/admin");
  }
  return <TaskProvider><AppShell>{children}</AppShell></TaskProvider>;
}
