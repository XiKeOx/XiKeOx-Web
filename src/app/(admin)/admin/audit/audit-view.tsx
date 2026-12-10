"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { AdminApiError, AdminNotice, adminRequest, type AdminNoticeState } from "@/components/admin-shell";
import { Icon } from "@/components/icons";
import { ROLE_LABELS, isRole } from "@/lib/roles";
import { formatDate, type User } from "@/lib/tasks";
import type { AuditListResult } from "@/lib/server/users-service";

/* 审计日志视图: 按时间, 操作者与动作检索, 只读, 不提供删除入口。作者: XiKeOx */

const PAGE_SIZE = 20;

/* 动作展示文案: 未登记的动作直接显示原始标识, 保证其他模块的审计也能被检索与阅读 */
const ACTION_LABELS: Record<string, string> = {
  "account.create": "创建账号",
  "account.role_change": "调整角色",
  "account.status_change": "变更账号状态",
  "account.reset_password": "重置密码",
  "account.revoke_sessions": "强制下线",
  "account.email_change": "修改邮箱",
  "account.developer_login": "开发者登录",
  "task.review.create": "提交求助互评",
  "task.force-cancel": "强制取消求助",
  "task.delete": "软删除求助",
};

function describeError(error: unknown): string {
  if (error instanceof AdminApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "操作未完成, 请稍后重试";
}

function detailText(detail: unknown): string {
  if (detail === null || detail === undefined) return "—";
  try {
    return typeof detail === "string" ? detail : JSON.stringify(detail);
  } catch {
    return "—";
  }
}

export function AuditView({ actor }: { actor: User }) {
  const [draft, setDraft] = useState({ from: "", to: "", actor: "", action: "" });
  const [applied, setApplied] = useState({ from: "", to: "", actor: "", action: "" });
  const [rows, setRows] = useState<AuditListResult["items"]>([]);
  const [actions, setActions] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState<AdminNoticeState>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const requestId = useRef(0);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setLoadError("");
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
      if (applied.from) params.set("from", applied.from);
      if (applied.to) params.set("to", applied.to);
      if (applied.actor) params.set("actor", applied.actor);
      if (applied.action) params.set("action", applied.action);
      const data = await adminRequest<AuditListResult>("/api/admin/audit?" + params.toString());
      if (id !== requestId.current) return;
      setRows(data.items);
      setActions(data.actions);
      setTotal(data.total);
    } catch (error) {
      if (id !== requestId.current) return;
      setRows([]);
      setTotal(0);
      setLoadError(describeError(error));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [page, applied]);

  useEffect(() => { void load(); }, [load]);

  function apply(): void {
    if (draft.from && draft.to && draft.from > draft.to) {
      setNotice({ message: "开始日期不能晚于结束日期", kind: "error" });
      return;
    }
    setPage(1);
    setApplied({ ...draft, actor: draft.actor.trim() });
  }

  function reset(): void {
    const empty = { from: "", to: "", actor: "", action: "" };
    setDraft(empty);
    setApplied(empty);
    setPage(1);
  }

  return <div className="admin-stack">
    <div className="page-heading">
      <div><h1>审计日志</h1><p className="muted">只读检索管理动作留痕, 记录只追加, 不提供删除入口。共 {total} 条记录。</p></div>
      <span className={`admin-role-badge role-${actor.role}`}>{ROLE_LABELS[actor.role]}</span>
    </div>

    <section className="admin-panel">
      <div className="admin-panel-head"><div><h2>检索条件</h2><p>时间按北京时间自然日筛选, 操作者可填写学号或昵称。</p></div></div>
      <div className="admin-toolbar">
        <label className="admin-field">开始日期<input type="date" value={draft.from} onChange={event => setDraft(previous => ({ ...previous, from: event.target.value }))} /></label>
        <label className="admin-field">结束日期<input type="date" value={draft.to} onChange={event => setDraft(previous => ({ ...previous, to: event.target.value }))} /></label>
        <label className="admin-field wide">操作者<input value={draft.actor} maxLength={40} placeholder="学号或昵称" onChange={event => setDraft(previous => ({ ...previous, actor: event.target.value }))} onKeyDown={event => { if (event.key === "Enter") apply(); }} /></label>
        <label className="admin-field">动作<select value={draft.action} onChange={event => setDraft(previous => ({ ...previous, action: event.target.value }))}><option value="">全部动作</option>{(actions.length ? actions : Object.keys(ACTION_LABELS)).map(action => <option key={action} value={action}>{ACTION_LABELS[action] || action}</option>)}</select></label>
        <button type="button" className="button primary" onClick={apply}>查询</button>
        <button type="button" className="button secondary" onClick={reset}>重置</button>
      </div>
      {loadError ? <div className="admin-error"><Icon name="info" size={17} /><span>{loadError}</span><button type="button" className="text-button" onClick={() => void load()}>重试</button></div>
        : <div className="admin-table-wrap"><table className="admin-table">
        <thead><tr><th scope="col">时间</th><th scope="col">操作者</th><th scope="col">角色</th><th scope="col">动作</th><th scope="col">对象</th><th scope="col">详情</th></tr></thead>
        <tbody>
          {loading ? <tr><td colSpan={6} className="admin-empty">正在加载审计记录</td></tr>
            : rows.length === 0 ? <tr><td colSpan={6} className={"admin-empty" + (applied.from || applied.to || applied.actor || applied.action ? " empty" : "")}>没有符合条件的审计记录</td></tr>
            : rows.map(row => {
              const open = expanded === row.log_id;
              return <Fragment key={row.log_id}>
                <tr>
                  <td>{formatDate(row.created_at)}</td>
                  <td>{row.actor_name || "—"}<span className="admin-sub">{row.actor_id}</span></td>
                  <td>{isRole(row.actor_role) ? ROLE_LABELS[row.actor_role] : row.actor_role}</td>
                  <td>{ACTION_LABELS[row.action] || row.action}{!ACTION_LABELS[row.action] && <span className="admin-sub">{row.action}</span>}</td>
                  <td>{row.target_type}<span className="admin-sub">{row.target_id || "—"}</span></td>
                  <td><span className="admin-detail">{detailText(row.detail)}</span><button type="button" className="text-button" aria-expanded={open} onClick={() => setExpanded(open ? null : row.log_id)}>{open ? "收起" : "展开"}</button></td>
                </tr>
                {open && <tr><td className="admin-expanded-cell" colSpan={6}><pre className="admin-json">{detailText(row.detail)}</pre></td></tr>}
              </Fragment>;
            })}
        </tbody>
      </table></div>}
      <div className="admin-pagination">
        <span>共 {total} 条 · 第 {page} / {totalPages} 页</span>
        <div className="admin-pagination-actions">
          <button type="button" className="button compact secondary" disabled={page <= 1 || loading} onClick={() => setPage(previous => Math.max(1, previous - 1))}>上一页</button>
          <button type="button" className="button compact secondary" disabled={page >= totalPages || loading} onClick={() => setPage(previous => Math.min(totalPages, previous + 1))}>下一页</button>
        </div>
      </div>
    </section>
    <AdminNotice notice={notice} onClose={() => setNotice(null)} />
  </div>;
}
