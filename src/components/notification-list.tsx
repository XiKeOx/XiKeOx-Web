"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Icon, type IconName } from "./icons";
import { EmptyState } from "./ui";
import { CATEGORY_LABELS, NOTIFICATION_CATEGORIES, type NotificationCategory } from "@/lib/notify-routing";
import { STAFF_ROLES, type Role } from "@/lib/roles";
import { formatDate } from "@/lib/tasks";
import type { NotificationRecord } from "@/lib/server/notification-service";
import { useTasks } from "./task-provider";
import { announceUnreadChange } from "@/lib/client/unread-events";

/* 通知中心: 未读筛选, 类别筛选, 批量已读与单条已读。红点数量由接口聚合。作者: XiKeOx */

type Notice = { kind: "success" | "error"; message: string };
type Filter = "all" | "unread";

const CATEGORY_ICONS: Record<NotificationCategory, IconName> = {
  ticket: "shield",
  task: "bag",
  account: "person",
  message: "send",
  system: "info",
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: "same-origin",
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const payload = await response.json().catch(() => null) as { data?: T; message?: string } | null;
  if (!response.ok) {
    const message = payload && typeof payload.message === "string"
      ? payload.message
      : response.status === 401 ? "登录状态已失效，请先登录" : response.status === 403 ? "你没有查看通知的权限" : "请求未完成，请稍后重试";
    throw new Error(message);
  }
  if (!payload || !("data" in payload)) throw new Error("接口返回格式不符合约定");
  return payload.data as T;
}

type NotificationLink = { href: string; label: string };

/* 深链按当前角色落到对应外壳: 员工进入管理端处理页, 普通用户回到本人业务页面。
   account 类通知没有可跳转的业务记录, 不渲染详情入口。 */
function refLink(item: NotificationRecord, role: Role | null): NotificationLink | null {
  if (item.category === "account" || !item.ref_id) return null;
  const id = encodeURIComponent(item.ref_id);
  const staff = role !== null && STAFF_ROLES.includes(role);
  const action = staff ? "前往处理" : "查看详情";
  if (item.ref_type === "task") {
    if (role === "reviewer") return { href: "/admin/review", label: action };
    if (role === "admin") return { href: "/admin/tasks", label: action };
    return { href: "/tasks/" + id, label: action };
  }
  if (item.ref_type === "ticket") return { href: (staff ? "/admin/tickets/" : "/tickets/") + id, label: action };
  if (item.ref_type === "conversation") return { href: "/messages/" + id, label: "查看详情" };
  return null;
}

const styles = `
.xn-toolbar{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:16px}
.xn-categories{display:flex;gap:6px;flex-wrap:wrap}
.xn-toggle{display:inline-flex;align-items:center;gap:7px;border:1px solid var(--border);border-radius:6px;background:#fff;padding:8px 13px;font-size:11px;color:#5f6c61}
.xn-toggle:hover{border-color:#c7d4c4;color:var(--primary)}.xn-toggle[aria-pressed="true"]{border-color:transparent;background:#e8f1e6;color:var(--primary);font-weight:600}.xn-toggle[aria-pressed="true"]:hover{background:#e8f1e6;border-color:transparent}
.xn-count{display:inline-grid;place-items:center;min-width:18px;height:17px;padding:0 5px;border-radius:9px;background:#e8ede4;color:#55704a;font-size:11px;font-weight:600}
.xn-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px}
.xn-item{display:flex;gap:14px;background:#fff;border:1px solid var(--border);border-radius:10px;padding:16px 18px;min-width:0}
.xn-item.unread{background:#fbfdf9;border-color:#cfdcc8}
.xn-icon{display:grid;place-items:center;width:36px;height:36px;flex:0 0 36px;border-radius:10px;background:var(--sage);color:#6f8f63}
.xn-icon.ticket{background:#eef1f8;color:#5d7396}
.xn-icon.task{background:#f3f1e6;color:#8b7c4d}
.xn-icon.account{background:#f4eee9;color:#997a5f}
.xn-icon.message{background:#eaf2ed;color:#4f7d63}
.xn-main{flex:1;min-width:0}
.xn-title-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.xn-title-row h2{font-size:13px;font-weight:650;overflow-wrap:anywhere}
.xn-category{border:1px solid var(--border);border-radius:4px;padding:1px 7px;font-size:11px;color:#66735f;white-space:nowrap}
.xn-dot{width:7px;height:7px;border-radius:50%;background:var(--danger);flex:0 0 7px}
.xn-body{margin-top:6px;font-size:12px;color:#5f6c61;line-height:1.8;white-space:pre-wrap;overflow-wrap:anywhere}
.xn-meta{display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin-top:10px;font-size:11px;color:#6b766c}
.xn-link{display:inline-flex;align-items:center;gap:4px;color:var(--primary);font-size:11px}
.xn-link:hover{text-decoration:underline}
.xn-note{margin:16px 0 0;font-size:11px;color:#6b766c}
.xn-loading{padding:48px 24px;text-align:center;color:var(--muted);font-size:12px}
@media(max-width:720px){.xn-item{padding:14px}.xn-meta{gap:10px}}
`;

export default function NotificationList() {
  /* 角色来自求助上下文, 与管理端外壳共用同一份登录态 */
  const { user } = useTasks();
  const role = user?.role ?? null;
  const [filter, setFilter] = useState<Filter>("all");
  const [category, setCategory] = useState<NotificationCategory | "all">("all");
  const [items, setItems] = useState<NotificationRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [unread, setUnread] = useState(0);
  const [unreadByCategory, setUnreadByCategory] = useState<Partial<Record<NotificationCategory, number>>>({});
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), notice.kind === "error" ? 8000 : 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ limit: "100" });
      if (filter === "unread") params.set("unread", "1");
      if (category !== "all") params.set("category", category);
      const data = await request<{
        items: NotificationRecord[];
        total: number;
        unread: number;
        unread_by_category: Partial<Record<NotificationCategory, number>>;
      }>("/api/notifications?" + params.toString());
      setItems(Array.isArray(data.items) ? data.items : []);
      setTotal(Number(data.total) || 0);
      setUnread(Number(data.unread) || 0);
      setUnreadByCategory(data.unread_by_category ?? {});
      setError("");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "无法载入通知，请稍后重试");
    } finally {
      setLoading(false);
    }
  }, [filter, category]);

  useEffect(() => { void load(); }, [load]);

  async function markAll() {
    if (pending || unread === 0) return;
    setPending(true);
    try {
      const data = await request<{ updated: number }>("/api/notifications/read", { method: "POST", body: JSON.stringify({ all: true }) });
      setNotice({ kind: "success", message: data.updated > 0 ? "已标记 " + data.updated + " 条通知为已读" : "当前没有未读通知" });
      announceUnreadChange();
      await load();
    } catch (failure) {
      setNotice({ kind: "error", message: failure instanceof Error ? failure.message : "标记已读未完成" });
    } finally {
      setPending(false);
    }
  }

  async function markOne(id: string) {
    if (pending) return;
    setPending(true);
    try {
      await request("/api/notifications/read", { method: "POST", body: JSON.stringify({ ids: [id] }) });
      announceUnreadChange();
      await load();
    } catch (failure) {
      setNotice({ kind: "error", message: failure instanceof Error ? failure.message : "标记已读未完成" });
    } finally {
      setPending(false);
    }
  }

  const unreadLabel = unread > 99 ? "99+" : String(unread);

  return <div>
    <style>{styles}</style>
    <div className="page-heading">
      <div>

        <h1>通知中心</h1>
        <p className="muted">工单、求助与账号变更在这里汇总。</p>
      </div>
      <button className="button secondary" type="button" disabled={pending || unread === 0} onClick={() => void markAll()}>
        <Icon name="check" size={17} />全部标为已读
      </button>
    </div>
    <div className="xn-toolbar">
      <div className="xn-categories" role="group" aria-label="按类别筛选通知">
        <button type="button" className={`filter-chip ${category === "all" ? "active" : ""}`} aria-pressed={category === "all"} onClick={() => setCategory("all")}>全部类别</button>
        {NOTIFICATION_CATEGORIES.map(key => <button key={key} type="button" className={`filter-chip ${category === key ? "active" : ""}`} aria-pressed={category === key} onClick={() => setCategory(key)}>
          {CATEGORY_LABELS[key]}
          {(unreadByCategory[key] ?? 0) > 0 && <span className="xn-count">{unreadByCategory[key]}</span>}
        </button>)}
      </div>
      <div className="category-filters">
        <button type="button" className="xn-toggle" aria-pressed={filter === "unread"} onClick={() => setFilter(filter === "unread" ? "all" : "unread")}>
          <Icon name="check" size={15} />只看未读{unread > 0 && <span className="xn-count">{unreadLabel}</span>}
        </button>
        <button type="button" className="xn-toggle" onClick={() => void load()} disabled={loading}>
          <Icon name="refresh" size={15} className={loading ? "spinning" : ""} />刷新
        </button>
      </div>
    </div>
    {error ? <div className="empty-state error" role="alert">
      <span className="empty-icon"><Icon name="info" size={30} /></span>
      <h2>暂时无法载入通知</h2>
      <p>{error}</p>
      <div className="action-row">
        <button className="button primary" type="button" onClick={() => void load()} disabled={loading}>重新加载</button>
        {error.includes("登录") && <Link className="button secondary" href="/login">前往登录</Link>}
      </div>
    </div> : loading && !items.length ? <div className="xn-loading" aria-busy="true">正在载入通知…</div> : items.length ? <ul className="xn-list">
      {items.map(item => {
        const link = refLink(item, role);
        return <li key={item.notification_id} className={`xn-item ${item.is_read ? "" : "unread"}`}>
          <span className={`xn-icon ${item.category}`}><Icon name={CATEGORY_ICONS[item.category] ?? "info"} size={18} /></span>
          <div className="xn-main">
            <div className="xn-title-row">
              <h2>{item.title}</h2>
              <span className="xn-category">{CATEGORY_LABELS[item.category] ?? "通知"}</span>
              {!item.is_read && <span className="xn-dot" aria-label="未读" />}
            </div>
            {item.body && <p className="xn-body">{item.body}</p>}
            <div className="xn-meta">
              <span>{formatDate(item.created_at)}</span>
              {link && <Link className="xn-link" href={link.href}>{link.label}<Icon name="arrow" size={14} /></Link>}
              {!item.is_read && <button type="button" className="text-button" disabled={pending} onClick={() => void markOne(item.notification_id)}>标为已读</button>}
            </div>
          </div>
        </li>;
      })}
    </ul> : <EmptyState
      icon="info"
      title={filter === "unread" ? "没有未读通知" : "暂时没有通知"}
      description={filter === "unread" ? "所有通知都已读，新的工单流转与求助状态变化会在这里出现。" : "工单受理、求助审核与账号变更产生结果后，系统会在这里通知你。"}
      action={filter === "unread" ? <button className="button secondary" type="button" onClick={() => setFilter("all")}>查看全部通知</button> : undefined}
    />}
    {notice && <div className={`toast ${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>
      <Icon name={notice.kind === "error" ? "info" : "check"} />
      <span>{notice.message}</span>
      <button type="button" className="icon-button" aria-label="关闭提示" onClick={() => setNotice(null)}><Icon name="close" size={17} /></button>
    </div>}
  </div>;
}
