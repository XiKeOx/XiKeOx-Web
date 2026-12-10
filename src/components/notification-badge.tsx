"use client";

import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
import { Icon, type IconName } from "./icons";
import { UNREAD_CHANGED_EVENT } from "@/lib/client/unread-events";

/* 通知红点: 自取服务端聚合的未读总数(系统通知加未读会话), 供应用外壳接入, 不使用原生弹窗。作者: XiKeOx */

/* 红点口径: all 为导航总数, notifications 只看系统通知, messages 只看未读会话 */
export type NotificationBadgeScope = "all" | "notifications" | "messages";

export type NotificationBadgeProps = {
  className?: string;
  label?: string;
  icon?: IconName;
  href?: string;
  refreshMs?: number;
  showLabel?: boolean;
  scope?: NotificationBadgeScope;
  style?: CSSProperties;
  current?: boolean;
};

export default function NotificationBadge({
  className,
  label = "通知",
  icon = "info",
  href = "/notifications",
  refreshMs = 60000,
  showLabel = true,
  scope = "notifications",
  style,
  current = false,
}: NotificationBadgeProps) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let active = true;
    let sequence = 0;
    async function load() {
      const request = ++sequence;
      try {
        const response = await fetch("/api/notifications?limit=1", { credentials: "same-origin", cache: "no-store" });
        if (!response.ok) {
          if (active && request === sequence) setCount(0);
          return;
        }
        const payload = await response.json() as { data?: { badge?: unknown; unread?: unknown; conversations_unread?: unknown } } | null;
        const raw = scope === "notifications" ? payload?.data?.unread : scope === "messages" ? payload?.data?.conversations_unread : payload?.data?.badge;
        const value = Number(raw);
        if (active && request === sequence && Number.isFinite(value) && value >= 0) setCount(Math.trunc(value));
      } catch {
        /* 网络异常时保留上次计数 */
      }
    }
    void load();
    const timer = window.setInterval(() => { void load(); }, Math.max(refreshMs, 15000));
    const onFocus = () => { void load(); };
    const onVisible = () => { if (document.visibilityState === "visible") void load(); };
    const onUnreadChanged = () => { void load(); };
    window.addEventListener("focus", onFocus);
    window.addEventListener(UNREAD_CHANGED_EVENT, onUnreadChanged);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener(UNREAD_CHANGED_EVENT, onUnreadChanged);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refreshMs, scope]);

  return <Link
    href={href}
    className={className ? "notification-badge " + className : "notification-badge"}
    aria-current={current ? "page" : undefined}
    aria-label={label + (count > 0 ? "，共 " + count + " 条未读" : "，暂无未读")}
    style={{ position: "relative", display: "inline-flex", alignItems: "center", gap: 9, color: "inherit", ...style }}
  >
    <span style={{ position: "relative", display: "inline-flex", flex: "0 0 auto" }}>
      <Icon name={icon} />
      {count > 0 && <span aria-hidden="true" style={{ position: "absolute", top: -7, right: -10, minWidth: 16, height: 16, padding: "0 4px", borderRadius: 8, background: "#a13d36", color: "#fff", fontSize: 11, lineHeight: "16px", textAlign: "center", fontWeight: 700 }}>{count > 99 ? "99+" : count}</span>}
    </span>
    {showLabel && <span>{label}</span>}
    {current && <span className="nav-dot" />}
  </Link>;
}
