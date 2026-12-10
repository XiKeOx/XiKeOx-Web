"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import { EmptyState } from "./ui";
import { formatDate } from "@/lib/tasks";
import { announceUnreadChange } from "@/lib/client/unread-events";
import type { ConversationMessage, ConversationSummary } from "@/lib/server/message-service";

/* 会话详情: 展示参与人, 消息与发送入口; 工单会话只展示消息并指向工单详情。作者: XiKeOx */

type Notice = { kind: "success" | "error"; message: string };

const TYPE_LABELS: Record<ConversationSummary["type"], string> = {
  task: "求助会话",
  ticket: "工单会话",
  staff: "员工会话",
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
      : response.status === 401 ? "登录状态已失效，请先登录" : response.status === 403 ? "你不是该会话的参与人" : response.status === 404 ? "会话不存在或已移除" : "请求未完成，请稍后重试";
    throw new Error(message);
  }
  if (!payload || !("data" in payload)) throw new Error("接口返回格式不符合约定");
  return payload.data as T;
}

const styles = `
.xm-card{background:#fff;border:1px solid var(--border);border-radius:10px;padding:20px;min-width:0}
.xm-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:12px;max-height:520px;overflow:auto}
.xm-item{background:#f7f9f5;border:1px solid #edf1e9;border-radius:8px;padding:11px 14px;min-width:0}
.xm-item.internal{background:#fcf7ea;border-color:#ecdfbf}
.xm-item.system{background:#f4f6f1;border-color:#e8ece4;text-align:center}
.xm-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:11px;color:#6b766c}
.xm-author{color:#54734b;font-weight:600;font-size:11px}
.xm-tag{border:1px solid #e3d6b3;border-radius:4px;padding:0 6px;font-size:11px;color:#9a7f43}
.xm-body{margin-top:6px;font-size:12px;line-height:1.9;color:#4c5c50;white-space:pre-wrap;overflow-wrap:anywhere}
.xm-item.system .xm-body{color:#8a9781}
.xm-empty{padding:42px 18px;text-align:center;color:var(--muted);font-size:12px}
.xm-composer{margin-top:16px;background:#fff;border:1px solid var(--border);border-radius:10px;padding:15px}
.xm-composer textarea{min-height:88px;font-size:12px}
.xm-composer-foot{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-top:10px;flex-wrap:wrap}
.xm-hint{font-size:11px;color:#6b766c}
.xm-error{color:var(--danger);font-size:11px;margin:0 0 12px}
.xm-link{color:var(--primary);text-decoration:underline;text-underline-offset:3px}
.xv-toolbar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:16px}
.xv-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px}
.xv-item{display:block;background:#fff;border:1px solid var(--border);border-radius:10px;padding:16px 18px;min-width:0;transition:border-color .15s}
.xv-item:hover{border-color:#b9cdb8}
.xv-top{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
.xv-top h2{font-size:13px;font-weight:650;overflow-wrap:anywhere}
.xv-type{border:1px solid var(--border);border-radius:4px;padding:1px 7px;font-size:11px;color:#66735f;white-space:nowrap}
.xv-count{display:inline-grid;place-items:center;min-width:18px;height:17px;padding:0 5px;border-radius:9px;background:#e8ede4;color:#55704a;font-size:11px;font-weight:600}
.xv-unread{margin-left:auto;display:inline-grid;place-items:center;min-width:20px;height:20px;padding:0 6px;border-radius:10px;background:var(--danger);color:#fff;font-size:11px;font-weight:600}
.xv-members{margin-top:6px;font-size:11px;color:#5f6c61;overflow-wrap:anywhere}
.xv-last{margin-top:8px;font-size:11px;color:#6b766c;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.xv-time{margin-top:8px;font-size:11px;color:#6b766c}
.xv-loading{padding:48px 24px;text-align:center;color:var(--muted);font-size:12px}
.xv-staff{margin-bottom:18px;background:#fff;border:1px solid var(--border);border-radius:10px;padding:18px 20px}
.xv-staff h2{font-size:13px;margin-bottom:4px}
.xv-staff p{font-size:11px;color:#63705f;line-height:1.8}
.xv-staff-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr) auto;gap:10px;margin-top:12px;align-items:end}
.xv-staff-field{display:flex;flex-direction:column;gap:5px;min-width:0}
.xv-staff-field label{font-size:11px;font-weight:600}
.xv-staff-field input{font-size:12px}
.xv-staff-note{margin-top:8px;font-size:11px;color:#6b766c}
.xv-staff-error{margin-top:8px;font-size:11px;color:var(--danger)}
@media(max-width:720px){.xv-staff-row{grid-template-columns:minmax(0,1fr)}}
@media(max-width:720px){.xm-card{padding:14px}.xm-list{max-height:none}.xv-item{padding:14px}}
`;

/* 会话列表: 本人参与的求助, 工单与员工会话, 未读数来自服务端聚合 */
/* 员工会话发起: 仅审核员, 管理员与开发者可见, 只能联系普通用户, 服务端会再次校验 */
function StaffComposer({ onCreated }: { onCreated: (id: string) => void }) {
  const [userId, setUserId] = useState("");
  const [title, setTitle] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  async function submit() {
    if (pending) return;
    if (!userId.trim()) { setMessage("请填写要联系的学号"); return; }
    setPending(true);
    setMessage("");
    try {
      const created = await request<ConversationSummary>("/api/conversations", { method: "POST", body: JSON.stringify({ target_user_id: userId.trim(), title: title.trim() || undefined }) });
      if (!created || typeof created.conversation_id !== "string") throw new Error("会话创建返回格式不符合约定");
      setUserId(""); setTitle("");
      onCreated(created.conversation_id);
    } catch (failure) {
      setMessage(failure instanceof Error ? failure.message : "会话创建未完成，请稍后重试");
    } finally {
      setPending(false);
    }
  }

  return <div className="xv-staff">
    <h2>发起员工会话</h2>
    <p>账号处置或认证核验需要沟通时，可主动联系普通用户；对方不能主动向员工发起会话。</p>
    <div className="xv-staff-row">
      <div className="xv-staff-field"><label htmlFor="staff-target">学号</label><input id="staff-target" value={userId} maxLength={32} disabled={pending} placeholder="如 20230001" onChange={event => setUserId(event.target.value)} /></div>
      <div className="xv-staff-field"><label htmlFor="staff-title">会话标题<span className="muted">选填</span></label><input id="staff-title" value={title} maxLength={80} disabled={pending} placeholder="如 账号申诉材料核验" onChange={event => setTitle(event.target.value)} /></div>
      <button className="button primary compact" type="button" disabled={pending || !userId.trim()} onClick={() => void submit()}>{pending ? "正在创建…" : "创建会话"}</button>
    </div>
    {message && <p className="xv-staff-error" role="alert">{message}</p>}
    <p className="xv-staff-note">会话只在站内可见，员工会话同样保留未读与已读位置，不通过站外渠道沟通账号信息。</p>
  </div>;
}

export function ConversationInbox() {
  const [items, setItems] = useState<ConversationSummary[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [role, setRole] = useState<string>("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await request<{ items: ConversationSummary[]; unread: number }>("/api/conversations");
      setItems(Array.isArray(data.items) ? data.items : []);
      setUnread(Number(data.unread) || 0);
      setError("");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "无法载入会话，请稍后重试");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    let alive = true;
    request<{ role?: string }>("/api/auth/me").then(data => { if (alive && data && typeof data.role === "string") setRole(data.role); }).catch(() => { /* 身份读取失败时不展示员工入口 */ });
    return () => { alive = false; };
  }, []);

  const staff = role === "reviewer" || role === "admin" || role === "developer";

  return <div>
    <style>{styles}</style>
    <div className="page-heading">
      <div>

        <h1>会话</h1>
        <p className="muted">求助被接单或工单受理后，会在这里出现与参与人的会话；用户之间不能主动发起私信。</p>
      </div>
      <button className="button secondary compact" type="button" disabled={loading} onClick={() => void load()}>
        <Icon name="refresh" size={16} className={loading ? "spinning" : ""} />刷新
      </button>
    </div>
    {staff && <StaffComposer onCreated={id => { window.location.assign("/messages/" + encodeURIComponent(id)); }} />}
    {unread > 0 && <div className="xv-toolbar"><span className="xv-count">{unread > 99 ? "99+" : unread}</span><span className="muted" style={{ fontSize: 11 }}>个会话有未读消息，打开会话后自动更新已读位置。</span></div>}
    {error ? <div className="empty-state error" role="alert">
      <span className="empty-icon"><Icon name="info" size={30} /></span>
      <h2>暂时无法载入会话</h2>
      <p>{error}</p>
      <div className="action-row">
        <button className="button primary" type="button" onClick={() => void load()} disabled={loading}>重新加载</button>
        {error.includes("登录") && <Link className="button secondary" href="/login">前往登录</Link>}
      </div>
    </div> : loading && !items.length ? <div className="xv-loading" aria-busy="true">正在载入会话…</div> : items.length ? <ul className="xv-list">
      {items.map(item => <li key={item.conversation_id}>
        <Link className="xv-item" href={"/messages/" + encodeURIComponent(item.conversation_id)}>
          <div className="xv-top">
            <h2>{item.title}</h2>
            <span className="xv-type">{TYPE_LABELS[item.type]}</span>
            {item.unread > 0 && <span className="xv-unread" aria-label={item.unread + " 条未读"}>{item.unread > 99 ? "99+" : item.unread}</span>}
          </div>
          <p className="xv-members">参与人：{item.members.map(member => member.display_name).join("、")}</p>
          <p className="xv-last">{item.last_message ? (item.last_message.author_name ? item.last_message.author_name + "：" : "") + item.last_message.body : "暂无消息，打开会话开始沟通。"}</p>
          <p className="xv-time">{item.last_message ? formatDate(item.last_message.created_at) : "创建于 " + formatDate(item.created_at)}</p>
        </Link>
      </li>)}
    </ul> : <EmptyState
      icon="send"
      title="还没有会话"
      description="求助被接单后会建立求助会话，工单受理后会建立工单会话；员工也可能就账号处置与你联系。"
    />}
  </div>;
}

export default function MessageThread({ conversationId }: { conversationId: string }) {
  const [conversation, setConversation] = useState<ConversationSummary | null>(null);
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const listRef = useRef<HTMLOListElement | null>(null);
  const ticketRef = useRef(false);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), notice.kind === "error" ? 8000 : 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await request<{ conversation: ConversationSummary; messages: ConversationMessage[] }>(
        "/api/conversations/" + encodeURIComponent(conversationId),
      );
      setConversation(data.conversation);
      setMessages(Array.isArray(data.messages) ? data.messages : []);
      setError("");
      if (data.conversation.unread > 0) {
        try {
          await request("/api/conversations/" + encodeURIComponent(conversationId) + "/read", { method: "POST" });
          announceUnreadChange();
        } catch {
          /* 已读位置更新失败不阻断阅读 */
        }
        setConversation(previous => previous ? { ...previous, unread: 0 } : previous);
      }
    } catch (failure) {
      if (!silent) setError(failure instanceof Error ? failure.message : "无法载入会话，请稍后重试");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [conversationId]);

  useEffect(() => {
    ticketRef.current = conversation?.type === "ticket";
  }, [conversation]);

  useEffect(() => {
    void load();
    /* 工单会话不轮询, 消息由工单详情承载, 避免反复读取工单记录 */
    const timer = setInterval(() => { if (!ticketRef.current) void load(true); }, 30000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    const node = listRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages.length]);

  async function send() {
    const body = draft.trim();
    if (!body || pending) return;
    setPending(true);
    try {
      const message = await request<ConversationMessage>(
        "/api/conversations/" + encodeURIComponent(conversationId) + "/messages",
        { method: "POST", body: JSON.stringify({ body }) },
      );
      setMessages(previous => [...previous, message]);
      setDraft("");
      setNotice({ kind: "success", message: "消息已发送" });
    } catch (failure) {
      setNotice({ kind: "error", message: failure instanceof Error ? failure.message : "消息未发送成功，请重试" });
    } finally {
      setPending(false);
    }
  }

  if (loading && !conversation) {
    return <div className="xm-empty" aria-busy="true">正在载入会话…</div>;
  }

  if (error && !conversation) {
    return <div className="empty-state" role="alert">
      <span className="empty-icon"><Icon name="info" size={30} /></span>
      <h2>暂时无法载入会话</h2>
      <p>{error}</p>
      <div className="action-row">
        <button className="button primary" type="button" onClick={() => void load()} disabled={loading}>重新加载</button>
        {error.includes("登录") && <Link className="button secondary" href="/login">前往登录</Link>}
      </div>
    </div>;
  }

  if (!conversation) return null;
  const isTicket = conversation.type === "ticket";

  return <div>
    <style>{styles}</style>
    <Link className="back-link" href="/messages"><Icon name="back" size={17} />返回会话列表</Link>
    <div className="page-heading">
      <div>

        <h1>{conversation.title}</h1>
        <p className="muted">
          参与人：{conversation.members.map(member => member.display_name).join("、")}
          <span className="heading-dot"> · </span>
          更新于 {formatDate(conversation.updated_at)}
        </p>
      </div>
      <button className="button secondary compact" type="button" disabled={loading} onClick={() => void load()}>
        <Icon name="refresh" size={16} className={loading ? "spinning" : ""} />刷新
      </button>
    </div>
    {error && <p className="xm-error" role="alert">{error}</p>}
    {isTicket && conversation.ref_id && <div className="notice-strip">
      <Icon name="info" size={17} />
      <span>工单会话的消息由工单详情承载，请前往 <Link className="xm-link" href={"/tickets/" + encodeURIComponent(conversation.ref_id)}>工单 {conversation.ref_id}</Link> 查看与回复。</span>
    </div>}
    <section className="xm-card" aria-label="会话消息">
      {messages.length ? <ol className="xm-list" ref={listRef}>
        {messages.map(message => {
          const system = message.visibility === "system";
          return <li key={message.message_id} className={`xm-item ${system ? "system" : message.visibility === "internal" ? "internal" : ""}`}>
            <div className="xm-head">
              <span className="xm-author">{message.author_name ?? "系统"}</span>
              <span>{formatDate(message.created_at)}</span>
              {message.visibility === "internal" && <span className="xm-tag">内部备注</span>}
              {system && <span className="xm-tag">系统事件</span>}
            </div>
            <p className="xm-body">{message.body}</p>
          </li>;
        })}
      </ol> : <p className="xm-empty">{isTicket ? "工单内还没有可展示的公开消息。" : "还没有消息，发送第一条消息开始沟通。"}</p>}
    </section>
    {!isTicket && <div className="xm-composer">
      <label className="sr-only" htmlFor={"message-" + conversationId}>消息内容</label>
      <textarea id={"message-" + conversationId} value={draft} maxLength={1000} rows={3} placeholder="输入消息，最多1000字" onChange={event => setDraft(event.target.value)} onKeyDown={event => {
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          void send();
        }
      }} />
      <div className="xm-composer-foot">
        <span className="xm-hint"><span className="character-count">{draft.length}/1000</span> · Ctrl+Enter 发送</span>
        <button className="button primary" type="button" disabled={pending || !draft.trim()} onClick={() => void send()}>{pending ? "发送中…" : "发送消息"}</button>
      </div>
    </div>}
    {notice && <div className={`toast ${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>
      <Icon name={notice.kind === "error" ? "info" : "check"} />
      <span>{notice.message}</span>
      <button type="button" className="icon-button" aria-label="关闭提示" onClick={() => setNotice(null)}><Icon name="close" size={17} /></button>
    </div>}
  </div>;
}
