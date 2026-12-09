"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { ROLE_LABELS, canUseBusiness } from "@/lib/roles";
import { FRONTEND_AUTHOR, PROJECT_AUTHOR } from "@/lib/tasks";
import { useTasks } from "./task-provider";
import { Icon, type IconName } from "./icons";
import NotificationBadge from "./notification-badge";

/* 用户端导航: 仅普通用户与开发者可见, 审核员与管理员由布局拦截后不渲染这些入口。作者: XiKeOx */
const businessNavigation: { href: string; label: string; icon: IconName }[] = [
  { href: "/tasks", label: "任务大厅", icon: "grid" },
  { href: "/tasks/new", label: "发布任务", icon: "plus" },
  { href: "/my-tasks", label: "我的任务", icon: "bag" },
  { href: "/tickets", label: "我的工单", icon: "file" },
  { href: "/settings", label: "个人设置", icon: "gear" },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, error, authRequired, refreshing, pending, toast, dismissToast, refresh } = useTasks();
  const [help, setHelp] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const business = !!user && user.status === "active" && canUseBusiness(user.role);
  const roleLabel = user ? ROLE_LABELS[user.role] : "尚未登录";
  /* 开发者账号资料由后端配置维护, 不展示个人设置入口 */
  const navigation = businessNavigation.filter(item => user?.role !== "developer" || item.href !== "/settings");
  function active(href: string) {
    if (href === "/tasks") return pathname === "/tasks" || (pathname.startsWith("/tasks/") && pathname !== "/tasks/new" && !pathname.endsWith("/edit"));
    /* 被驳回任务在 /tasks/[id]/edit 修改, 归入我的任务 */
    if (href === "/my-tasks") return pathname === "/my-tasks" || /^\/tasks\/[^/]+\/edit$/.test(pathname);
    if (href === "/tasks/new") return pathname === "/tasks/new";
    return pathname === href || pathname.startsWith(href + "/");
  }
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
  const navItem = (item: { href: string; label: string; icon: IconName }) => <Link key={item.href} href={item.href} className={`nav-item ${active(item.href) ? "selected" : ""}`} aria-current={active(item.href) ? "page" : undefined}><Icon name={item.icon} />{item.label}{active(item.href) && <span className="nav-dot" />}</Link>;
  return <div className="app-frame">
    <a className="skip-link" href="#main-content">跳到主要内容</a>
    <aside className="sidebar">
      <Link href={business ? "/tasks" : "/"} className="brand" aria-label="西科牛，回到任务大厅"><span className="brand-symbol"><Icon name="box" size={26} /></span><span>西科牛<small>校园里的顺路搭子</small></span></Link>
      {business && <><p className="nav-caption">校园互助</p><nav aria-label="主导航">{navigation.map(navItem)}{user && <Link href={"/profile/" + encodeURIComponent(user.user_id)} className={`nav-item ${active("/profile") ? "selected" : ""}`}><Icon name="person" />我的主页</Link>}<NotificationBadge className={`nav-item ${active("/notifications") ? "selected" : ""}`} label="通知" icon="info" href="/notifications" scope="notifications" /><NotificationBadge className={`nav-item ${active("/messages") ? "selected" : ""}`} label="私信" icon="send" href="/messages" scope="messages" /></nav></>}
      {user && user.role !== "user" && <><p className="nav-caption">管理入口</p><nav aria-label="管理导航"><Link href="/admin" className={`nav-item ${pathname.startsWith("/admin") ? "selected" : ""}`}><Icon name="shield" />管理端</Link><NotificationBadge className="nav-item" label="通知" icon="info" href="/notifications" scope="all" /></nav></>}
      {user && user.status !== "active" && <>
        <p className="nav-caption">受限访问</p>
        <nav aria-label="受限导航">
          <Link href="/tickets" className={"nav-item " + (active("/tickets") ? "selected" : "")}><Icon name="file" />我的工单</Link>
          <NotificationBadge className="nav-item" label="通知" icon="info" href="/notifications" scope="all" />
          <Link href="/appeal" className={"nav-item " + (active("/appeal") ? "selected" : "")}><Icon name="shield" />账号申诉</Link>
        </nav>
        <p className="help-content">账号当前处于受限状态，只能提交申诉、查看本人工单与通知。</p>
      </>}
      <div className="sidebar-note"><span className="note-icon"><Icon name="leaf" size={25} /></span><h2>小小顺路，大大方便。</h2><p>让校内的小事，<br />在彼此的帮助里轻松一点。</p><span className="note-line" /></div>
      <div className="sidebar-bottom"><button className="nav-item" type="button" aria-expanded={help} aria-controls="help-content" onClick={() => setHelp(!help)}><Icon name="help" />使用说明<Icon name="chevron" size={15} /></button>{help && <div id="help-content" className="help-content">任务发布后先由审核员审核，通过后进入任务大厅；接单的同学更新进度并提交送达照片，最后由发布者确认。仅限校内互助，费用线下当面结算。</div>}<button className="nav-item" type="button" onClick={() => void signOut()} disabled={signingOut}><Icon name="back" />{signingOut ? "正在退出…" : "退出登录"}</button><span className="sidebar-version">XiKeOx · 校园互助平台</span></div>
    </aside>
    <div className="main-frame">
      <header className="topbar"><div className="campus-label"><Icon name="pin" size={17} /><span>校内学生互助</span><span className="topbar-separator" /><Link className="mode-badge" href="/demo">演示入口</Link></div><div className="topbar-actions"><button type="button" className="icon-button" aria-label="刷新任务" disabled={refreshing || !!pending} onClick={() => void refresh()}><Icon name="refresh" size={18} className={refreshing ? "spinning" : ""} /></button><span className="avatar">{user?.display_name.slice(0, 1) || "访"}</span><span className="identity-name">{user?.display_name || "尚未登录"}<small>{user ? roleLabel : "登录后使用任务功能"}</small></span><button type="button" className="icon-button" aria-label="退出登录" title="退出登录" disabled={signingOut} onClick={() => void signOut()}><Icon name="back" size={18} /></button></div></header>
      <main id="main-content" tabIndex={-1} className="content-area">
        {authRequired && !loading ? <div className="global-error" role="alert"><Icon name="info" /><h1>请先登录</h1><p>登录状态已失效或尚未登录，登录后即可发布与接取任务。</p><Link className="button primary" href="/login">前往登录</Link></div>
          : error ? <div className="global-error" role="alert"><Icon name="info" /><h1>暂时无法载入任务</h1><p>{error}</p><button className="button primary" type="button" onClick={() => void refresh()} disabled={refreshing}>重新加载</button></div>
          : <>{user?.must_change_password && <div className="notice-strip" role="status"><Icon name="info" size={18} /><span>首次登录或口令已被重置，请先修改口令后再使用任务功能。</span><Link className="button secondary compact" href="/password">修改口令</Link></div>}{user?.status === "disabled" && <div className="notice-strip" role="alert"><Icon name="shield" size={18} /><span>账号已停用，发布与接单入口已关闭。如需恢复，请提交账号申诉。</span><Link className="button secondary compact" href="/appeal">前往申诉</Link></div>}{children}</>}
      </main>
      <footer className="page-footer"><span>© 2026 {PROJECT_AUTHOR} · 让校园互助更简单</span><span>前端实现：{FRONTEND_AUTHOR}</span></footer>
    </div>
    {toast && <div className={`toast ${toast.kind}`} role={toast.kind === "error" ? "alert" : "status"}><Icon name={toast.kind === "error" ? "info" : "check"} /><span>{toast.message}</span><button type="button" className="icon-button" aria-label="关闭提示" onClick={dismissToast}><Icon name="close" size={17} /></button></div>}
  </div>;
}
