"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ROLE_LABELS, type Role } from "@/lib/roles";
import { API_MODE, FRONTEND_AUTHOR, PROJECT_AUTHOR, type User } from "@/lib/tasks";
import { Icon, type IconName } from "./icons";
import NotificationBadge from "./notification-badge";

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

type AdminNavItem = { href: string; label: string; icon: IconName; roles: Role[] };

const REVIEWER_PLUS: Role[] = ["reviewer", "admin", "developer"];
const ADMIN_PLUS: Role[] = ["admin", "developer"];

/* 入口与权限矩阵一致: 普通用户不可见任何管理端入口, 不存在的入口不渲染 */
const ADMIN_NAV: AdminNavItem[] = [
  { href: "/admin", label: "工作台", icon: "grid", roles: REVIEWER_PLUS },
  { href: "/admin/review", label: "审核工作台", icon: "check", roles: REVIEWER_PLUS },
  { href: "/admin/tickets", label: "工单中心", icon: "send", roles: REVIEWER_PLUS },
  { href: "/admin/users", label: "账号管理", icon: "person", roles: ADMIN_PLUS },
  { href: "/admin/tasks", label: "任务管理", icon: "box", roles: ADMIN_PLUS },
  { href: "/admin/audit", label: "审计日志", icon: "shield", roles: ADMIN_PLUS },
  { href: "/admin/logs", label: "分级日志", icon: "file", roles: REVIEWER_PLUS },
  { href: "/messages", label: "员工会话", icon: "send", roles: REVIEWER_PLUS },
  { href: "/admin/system", label: "系统运维", icon: "info", roles: ["developer"] },
];

export function AdminShell({ user, children }: { user: User; children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);
  const entries = ADMIN_NAV.filter(item => item.roles.includes(user.role));
  const active = (href: string) => href === "/admin" ? pathname === "/admin" : pathname === href || pathname.startsWith(href + "/");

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
    <aside className="sidebar">
      <Link href="/admin" className="brand" aria-label="西科牛，回到管理端工作台"><span className="brand-symbol"><Icon name="shield" size={26} /></span><span>西科牛<small>管理端 · 校内互助治理</small></span></Link>
      <p className="nav-caption">管理端导航</p>
      <nav aria-label="管理端主导航">
        {entries.map(item => <Link key={item.href} href={item.href} className={`nav-item ${active(item.href) ? "selected" : ""}`} aria-current={active(item.href) ? "page" : undefined}><Icon name={item.icon} />{item.label}{active(item.href) && <span className="nav-dot" />}</Link>)}
        <NotificationBadge className={`nav-item ${pathname.startsWith("/notifications") ? "selected" : ""}`} label="通知与私信" icon="info" href="/notifications" scope="all" />
      </nav>
      <div className="sidebar-note admin-note"><span className="note-icon"><Icon name="shield" size={25} /></span><h2>权力与职责分离。</h2><p>每个管理动作都留痕,<br />页面隐藏不作为权限边界。</p><span className="note-line" /></div>
      <div className="sidebar-bottom">
        <button className="nav-item" type="button" onClick={() => void signOut()} disabled={signingOut}><Icon name="back" />退出登录</button>
        <span className="sidebar-version">XiKeOx · 管理端</span>
      </div>
    </aside>
    <div className="main-frame">
      <header className="topbar">
        <div className="campus-label"><Icon name="pin" size={17} /><span>管理端</span><span className="topbar-separator" /><span className={`mode-badge ${API_MODE}`}>{API_MODE === "demo" ? "演示模式" : "接口模式"}</span></div>
        <div className="topbar-actions"><span className={`admin-role-badge role-${user.role}`}>{ROLE_LABELS[user.role]}</span><span className="avatar">{user.display_name.slice(0, 1) || "管"}</span><span className="identity-name">{user.display_name}<small>{user.user_id}</small></span></div>
      </header>
      <main id="main-content" tabIndex={-1} className="content-area">{children}</main>
      <footer className="page-footer"><span>© 2026 {PROJECT_AUTHOR} · 管理端</span><span>前端实现：{FRONTEND_AUTHOR}</span></footer>
    </div>
  </div>;
}
