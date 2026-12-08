"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { ROLE_LABELS, canUseBusiness } from "@/lib/roles";
import { API_MODE, FRONTEND_AUTHOR, PROJECT_AUTHOR } from "@/lib/tasks";
import { DEMO_USERS } from "@/lib/client/demo";
import { useTasks } from "./task-provider";
import { Icon, type IconName } from "./icons";
import { ConfirmButton } from "./ui";
import NotificationBadge from "./notification-badge";

/* 用户端导航: 仅普通用户与开发者可见, 审核员与管理员由布局拦截后不渲染这些入口。
   演示模式没有服务端数据, 工单, 通知与私信入口不渲染, 避免进入无法使用的页面。 */
const businessNavigation: { href: string; label: string; icon: IconName; apiOnly?: boolean }[] = [
  { href: "/tasks", label: "任务大厅", icon: "grid" },
  { href: "/tasks/new", label: "发布任务", icon: "plus" },
  { href: "/my-tasks", label: "我的任务", icon: "bag" },
  { href: "/tickets", label: "我的工单", icon: "file", apiOnly: true },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { user, loading, error, authRequired, refreshing, pending, toast, dismissToast, refresh, switchUser, reset } = useTasks();
  const [help, setHelp] = useState(false);
  const business = !!user && user.status === "active" && canUseBusiness(user.role);
  const roleLabel = user ? ROLE_LABELS[user.role] : "尚未登录";
  function active(href: string) {
    if (href === "/tasks") return pathname === "/tasks" || (pathname.startsWith("/tasks/") && pathname !== "/tasks/new" && !pathname.endsWith("/edit"));
    /* 被驳回任务在 /tasks/[id]/edit 修改, 归入我的任务 */
    if (href === "/my-tasks") return pathname === "/my-tasks" || /^\/tasks\/[^/]+\/edit$/.test(pathname);
    if (href === "/tasks/new") return pathname === "/tasks/new";
    return pathname === href || pathname.startsWith(href + "/");
  }
  const navigation = API_MODE === "demo" ? businessNavigation.filter(item => !item.apiOnly) : businessNavigation;
  const navItem = (item: { href: string; label: string; icon: IconName }) => <Link key={item.href} href={item.href} className={`nav-item ${active(item.href) ? "selected" : ""}`} aria-current={active(item.href) ? "page" : undefined}><Icon name={item.icon} />{item.label}{active(item.href) && <span className="nav-dot" />}</Link>;
  return <div className="app-frame">
    <a className="skip-link" href="#main-content">跳到主要内容</a>
    <aside className="sidebar">
      <Link href={business ? "/tasks" : "/"} className="brand" aria-label="西科牛，回到任务大厅"><span className="brand-symbol"><Icon name="box" size={26} /></span><span>西科牛<small>校园里的顺路搭子</small></span></Link>
      {business && <><p className="nav-caption">校园互助</p><nav aria-label="主导航">{navigation.map(navItem)}{user && <Link href={"/profile/" + encodeURIComponent(user.user_id)} className={`nav-item ${active("/profile") ? "selected" : ""}`}><Icon name="person" />我的主页</Link>}{API_MODE === "api" && <><NotificationBadge className={`nav-item ${active("/notifications") ? "selected" : ""}`} label="通知" icon="info" href="/notifications" scope="notifications" /><NotificationBadge className={`nav-item ${active("/messages") ? "selected" : ""}`} label="私信" icon="send" href="/messages" scope="messages" /></>}</nav></>}
      {user && user.role !== "user" && <><p className="nav-caption">管理入口</p><nav aria-label="管理导航"><Link href="/admin" className={`nav-item ${pathname.startsWith("/admin") ? "selected" : ""}`}><Icon name="shield" />管理端</Link><NotificationBadge className="nav-item" label="通知" icon="info" href="/notifications" scope="all" /></nav></>}
      {user && user.status !== "active" && <>
        <p className="nav-caption">受限访问</p>
        <nav aria-label="受限导航">
          <Link href="/tickets" className={"nav-item " + (active("/tickets") ? "selected" : "")}><Icon name="file" />我的工单</Link>
          {API_MODE === "api" && <NotificationBadge className="nav-item" label="通知" icon="info" href="/notifications" scope="all" />}
          <Link href="/appeal" className={"nav-item " + (active("/appeal") ? "selected" : "")}><Icon name="shield" />账号申诉</Link>
        </nav>
        <p className="help-content">账号当前处于受限状态，只能提交申诉、查看本人工单与通知。</p>
      </>}
      <div className="sidebar-note"><span className="note-icon"><Icon name="leaf" size={25} /></span><h2>小小顺路，大大方便。</h2><p>让校内的小事，<br />在彼此的帮助里轻松一点。</p><span className="note-line" /></div>
      <div className="sidebar-bottom"><button className="nav-item" type="button" aria-expanded={help} aria-controls="help-content" onClick={() => setHelp(!help)}><Icon name="help" />使用说明<Icon name="chevron" size={15} /></button>{help && <div id="help-content" className="help-content">任务发布后先由审核员审核，通过后进入任务大厅；接单的同学更新进度并提交送达照片，最后由发布者确认。仅限校内互助，费用线下当面结算。</div>}{API_MODE === "demo" && <ConfirmButton className="reset-button" onConfirm={reset} disabled={!!pending} confirmText="确认清除演示记录">重置演示</ConfirmButton>}<span className="sidebar-version">XiKeOx · 校园互助平台</span></div>
    </aside>
    <div className="main-frame">
      <header className="topbar"><div className="campus-label"><Icon name="pin" size={17} /><span>校内学生互助</span><span className="topbar-separator" /><span className={`mode-badge ${API_MODE}`}>{API_MODE === "demo" ? "演示模式" : "接口模式"}</span></div><div className="topbar-actions"><button type="button" className="icon-button" aria-label="刷新任务" disabled={refreshing || !!pending} onClick={() => void refresh()}><Icon name="refresh" size={18} className={refreshing ? "spinning" : ""} /></button><span className="avatar">{user?.display_name.slice(0, 1) || "访"}</span>{API_MODE === "demo" ? <label className="identity-control"><span>演示身份</span><select aria-label="切换演示身份" value={user?.user_id || DEMO_USERS[0].user_id} disabled={!!pending || loading} onChange={event => switchUser(event.target.value)}>{DEMO_USERS.map(actor => <option key={actor.user_id} value={actor.user_id}>{actor.display_name} · {ROLE_LABELS[actor.role]}</option>)}</select></label> : <span className="identity-name">{user?.display_name || "尚未登录"}<small>{user ? roleLabel : "登录后使用任务功能"}</small></span>}</div></header>
      <main id="main-content" tabIndex={-1} className="content-area">
        {API_MODE === "demo" && <div className="demo-banner"><Icon name="info" size={16} /><span>当前为前端演示，任务与身份均为示例，数据仅保存在此浏览器。演示模式只覆盖任务发布与接取流程，工单, 通知与私信需要在接口模式登录后使用。</span></div>}
        {authRequired && !loading ? <div className="global-error" role="alert"><Icon name="info" /><h1>请先登录</h1><p>登录状态已失效或尚未登录，登录后即可发布与接取任务。</p><Link className="button primary" href="/login">前往登录</Link>{API_MODE === "api" && <p className="muted">当前使用真实接口模式，身份与权限均由服务端判定。</p>}</div>
          : error ? <div className="global-error" role="alert"><Icon name="info" /><h1>暂时无法载入任务</h1><p>{error}</p><button className="button primary" type="button" onClick={() => void refresh()} disabled={refreshing}>重新加载</button>{API_MODE === "api" && <p className="muted">当前使用真实接口模式，未使用演示数据替代接口结果。</p>}</div>
          : <>{user?.must_change_password && <div className="notice-strip" role="status"><Icon name="info" size={18} /><span>首次登录或口令已被重置，请先修改口令后再使用任务功能。</span><Link className="button secondary compact" href="/password">修改口令</Link></div>}{user?.status === "disabled" && <div className="notice-strip" role="alert"><Icon name="shield" size={18} /><span>账号已停用，发布与接单入口已关闭。如需恢复，请提交账号申诉。</span><Link className="button secondary compact" href="/appeal">前往申诉</Link></div>}{children}</>}
      </main>
      <footer className="page-footer"><span>© 2026 {PROJECT_AUTHOR} · 让校园互助更简单</span><span>前端实现：{FRONTEND_AUTHOR}</span>{API_MODE === "demo" && <span className="mobile-reset"><ConfirmButton className="reset-button" onConfirm={reset} disabled={!!pending} confirmText="确认清除演示记录">重置演示</ConfirmButton></span>}</footer>
    </div>
    {toast && <div className={`toast ${toast.kind}`} role={toast.kind === "error" ? "alert" : "status"}><Icon name={toast.kind === "error" ? "info" : "check"} /><span>{toast.message}</span><button type="button" className="icon-button" aria-label="关闭提示" onClick={dismissToast}><Icon name="close" size={17} /></button></div>}
  </div>;
}
