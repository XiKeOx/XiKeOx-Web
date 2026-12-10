"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { AdminApiError, AdminNotice, adminRequest, type AdminNoticeState } from "@/components/admin-shell";
import { Icon } from "@/components/icons";
import { ConfirmButton, StatusBadge } from "@/components/ui";
import { ROLE_LABELS } from "@/lib/roles";
import { TASK_STATUSES, formatDate, isTask, money, type Task, type TaskStatus, type User } from "@/lib/tasks";

/* 求助管理视图: 全量求助只读列表, 管理员可强制取消或软删除, 均须填写原因并留审计。
   求助状态与审计由求助模块服务实现, 本页面只调用其管理接口。作者: XiKeOx */

const PAGE_SIZE = 10;
const CANCELLABLE: TaskStatus[] = ["待审核", "待接单", "已接单", "进行中", "待确认", "已驳回"];

type TaskListResult = { items: Task[]; total: number; page: number; pageSize: number };
type PendingAction = { order_id: string; kind: "cancel" | "delete"; title: string };

function describeError(error: unknown): string {
  if (error instanceof AdminApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "操作未完成, 请稍后重试";
}

function parseTaskPage(payload: unknown): TaskListResult {
  if (!payload || typeof payload !== "object") throw new AdminApiError("求助列表返回格式不符合约定");
  const record = payload as { items?: unknown; total?: unknown; page?: unknown; pageSize?: unknown };
  if (!Array.isArray(record.items)) throw new AdminApiError("求助列表返回格式不符合约定");
  return {
    items: record.items.filter(isTask),
    total: typeof record.total === "number" ? record.total : record.items.length,
    page: typeof record.page === "number" ? record.page : 1,
    pageSize: typeof record.pageSize === "number" ? record.pageSize : PAGE_SIZE,
  };
}

export function AdminTasksView({ actor }: { actor: User }) {
  const [rows, setRows] = useState<Task[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState("");
  const [appliedKeyword, setAppliedKeyword] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState<AdminNoticeState>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState("");
  const requestId = useRef(0);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setLoadError("");
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
      if (statusFilter) params.set("status", statusFilter);
      if (appliedKeyword) params.set("keyword", appliedKeyword);
      const data = parseTaskPage(await adminRequest<unknown>("/api/admin/tasks?" + params.toString()));
      if (id !== requestId.current) return;
      setRows(data.items);
      setTotal(data.total);
    } catch (error) {
      if (id !== requestId.current) return;
      setRows([]);
      setTotal(0);
      setLoadError(describeError(error));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [page, statusFilter, appliedKeyword]);

  useEffect(() => { void load(); }, [load]);

  function openAction(task: Task, kind: PendingAction["kind"]): void {
    setPending({ order_id: task.order_id, kind, title: task.title });
    setReason("");
  }

  async function submitAction(): Promise<void> {
    if (!pending) return;
    const trimmed = reason.trim();
    if (pending.kind === "cancel" && !trimmed) {
      setNotice({ message: "强制取消必须填写原因", kind: "error" });
      return;
    }
    if (trimmed.length > 200) {
      setNotice({ message: "原因不能超过200字", kind: "error" });
      return;
    }
    setBusy(pending.order_id);
    try {
      const path = "/api/admin/tasks/" + encodeURIComponent(pending.order_id) + (pending.kind === "cancel" ? "/force-cancel" : "");
      const body = JSON.stringify(trimmed ? { reason: trimmed } : {});
      await adminRequest<Task>(path, { method: pending.kind === "cancel" ? "POST" : "DELETE", body });
      setNotice({ message: (pending.kind === "cancel" ? "已强制取消求助 " : "已软删除求助 ") + pending.order_id + ", 操作已写入审计", kind: "success" });
      setPending(null);
      setReason("");
      await load();
    } catch (error) {
      setNotice({ message: describeError(error), kind: "error" });
    } finally {
      setBusy("");
    }
  }

  return <div className="admin-stack">
    <div className="page-heading">
      <div><h1>求助管理</h1><p className="muted">查看全量求助, 强制取消或软删除违规求助; 每次处置必须填写原因并写入审计。</p></div>
      <span className={`admin-role-badge role-${actor.role}`}>{ROLE_LABELS[actor.role]}</span>
    </div>

    <section className="admin-panel">
      <div className="admin-panel-head"><div><h2>全量求助</h2><p>共 {total} 条求助; 状态筛选与关键字匹配标题, 求助编号与参与人。</p></div></div>
      <div className="admin-toolbar">
        <label className="admin-field wide">关键字<input value={keyword} maxLength={60} placeholder="标题, 求助编号或参与人" onChange={event => setKeyword(event.target.value)} onKeyDown={event => { if (event.key === "Enter") { setPage(1); setAppliedKeyword(keyword.trim()); } }} /></label>
        <label className="admin-field">状态<select value={statusFilter} onChange={event => { setPage(1); setStatusFilter(event.target.value); }}><option value="">全部状态</option>{TASK_STATUSES.map(status => <option key={status} value={status}>{status}</option>)}</select></label>
        <button type="button" className="button primary" onClick={() => { setPage(1); setAppliedKeyword(keyword.trim()); }}>查询</button>
        <button type="button" className="button secondary" onClick={() => { setKeyword(""); setAppliedKeyword(""); setStatusFilter(""); setPage(1); }}>重置</button>
      </div>
      {loadError ? <div className="admin-error"><Icon name="info" size={17} /><span>{loadError}</span><button type="button" className="text-button" onClick={() => void load()}>重试</button></div>
        : <div className="admin-table-wrap"><table className="admin-table">
        <thead><tr><th scope="col">求助编号</th><th scope="col">标题</th><th scope="col">类型</th><th scope="col">发布者</th><th scope="col">接单者</th><th scope="col">状态</th><th scope="col">跑腿费</th><th scope="col">期望送达</th><th scope="col">创建时间</th><th scope="col">操作</th></tr></thead>
        <tbody>
          {loading ? <tr><td colSpan={10} className="admin-empty">正在加载求助列表</td></tr>
            : rows.length === 0 ? <tr><td colSpan={10} className={"admin-empty" + (appliedKeyword || statusFilter ? " empty" : "")}>没有符合条件的求助</td></tr>
            : rows.map(task => {
              const cancellable = CANCELLABLE.includes(task.status);
              return <Fragment key={task.order_id}>
                <tr>
                  <td><span className="admin-id">{task.order_id}</span></td>
                  <td>{task.title}</td>
                  <td>{task.order_type}</td>
                  <td>{task.publisher_name}<span className="admin-sub">{task.publisher_id}</span></td>
                  <td>{task.taker_name || "—"}{task.taker_id && <span className="admin-sub">{task.taker_id}</span>}</td>
                  <td><StatusBadge status={task.status} /></td>
                  <td>{money(task.fee)}</td>
                  <td>{formatDate(task.expect_time)}</td>
                  <td>{formatDate(task.created_at)}</td>
                  <td><div className="admin-actions">
                    {cancellable ? <><button type="button" className="button compact secondary" disabled={!!busy} onClick={() => openAction(task, "cancel")}>强制取消</button><button type="button" className="button compact secondary" disabled={!!busy} onClick={() => openAction(task, "delete")}>软删除</button></> : <span className="admin-sub">已结束</span>}
                  </div></td>
                </tr>
                {pending && pending.order_id === task.order_id && <tr><td colSpan={10}>
                  <div className="admin-reason">
                    <label className="admin-field">{pending.kind === "cancel" ? "强制取消原因" : "软删除原因 (可选)"}<textarea value={reason} maxLength={200} placeholder={pending.kind === "cancel" ? "请说明取消依据, 1到200字" : "如填写, 将作为取消原因保留"} onChange={event => setReason(event.target.value)} /></label>
                    <div className="admin-reason-actions">
                      <ConfirmButton className="button compact primary" confirmText={pending.kind === "cancel" ? "确认强制取消" : "确认软删除"} disabled={!!busy || (pending.kind === "cancel" && !reason.trim())} onConfirm={() => void submitAction()}>{pending.kind === "cancel" ? "提交取消原因" : "提交软删除"}</ConfirmButton>
                      <button type="button" className="button compact secondary" disabled={!!busy} onClick={() => { setPending(null); setReason(""); }}>放弃</button>
                    </div>
                    {task.cancel_reason && <p className="admin-hint">现有取消原因: {task.cancel_reason}</p>}
                  </div>
                </td></tr>}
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
