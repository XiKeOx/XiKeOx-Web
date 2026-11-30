"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { formatDate } from "@/lib/tasks";
import { Icon } from "./icons";
/* 工单接口返回结构以服务端工单模块为准, 仅作类型引入, 编译后不进入客户端产物 */
import type {
  TicketDetail,
  TicketEvent,
  TicketListResult,
  TicketMessage,
  TicketStatus,
  TicketSummary,
  TicketType,
} from "@/lib/server/ticket-service";

export type { TicketDetail, TicketEvent, TicketListResult, TicketMessage, TicketStatus, TicketSummary, TicketType };

/* 工单页面共用件: 标签, 消息与事件展示, 接口调用与飘窗提示。
   权限判定以服务端 ticket-routing.ts 为准, 这里的标签与可见类型只用于展示与筛选。作者: XiKeOx */

export const TICKET_TYPE_OPTIONS: { value: TicketType; label: string }[] = [
  { value: "report", label: "举报" },
  { value: "appeal", label: "账号申诉" },
  { value: "dispute", label: "任务争议" },
  { value: "verify", label: "认证申请" },
  { value: "feedback", label: "系统反馈" },
];

export const TICKET_TYPE_LABELS: Record<TicketType, string> = {
  report: "举报",
  appeal: "账号申诉",
  dispute: "任务争议",
  verify: "认证申请",
  feedback: "系统反馈",
};

export const TICKET_STATUS_OPTIONS: TicketStatus[] = ["待受理", "处理中", "待补充", "已解决", "已关闭", "已驳回", "已撤销"];

const STATUS_TONES: Record<TicketStatus, string> = {
  待受理: "waiting",
  处理中: "active",
  待补充: "review",
  已解决: "done",
  已关闭: "done",
  已驳回: "cancelled",
  已撤销: "cancelled",
};

export const EVENT_LABELS: Record<string, string> = {
  create: "提交工单",
  claim: "认领工单",
  supplement: "要求补充材料",
  transfer: "转派处理人",
  resolve: "处理完成",
  reject: "驳回工单",
  close: "关闭工单",
  reopen: "重新打开",
  cancel: "撤销工单",
  reply: "补充说明",
};

/* 角色可见类型: 与 ticket-routing.ts 的 TYPE_HANDLER_ROLES 对应, 服务端仍会按同一规则裁剪响应 */
const ROLE_VISIBLE_TYPES: Record<string, TicketType[]> = {
  user: [],
  reviewer: ["report", "verify"],
  admin: ["report", "appeal", "dispute"],
  developer: ["report", "appeal", "dispute", "verify", "feedback"],
};

export function visibleTicketTypes(role: string | null | undefined): TicketType[] {
  return role ? ROLE_VISIBLE_TYPES[role] || [] : [];
}

export class TicketApiError extends Error {
  constructor(message: string, public readonly status = 0) {
    super(message);
    this.name = "TicketApiError";
  }
}

/* 用户端工单接口调用: 解包 { data }, 按状态码给出可读文案 */
export async function ticketRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = typeof init.body === "string" ? { "Content-Type": "application/json", ...init.headers } : init.headers;
  let response: Response;
  try {
    response = await fetch(path, { ...init, credentials: "same-origin", cache: "no-store", headers });
  } catch {
    throw new TicketApiError("无法连接服务，请检查网络后重试");
  }
  const payload = await response.json().catch(() => null) as unknown;
  if (!response.ok) {
    const raw = payload && typeof payload === "object" ? (payload as { message?: unknown }).message : null;
    const fallback = response.status === 401 ? "登录状态已失效，请重新登录"
      : response.status === 403 ? "你没有执行此操作的权限"
      : response.status === 404 ? "工单不存在或无权查看"
      : response.status === 409 ? "工单状态已变化，请刷新后重试"
      : "请求未完成，请稍后重试";
    throw new TicketApiError(typeof raw === "string" && raw ? raw : fallback, response.status);
  }
  if (!payload || typeof payload !== "object" || !("data" in payload)) throw new TicketApiError("接口返回格式不符合约定");
  return (payload as { data: T }).data;
}

export type TicketNoticeState = { message: string; kind: "success" | "error" } | null;

/* 用户端飘窗: 与全站 .toast 样式一致, 不使用浏览器原生弹窗 */
export function useTicketNotice() {
  const [notice, setNotice] = useState<TicketNoticeState>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notify = useCallback((message: string, kind: "success" | "error" = "success") => {
    if (timer.current) clearTimeout(timer.current);
    setNotice({ message, kind });
    timer.current = setTimeout(() => setNotice(null), kind === "error" ? 9000 : 4500);
  }, []);
  const dismiss = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setNotice(null);
  }, []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return { notice, notify, dismiss };
}

export function TicketNotice({ notice, onClose }: { notice: TicketNoticeState; onClose: () => void }) {
  if (!notice) return null;
  return <div className={`toast ${notice.kind === "error" ? "error" : ""}`} role={notice.kind === "error" ? "alert" : "status"}>
    <Icon name={notice.kind === "error" ? "info" : "check"} />
    <span>{notice.message}</span>
    <button type="button" className="icon-button" aria-label="关闭提示" onClick={onClose}><Icon name="close" size={17} /></button>
  </div>;
}

export function TicketStatusBadge({ status }: { status: TicketStatus }) {
  return <span className={`status-badge ${STATUS_TONES[status] || ""}`}><i />{status}</span>;
}

export function TicketTypeBadge({ type }: { type: TicketType }) {
  return <span className="category-tag">{TICKET_TYPE_LABELS[type] || type}</span>;
}

/* 关联对象展示: 任务或账号, 有展示名时优先使用 */
export function targetLabel(summary: TicketSummary | TicketDetail): string {
  if (!summary.target_type || !summary.target_id) return "未关联对象";
  const kind = summary.target_type === "task" ? "关联任务" : summary.target_type === "user" ? "关联账号" : "关联页面";
  return kind + " " + (summary.target_title || summary.target_id);
}

const listStyle: CSSProperties = { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 11 };

const systemStyle: CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 7, padding: "9px 13px", borderRadius: 8, background: "#f4f6f1", border: "1px dashed #dde4d7", color: "#7b8a74", fontSize: 11 };

/* 消息与事件: 公开消息按对话展示, 内部备注单独着色, 系统事件与流转记录只读 */
export function TicketThread({ messages, events }: { messages: TicketMessage[]; events: TicketEvent[] }) {
  return <>
    <h2 style={{ fontSize: 14, marginBottom: 14 }}>沟通记录</h2>
    {messages.length === 0
      ? <p className="muted" style={{ fontSize: 12 }}>还没有消息，处理人认领后可在此沟通。</p>
      : <ol style={listStyle}>{messages.map(message => <MessageItem key={message.message_id} message={message} />)}</ol>}
    <details style={{ marginTop: 18 }}>
      <summary style={{ cursor: "pointer", fontSize: 12, color: "var(--muted)" }}>流转记录（{events.length}）</summary>
      {events.length === 0
        ? <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>暂无流转记录。</p>
        : <ol style={{ ...listStyle, marginTop: 12 }}>{events.map(event => <li key={event.event_id} style={{ display: "flex", gap: 8, fontSize: 11, color: "var(--muted)", alignItems: "flex-start" }}>
            <Icon name="chevron" size={14} />
            <span>{EVENT_LABELS[event.action] || event.action}{event.actor_name ? " · " + event.actor_name : ""}{event.from_status && event.to_status ? " · " + event.from_status + " → " + event.to_status : ""} · {formatDate(event.created_at)}</span>
          </li>)}</ol>}
    </details>
  </>;
}

function MessageItem({ message }: { message: TicketMessage }) {
  if (message.visibility === "system") {
    return <li style={systemStyle}><Icon name="info" size={14} /><span>{message.body}</span><time dateTime={message.created_at} style={{ marginLeft: "auto" }}>{formatDate(message.created_at)}</time></li>;
  }
  const internal = message.visibility === "internal";
  return <li style={{ display: "flex", flexDirection: "column", gap: 6, padding: "12px 15px", border: internal ? "1px dashed #d9b98a" : "1px solid var(--border)", borderRadius: 10, background: internal ? "#fffaf0" : "#fff" }}>
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, fontSize: 10, color: "var(--muted)" }}>
      <span>{message.author_name || "系统"}{internal ? " · 内部备注" : ""}</span>
      <time dateTime={message.created_at}>{formatDate(message.created_at)}</time>
    </div>
    <p style={{ margin: 0, fontSize: 12, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{message.body}</p>
  </li>;
}

/* 列表结果校验: 只确认展示必需字段, 其余字段由服务端保证 */
export function toTicketItems(data: unknown): TicketSummary[] | null {
  if (!data || typeof data !== "object") return null;
  const items = (data as { items?: unknown }).items;
  if (!Array.isArray(items)) return null;
  const valid = items.every(item => item && typeof item === "object"
    && typeof (item as TicketSummary).ticket_id === "string"
    && typeof (item as TicketSummary).title === "string"
    && typeof (item as TicketSummary).status === "string");
  return valid ? items as TicketSummary[] : null;
}
