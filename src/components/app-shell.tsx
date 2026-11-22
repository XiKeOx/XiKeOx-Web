"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { API_MODE, FRONTEND_AUTHOR, PROJECT_AUTHOR } from "@/lib/tasks";
import { DEMO_USERS } from "@/lib/client/demo";
import { useTasks } from "./task-provider";
import { Icon } from "./icons";
import { ConfirmButton } from "./ui";

const navigation = [{ href: "/tasks", label: "任务大厅", icon: "grid" }, { href: "/tasks/new", label: "发布任务", icon: "plus" }, { href: "/my-tasks", label: "我的任务", icon: "bag" }] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { user, loading, error, refreshing, pending, toast, dismissToast, refresh, switchUser, reset } = useTasks();
  const [help, setHelp] = useState(false);
  function active(href: string) { return href === "/tasks" ? pathname === "/tasks" || (pathname.startsWith("/tasks/") && pathname !== "/tasks/new") : pathname === href; }
  return <div className="app-frame">
    <a className="skip-link" href="#main-content">跳到主要内容</a>
    <aside className="sidebar">
      <Link href="/tasks" className="brand" aria-label="西科牛，回到任务大厅"><span className="brand-symbol"><Icon name="box" size={26} /></span><span>西科牛<small>校园里的顺路搭子</small></span></Link>
      <p className="nav-caption">校园互助</p>
      <nav aria-label="主导航">{navigation.map(item => <Link key={item.href} href={item.href} className={`nav-item ${active(item.href) ? "selected" : ""}`} aria-current={active(item.href) ? "page" : undefined}><Icon name={item.icon} />{item.label}{active(item.href) && <span className="nav-dot" />}</Link>)}</nav>
      <div className="sidebar-note"><span className="note-icon"><Icon name="leaf" size={25} /></span><h2>小小顺路，大大方便。</h2><p>让校内的小事，<br />在彼此的帮助里轻松一点。</p><span className="note-line" /></div>
      <div className="sidebar-bottom"><button className="nav-item" type="button" aria-expanded={help} aria-controls="help-content" onClick={() => setHelp(!help)}><Icon name="help" />使用说明<Icon name="chevron" size={15} /></button>{help && <div id="help-content" className="help-content">发布者填写任务，跑腿员接单后更新进度并提交送达照片，最后由发布者确认。仅限校内互助，费用线下当面结算。</div>}{API_MODE === "demo" && <ConfirmButton className="reset-button" onConfirm={reset} disabled={!!pending} confirmText="确认清除演示记录">重置演示</ConfirmButton>}<span className="sidebar-version">XiKeOx · 校园互助平台</span></div>
    </aside>
    <div className="main-frame">
      <header className="topbar"><div className="campus-label"><Icon name="pin" size={17} /><span>校内学生互助</span><span className="topbar-separator" /><span className={`mode-badge ${API_MODE}`}>{API_MODE === "demo" ? "演示模式" : "接口模式"}</span></div><div className="topbar-actions"><button type="button" className="icon-button" aria-label="刷新任务" disabled={refreshing || !!pending} onClick={() => void refresh()}><Icon name="refresh" size={18} className={refreshing ? "spinning" : ""} /></button><span className="avatar">{user?.display_name.slice(0, 1) || "访"}</span>{API_MODE === "demo" ? <label className="identity-control"><span>演示身份</span><select aria-label="切换演示身份" value={user?.user_id || DEMO_USERS[0].user_id} disabled={!!pending || loading} onChange={event => switchUser(event.target.value)}>{DEMO_USERS.map(actor => <option key={actor.user_id} value={actor.user_id}>{actor.display_name} · {actor.role === "publisher" ? "发布者" : "跑腿员"}</option>)}</select></label> : <span className="identity-name">{user?.display_name || "尚未登录"}<small>{user?.role === "runner" ? "校内跑腿员" : user ? "需求发布者" : "等待后端身份验证"}</small></span>}</div></header>
      <main id="main-content" tabIndex={-1} className="content-area">
        {API_MODE === "demo" && <div className="demo-banner"><Icon name="info" size={16} /><span>当前为前端演示，任务与身份均为示例，数据仅保存在此浏览器。请勿填写真实个人信息。</span></div>}
        {error ? <div className="global-error" role="alert"><Icon name="info" /><h1>暂时无法载入任务</h1><p>{error}</p><button className="button primary" type="button" onClick={() => void refresh()} disabled={refreshing}>重新加载</button>{API_MODE === "api" && <p className="muted">当前使用真实接口模式，未使用演示数据替代接口结果。</p>}</div> : children}
      </main>
      <footer className="page-footer"><span>© 2026 {PROJECT_AUTHOR} · 让校园互助更简单</span><span>前端实现：{FRONTEND_AUTHOR}</span>{API_MODE === "demo" && <span className="mobile-reset"><ConfirmButton className="reset-button" onConfirm={reset} disabled={!!pending} confirmText="确认清除演示记录">重置演示</ConfirmButton></span>}</footer>
    </div>
    {toast && <div className={`toast ${toast.kind}`} role={toast.kind === "error" ? "alert" : "status"}><Icon name={toast.kind === "error" ? "info" : "check"} /><span>{toast.message}</span><button type="button" className="icon-button" aria-label="关闭提示" onClick={dismissToast}><Icon name="close" size={17} /></button></div>}
  </div>;
}
