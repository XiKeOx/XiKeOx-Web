"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Icon, type IconName } from "./icons";
import { ConfirmButton } from "./ui";
import { useTasks } from "./task-provider";
import { DEMO_USERS } from "@/lib/client/demo";
import { ROLE_LABELS } from "@/lib/roles";
import { FRONTEND_AUTHOR, PROJECT_AUTHOR } from "@/lib/tasks";

/* 演示区外框: 只承载任务大厅, 发布, 我的任务与详情, 与正式站点的导航和数据完全隔离。作者: XiKeOx */

const links: { href: string; label: string; icon: IconName }[] = [
  { href: "/demo", label: "任务大厅", icon: "grid" },
  { href: "/demo/tasks/new", label: "发布任务", icon: "plus" },
  { href: "/demo/my-tasks", label: "我的任务", icon: "bag" },
];

export function DemoShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { user, loading, error, refreshing, pending, toast, dismissToast, switchUser, refresh, reset } = useTasks();
  const active = (href: string) => href === "/demo" ? pathname === "/demo" || /^\/demo\/tasks\/(?!new)[^/]+$/.test(pathname) : pathname === href || pathname.startsWith(href + "/");
  return <div className="app-frame">
    <aside className="sidebar">
      <Link href="/demo" className="brand" aria-label="西科牛演示，回到任务大厅"><span className="brand-symbol"><Icon name="box" size={26} /></span><span>西科牛<small>演示模式</small></span></Link>
      <p className="nav-caption">演示流程</p>
      <nav aria-label="演示导航">{links.map(item => <Link key={item.href} href={item.href} className={"nav-item " + (active(item.href) ? "selected" : "")} aria-current={active(item.href) ? "page" : undefined}><Icon name={item.icon} />{item.label}{active(item.href) && <span className="nav-dot" />}</Link>)}</nav>
    </aside>
    <div className="main-frame">
      <header className="topbar">
        <div className="campus-label"><Icon name="pin" size={17} /><span>演示环境</span><span className="topbar-separator" /><span className="mode-badge demo">演示数据</span></div>
        <div className="topbar-actions">
          <span className="avatar">{user?.display_name.slice(0, 1) || "访"}</span>
          <label className="identity-control"><span>演示身份</span><select aria-label="切换演示身份" value={user?.user_id || DEMO_USERS[0].user_id} disabled={!!pending || loading} onChange={event => switchUser(event.target.value)}>{DEMO_USERS.map(actor => <option key={actor.user_id} value={actor.user_id}>{actor.display_name} · {ROLE_LABELS[actor.role]}</option>)}</select></label>
        </div>
      </header>
      <main id="main-content" tabIndex={-1} className="content-area">
        <div className="demo-banner" role="note">
          <Icon name="info" size={16} />
          <p>任务与身份均为示例，数据只保存在此浏览器，不会写入平台。</p>
          <div className="demo-banner-actions">
            <Link href="/login" className="demo-banner-exit"><Icon name="back" size={15} />返回正式入口</Link>
            <ConfirmButton className="demo-banner-reset" disabled={!!pending} onConfirm={reset} confirmText="确认清除演示记录">重置演示数据</ConfirmButton>
          </div>
        </div>
        {error
          ? <div className="global-error" role="alert"><Icon name="info" size={30} /><h1>演示数据无法载入</h1><p>{error}</p><div className="demo-error-actions"><button className="button primary" type="button" disabled={refreshing} onClick={() => void refresh()}>{refreshing ? "正在重试…" : "重试"}</button><ConfirmButton className="button secondary" disabled={!!pending} onConfirm={reset} confirmText="确认清除演示记录">重置演示数据</ConfirmButton></div></div>
          : children}
      </main>
      <footer className="page-footer"><span>© 2026 {PROJECT_AUTHOR}</span><span>前端实现：{FRONTEND_AUTHOR}</span></footer>
    </div>
    {toast && <div className={`toast ${toast.kind}`} role={toast.kind === "error" ? "alert" : "status"}><Icon name={toast.kind === "error" ? "info" : "check"} /><span>{toast.message}</span><button type="button" className="icon-button" aria-label="关闭提示" onClick={dismissToast}><Icon name="close" size={17} /></button></div>}
  </div>;
}
