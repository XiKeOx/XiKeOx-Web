"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { ROLE_LABELS, canUseBusiness, workspaceLabel } from "@/lib/roles";
import { PROJECT_AUTHOR } from "@/lib/tasks";
import { useTasks } from "./task-provider";
import { Icon } from "./icons";
import NotificationBadge from "./notification-badge";
import { RoleNav } from "./role-nav";
import { useSidebarScroll } from "./use-sidebar-scroll";

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, error, authRequired, refreshing, pending, toast, dismissToast, refresh } = useTasks();
  const sidebarRef = useSidebarScroll(user?.user_id || "anonymous");
  const [help, setHelp] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const business = !!user && user.status === "active" && canUseBusiness(user.role);
  const roleLabel = user ? ROLE_LABELS[user.role] : "尚未登录";
  const active = (href: string) => href === "/tasks" ? pathname === "/tasks" || (pathname.startsWith("/tasks/") && pathname !== "/tasks/new" && !pathname.endsWith("/edit")) : href === "/my-tasks" ? pathname === "/my-tasks" || /^\/tasks\/[^/]+\/edit$/.test(pathname) : href === "/tasks/new" ? pathname === "/tasks/new" : pathname === href || pathname.startsWith(href + "/");
  /* 退出登录: 清空服务端会话后回到登录页; 接口失败也照常跳转, 由登录页重新校验会话。
     顶栏入口常驻, 保证侧栏底部在窄屏隐藏时仍能退出。 */
  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
    } catch {
      /* 网络异常不阻断退出, 跳转后由页面层重新校验会话 */
    }
    router.replace("/login");
    router.refresh();
  }
  return <div className="app-frame">
    <a className="skip-link" href="#main-content">跳到主要内容</a>
    <aside className="sidebar" ref={sidebarRef}>
      <Link href={business ? "/tasks" : "/admin"} className="brand" aria-label="西科牛"><span className="brand-symbol"><Icon name="box" size={26} /></span><span>西科牛<small>{user && user.role !== "user" ? workspaceLabel(user.role) : "校园互助"}</small></span></Link>
      {user && user.status === "active" && <RoleNav user={user} />}
      {user && user.status !== "active" && <>
        <p className="nav-caption">受限访问</p>
        <nav aria-label="受限导航">
          <Link href="/tickets" className={"nav-item " + (active("/tickets") ? "selected" : "")}><Icon name="file" />我的工单</Link>
          <NotificationBadge className="nav-item" label="通知" icon="info" href="/notifications" scope="all" />
          <Link href="/appeal" className={"nav-item " + (active("/appeal") ? "selected" : "")}><Icon name="shield" />账号申诉</Link>
        </nav>
        <p className="help-content">账号当前处于受限状态，只能提交申诉、查看本人工单与通知。</p>
      </>}
      <div className="sidebar-bottom">{business && <><button className="nav-item" type="button" aria-expanded={help} aria-controls="help-content" onClick={() => setHelp(!help)}><Icon name="help" />使用说明<Icon name="chevron" size={15} className={help ? "open" : ""} /></button><div id="help-content" className="help-content" hidden={!help}>求助审核通过后才进入大厅；送达需上传凭证；费用线下结算。</div></>}</div>
    </aside>
    <div className="main-frame">
      <header className="topbar"><div className="campus-label"><Icon name="pin" size={17} /><span>{user ? workspaceLabel(user.role) : "校内学生互助"}</span></div><div className="topbar-actions">{business && <button type="button" className="icon-button" aria-label="刷新求助" disabled={refreshing || !!pending} onClick={() => void refresh()}><Icon name="refresh" size={18} className={refreshing ? "spinning" : ""} /></button>}<span className="avatar">{user?.display_name.slice(0, 1) || "访"}</span><span className="identity-name">{user?.display_name || "尚未登录"}<small>{user ? roleLabel : "登录后使用求助功能"}</small></span><button type="button" className="icon-button" aria-label="退出登录" title="退出登录" disabled={signingOut} onClick={() => void signOut()}><Icon name="back" size={18} /></button></div></header>
      <main id="main-content" tabIndex={-1} className="content-area">
        {authRequired && !loading ? <div className="global-error" role="alert"><Icon name="info" /><h1>请先登录</h1><p>登录状态已失效或尚未登录，登录后即可发布与接取求助。</p><Link className="button primary" href="/login">前往登录</Link></div>
          : error ? <div className="global-error" role="alert"><Icon name="info" /><h1>暂时无法载入求助</h1><p>{error}</p><button className="button primary" type="button" onClick={() => void refresh()} disabled={refreshing}>重新加载</button></div>
          : <>{user?.must_change_password && <div className="notice-strip" role="status"><Icon name="info" size={18} /><span>首次登录或密码已被重置，请先修改密码后再使用求助功能。</span><Link className="button secondary compact" href="/password">修改密码</Link></div>}{user?.status === "disabled" && <div className="notice-strip" role="alert"><Icon name="shield" size={18} /><span>账号已停用，发布与接单入口已关闭。如需恢复，请提交账号申诉。</span><Link className="button secondary compact" href="/appeal">前往申诉</Link></div>}{children}</>}
      </main>
      <footer className="page-footer"><span>© 2026 {PROJECT_AUTHOR}</span></footer>
    </div>
    {toast && <div className={`toast ${toast.kind}`} role={toast.kind === "error" ? "alert" : "status"}><Icon name={toast.kind === "error" ? "info" : "check"} /><span>{toast.message}</span><button type="button" className="icon-button" aria-label="关闭提示" onClick={dismissToast}><Icon name="close" size={17} /></button></div>}
  </div>;
}
