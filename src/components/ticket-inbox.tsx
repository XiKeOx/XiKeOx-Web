"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { formatDate } from "@/lib/tasks";
import { AdminApiError, AdminNotice, adminRequest, type AdminNoticeState } from "./admin-shell";
import { Icon } from "./icons";
import { ConfirmButton, PageHeading } from "./ui";
import {
  TICKET_STATUS_OPTIONS,
  TICKET_TYPE_LABELS,
  targetLabel,
  toTicketItems,
  visibleTicketTypes,
  type TicketSummary,
  type TicketType,
} from "./ticket-shared";

/* 工单中心队列: 按类型, 状态与处理人筛选, 支持认领与进入详情。
   类型可见范围与认领条件都由服务端 ticket-routing.ts 判定, 这里只裁剪筛选项。作者: XiKeOx */

const PAGE_SIZE = 20;

const STATUS_TONES: Record<string, string> = {
  待受理: "warn",
  处理中: "ok",
  待补充: "warn",
  已解决: "ok",
  已关闭: "muted",
  已驳回: "muted",
  已撤销: "muted",
};

type Filters = { type: string; status: string; assignee: string; keyword: string };

const EMPTY_FILTERS: Filters = { type: "", status: "", assignee: "", keyword: "" };

export function TicketInboxView() {
  const [role, setRole] = useState("");
  const [roleError, setRoleError] = useState("");
  const [items, setItems] = useState<TicketSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [keywordDraft, setKeywordDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState("");
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState<AdminNoticeState>(null);
  const notify = useCallback((message: string, kind: "success" | "error" = "success") => setNotice({ message, kind }), []);
  const reload = useCallback(() => setRevision(value => value + 1), []);

  useEffect(() => {
    let alive = true;
    adminRequest<unknown>("/api/auth/me").then(data => {
      if (!alive) return;
      const value = data && typeof data === "object" ? (data as { role?: unknown }).role : null;
      if (typeof value === "string") setRole(value);
      else setRoleError("身份接口返回格式不符合约定");
    }).catch(failure => { if (alive) setRoleError(failure instanceof Error ? failure.message : "无法读取当前身份"); });
    return () => { alive = false; };
    /* 重试时同时重新读取身份与队列, 避免身份请求失败后无法恢复 */
  }, [revision]);

  useEffect(() => {
    if (!role) return;
    let alive = true;
    setLoading(true);
    setError("");
    const params = new URLSearchParams();
    if (filters.type) params.set("type", filters.type);
    if (filters.status) params.set("status", filters.status);
    if (filters.assignee) params.set("assignee", filters.assignee);
    if (filters.keyword) params.set("keyword", filters.keyword);
    params.set("limit", String(PAGE_SIZE));
    params.set("offset", String(offset));
    adminRequest<unknown>("/api/admin/tickets?" + params.toString()).then(data => {
      if (!alive) return;
      const list = toTicketItems(data);
      if (!list) throw new AdminApiError("工单队列返回格式不符合约定");
      const count = data && typeof data === "object" ? (data as { total?: unknown }).total : null;
      setItems(list);
      setTotal(typeof count === "number" ? count : list.length);
    }).catch(failure => {
      if (!alive) return;
      setItems([]);
      setTotal(0);
      setError(failure instanceof Error ? failure.message : "无法载入工单队列");
    }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [role, filters, offset, revision]);

  function updateFilter(patch: Partial<Filters>) {
    setOffset(0);
    setFilters(previous => ({ ...previous, ...patch }));
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    updateFilter({ keyword: keywordDraft.trim() });
  }

  async function claim(ticketId: string) {
    if (pending) return;
    setPending(ticketId);
    try {
      await adminRequest<unknown>("/api/tickets/" + encodeURIComponent(ticketId) + "/claim", { method: "POST", body: "{}" });
      notify("已认领工单，可在详情中继续处理");
      setRevision(value => value + 1);
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "认领未完成，请重试", "error");
    } finally {
      setPending("");
    }
  }

  const visibleTypes: TicketType[] = visibleTicketTypes(role);
  const page = Math.floor(offset / PAGE_SIZE) + 1;

  return <>
    <PageHeading title="工单中心" description="受理举报, 任务争议, 账号申诉与系统反馈。类型可见范围按角色裁剪，未认领工单优先展示。" action={<button className="button secondary" type="button" disabled={loading} onClick={reload}><Icon name="refresh" size={17} />刷新队列</button>} />
    {(roleError || error) && <div className="admin-error" role="alert"><Icon name="info" size={16} /><span>{roleError || error}</span><button type="button" className="button secondary compact" onClick={reload}>重试</button></div>}
    <div className="admin-panel">
      <div className="admin-toolbar">
        <label className="admin-field">类型
          <select value={filters.type} disabled={!role} onChange={event => updateFilter({ type: event.target.value })}>
            <option value="">全部可见类型</option>
            {visibleTypes.map(type => <option key={type} value={type}>{TICKET_TYPE_LABELS[type]}</option>)}
          </select>
        </label>
        <label className="admin-field">状态
          <select value={filters.status} onChange={event => updateFilter({ status: event.target.value })}>
            <option value="">全部状态</option>
            {TICKET_STATUS_OPTIONS.map(status => <option key={status} value={status}>{status}</option>)}
          </select>
        </label>
        <label className="admin-field">处理人
          <select value={filters.assignee} onChange={event => updateFilter({ assignee: event.target.value })}>
            <option value="">全部</option>
            <option value="unassigned">未认领</option>
            <option value="me">我认领的</option>
          </select>
        </label>
        <form className="admin-field wide" onSubmit={search} style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
          <input id="ticket-keyword" aria-label="按标题或编号搜索" value={keywordDraft} maxLength={40} onChange={event => setKeywordDraft(event.target.value)} placeholder="按标题或编号搜索" style={{ flex: 1 }} />
          <button className="button secondary compact" type="submit">搜索</button>
        </form>
        <button className="button secondary" type="button" onClick={() => { setKeywordDraft(""); setOffset(0); setFilters(EMPTY_FILTERS); }}>重置筛选</button>
      </div>
      {loading
        ? <div className="admin-empty" aria-busy="true">正在载入工单队列…</div>
        : items.length === 0
          ? <div className={"admin-empty" + (filters.type || filters.status || filters.assignee || filters.keyword ? " empty" : "")}>该筛选下没有工单。</div>
          : <div className="admin-table-wrap">
              <table className="admin-table">
                <thead><tr><th scope="col">编号</th><th scope="col">类型</th><th scope="col">标题</th><th scope="col">状态</th><th scope="col">优先级</th><th scope="col">提交人</th><th scope="col">处理人</th><th scope="col">更新时间</th><th scope="col">操作</th></tr></thead>
                <tbody>{items.map(item => <tr key={item.ticket_id}>
                  <td><span className="admin-id">{item.ticket_id}</span></td>
                  <td>{TICKET_TYPE_LABELS[item.type]}</td>
                  <td>
                    <span style={{ display: "block", maxWidth: 250, margin: "0 auto", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={item.title}>{item.title}</span>
                    <span className="admin-sub">{targetLabel(item)}</span>
                  </td>
                  <td><span className={"admin-badge " + (STATUS_TONES[item.status] || "muted")}>{item.status}</span></td>
                  <td>{item.priority}</td>
                  <td>{item.requester_name}</td>
                  <td>{item.assignee_name || "未认领"}</td>
                  <td>{formatDate(item.updated_at)}</td>
                  <td><div className="admin-actions">
                    <Link className="button secondary compact" href={"/admin/tickets/" + encodeURIComponent(item.ticket_id)}>详情</Link>
                    {item.status === "待受理" && !item.assignee_name && <ConfirmButton className="button primary compact" disabled={!!pending} onConfirm={() => void claim(item.ticket_id)} confirmText="确认认领">认领</ConfirmButton>}
                  </div></td>
                </tr>)}</tbody>
              </table>
            </div>}
      <div className="admin-pagination">
        <span>共 {total} 条，当前第 {page} 页</span>
        <div className="admin-pagination-actions">
          <button className="button secondary compact" type="button" disabled={loading || offset === 0} onClick={() => setOffset(Math.max(offset - PAGE_SIZE, 0))}>上一页</button>
          <button className="button secondary compact" type="button" disabled={loading || offset + PAGE_SIZE >= total} onClick={() => setOffset(offset + PAGE_SIZE)}>下一页</button>
        </div>
      </div>
    </div>
    <p className="admin-hint" style={{ marginTop: 14 }}>管理员与开发者可在详情中转派或接管工单；审核员只能处理内容与认证类工单。</p>
    <AdminNotice notice={notice} onClose={() => setNotice(null)} />
  </>;
}
