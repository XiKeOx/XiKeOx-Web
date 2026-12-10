"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ROLE_LABELS, workspaceLabel } from "@/lib/roles";
import { PROJECT_AUTHOR, type User } from "@/lib/tasks";
import { Icon } from "./icons";
import { RoleNav } from "./role-nav";
import { useSidebarScroll } from "./use-sidebar-scroll";

/* 管理端骨架: 顶部身份栏, 按角色裁剪的导航与页面底部作者信息。
   导航只是体验层, 页面与接口仍各自在服务端判定权限。作者: XiKeOx */

export class AdminApiError extends Error {
  constructor(message: string, public readonly status = 0) {
    super(message);
    this.name = "AdminApiError";
  }
}

/* 管理端接口调用: 统一解包 { data }, 失败抛出带状态码的 AdminApiError */
export async function adminRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = typeof init.body === "string" ? { "Content-Type": "application/json", ...init.headers } : init.headers;
  let response: Response;
  try {
    response = await fetch(path, { ...init, credentials: "same-origin", cache: "no-store", headers });
  } catch {
    throw new AdminApiError("无法连接服务, 请检查网络后重试");
  }
  const payload = await response.json().catch(() => null) as unknown;
  if (!response.ok) {
    const raw = payload && typeof payload === "object" ? (payload as { message?: unknown }).message : null;
    const fallback = response.status === 401 ? "登录状态已失效, 请重新登录" : response.status === 403 ? "你没有执行此操作的权限" : response.status === 404 ? "目标记录不存在或已被移除" : "请求未完成, 请稍后重试";
    throw new AdminApiError(typeof raw === "string" && raw ? raw : fallback, response.status);
  }
  if (!payload || typeof payload !== "object" || !("data" in payload)) throw new AdminApiError("接口返回格式不符合约定");
  return (payload as { data: T }).data;
}

export type AdminNoticeState = { message: string; kind: "success" | "error" } | null;

/* 管理端飘窗: 与用户端 .toast 样式一致, 不使用浏览器原生弹窗 */
export function AdminNotice({ notice, onClose }: { notice: AdminNoticeState; onClose: () => void }) {
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => closeRef.current(), notice.kind === "error" ? 9000 : 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  if (!notice) return null;
  return <div className={`toast ${notice.kind === "error" ? "error" : ""}`} role={notice.kind === "error" ? "alert" : "status"}><Icon name={notice.kind === "error" ? "info" : "check"} /><span>{notice.message}</span><button type="button" className="icon-button" aria-label="关闭提示" onClick={() => closeRef.current()}><Icon name="close" size={17} /></button></div>;
}

export function AdminShell({ user, children }: { user: User; children: ReactNode }) {
  const sidebarRef = useSidebarScroll(user.user_id);
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  async function signOut() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
    } catch {
      /* 登出接口失败时仍然跳转登录页, 由页面层重新校验会话 */
    }
    router.replace("/login");
    router.refresh();
  }

  return <div className="app-frame admin-frame">
    <a className="skip-link" href="#main-content">跳到主要内容</a>
    <aside className="sidebar" ref={sidebarRef}>
      <Link href="/admin" className="brand" aria-label={"西科牛，回到" + workspaceLabel(user.role)}><span className="brand-symbol"><Icon name="shield" size={26} /></span><span>西科牛<small>{workspaceLabel(user.role)}</small></span></Link>
      <RoleNav user={user} />
    </aside>
    <div className="main-frame">
      <header className="topbar">
        <div className="campus-label"><Icon name="pin" size={17} /><span>{workspaceLabel(user.role)}</span></div>
        <div className="topbar-actions"><span className={`admin-role-badge role-${user.role}`}>{ROLE_LABELS[user.role]}</span><span className="avatar">{user.display_name.slice(0, 1) || "管"}</span><span className="identity-name">{user.display_name}<small>{user.user_id}</small></span><button type="button" className="icon-button" aria-label="退出登录" title="退出登录" disabled={signingOut} onClick={() => void signOut()}><Icon name="back" size={18} /></button></div>
      </header>
      <main id="main-content" tabIndex={-1} className="content-area">{children}</main>
      <footer className="page-footer"><span>© 2026 {PROJECT_AUTHOR} · {workspaceLabel(user.role)}</span></footer>
    </div>
  </div>;
}
