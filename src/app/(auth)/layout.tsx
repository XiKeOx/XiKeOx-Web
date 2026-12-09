import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "@/components/icons";
import { FRONTEND_AUTHOR, PROJECT_AUTHOR } from "@/lib/tasks";

/* 认证与申诉页面的公共外框: 不含任务导航, 登录与注册页未登录也可访问。作者: XiKeOx */

export default function AuthLayout({ children }: { children: ReactNode }) {
  return <div className="app-frame" style={{ display: "flex", flexDirection: "column" }}>
    <header className="topbar" style={{ width: "100%", maxWidth: 960, margin: "0 auto" }}>
      <Link className="brand" href="/login" style={{ margin: 0 }} aria-label="西科牛，返回登录入口"><span className="brand-symbol"><Icon name="box" size={26} /></span><span>西科牛<small>校园里的顺路搭子</small></span></Link>
      <div className="campus-label"><Icon name="pin" size={17} /><span>校内学生互助</span><span className="topbar-separator" /><Link className="mode-badge" href="/demo">演示入口</Link></div>
    </header>
    <main id="main-content" tabIndex={-1} className="content-area" style={{ width: "100%", maxWidth: 960, paddingTop: 34 }}>
      {children}
    </main>
    <footer className="page-footer" style={{ width: "100%", maxWidth: 960, margin: "0 auto" }}>
      <span>© 2026 {PROJECT_AUTHOR} · 让校园互助更简单</span>
      <span>前端实现：{FRONTEND_AUTHOR}</span>
    </footer>
  </div>;
}
