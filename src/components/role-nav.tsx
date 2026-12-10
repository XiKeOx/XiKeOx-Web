"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { canUseBusiness } from "@/lib/roles";
import type { User } from "@/lib/tasks";
import { Icon, type IconName } from "./icons";
import NotificationBadge from "./notification-badge";

/* 按身份裁剪的统一导航: 业务, 审核, 管理, 开发依次排列, 不再用单一“管理端”入口切换。
   tab 只负责入口与高亮, 真实权限仍由布局与接口判定。作者: XiKeOx */

type NavItem = { href: string; label: string; icon: IconName };
type NavGroup = { caption: string; items: NavItem[] };

function activeHref(href: string, pathname: string): boolean {
  if (href === "/tasks") return pathname === "/tasks" || (pathname.startsWith("/tasks/") && pathname !== "/tasks/new" && !pathname.endsWith("/edit"));
  if (href === "/my-tasks") return pathname === "/my-tasks" || /^\/tasks\/[^/]+\/edit$/.test(pathname);
  if (href === "/tasks/new") return pathname === "/tasks/new";
  if (href === "/admin") return pathname === "/admin";
  return pathname === href || pathname.startsWith(href + "/");
}

function item(entry: NavItem, pathname: string) {
  const selected = activeHref(entry.href, pathname);
  return <Link key={entry.href} href={entry.href} className={"nav-item " + (selected ? "selected" : "")} aria-current={selected ? "page" : undefined}>
    <Icon name={entry.icon} />{entry.label}{selected && <span className="nav-dot" />}
  </Link>;
}

export function RoleNav({ user }: { user: User }) {
  const pathname = usePathname();
  const business = canUseBusiness(user.role);
  const review = user.role === "reviewer" || user.role === "admin" || user.role === "developer";
  const admin = user.role === "admin" || user.role === "developer";
  const developer = user.role === "developer";
  const groups: NavGroup[] = [];

  if (business) {
    groups.push({
      caption: "校园互助",
      items: [
        { href: "/tasks", label: "求助大厅", icon: "grid" },
        { href: "/tasks/new", label: "发布求助", icon: "plus" },
        { href: "/my-tasks", label: "我的求助", icon: "bag" },
        { href: "/tickets", label: "我的工单", icon: "file" },
        { href: "/profile/" + encodeURIComponent(user.user_id), label: "我的主页", icon: "person" },
      ],
    });
  }

  if (review) {
    const items: NavItem[] = [
      { href: "/admin", label: "工作台", icon: "grid" },
      { href: "/admin/review", label: "审核工作台", icon: "check" },
      { href: "/admin/tickets", label: "工单中心", icon: "send" },
      { href: "/admin/logs", label: "分级日志", icon: "file" },
    ];
    groups.push({ caption: "审核与工单", items });
  }

  if (admin) {
    groups.push({
      caption: "管理",
      items: [
        { href: "/admin/users", label: "账号管理", icon: "person" },
        { href: "/admin/tasks", label: "求助管理", icon: "box" },
        { href: "/admin/audit", label: "审计日志", icon: "shield" },
      ],
    });
  }

  if (developer) {
    groups.push({ caption: "开发", items: [{ href: "/admin/system", label: "系统运维", icon: "info" }] });
  }

  groups.push({
    caption: "消息",
    items: [
      { href: "/notifications", label: "通知", icon: "info" },
      { href: "/messages", label: "会话", icon: "send" },
    ],
  });

  if (user.role !== "developer") {
    groups.push({ caption: "账号", items: [{ href: user.role === "user" ? "/settings" : "/admin/settings", label: "个人设置", icon: "gear" }] });
  }

  return <nav aria-label="主导航">
    {groups.map(group => <div key={group.caption} className="nav-group">
      <p className="nav-caption">{group.caption}</p>
      {group.items.map(entry => entry.href === "/notifications"
        ? <NotificationBadge key={entry.href} current={activeHref(entry.href, pathname)} className={"nav-item " + (activeHref(entry.href, pathname) ? "selected" : "")} label={entry.label} icon={entry.icon} href={entry.href} scope={business ? "notifications" : "all"} />
        : entry.href === "/messages"
          ? <NotificationBadge key={entry.href} current={activeHref(entry.href, pathname)} className={"nav-item " + (activeHref(entry.href, pathname) ? "selected" : "")} label={entry.label} icon={entry.icon} href={entry.href} scope="messages" />
          : item(entry, pathname))}
    </div>)}
  </nav>;
}
