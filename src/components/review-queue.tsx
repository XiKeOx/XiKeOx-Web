"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { AdminApiError, AdminNotice, adminRequest, type AdminNoticeState } from "./admin-shell";
import { Icon } from "./icons";
import { ConfirmButton, PageHeading } from "./ui";
import { formatDate, money } from "@/lib/tasks";
/* 审核视图类型以服务端定义为准, 仅作类型引入, 编译后不进入客户端产物 */
import type { ReviewFilter, ReviewTask } from "@/lib/server/review-service";

/* 审核工作台: 待审核队列, 审核判定与违规求助下架。
   队列, 判定与下架都由服务端接口完成, 页面只负责展示与提交, 页面隐藏不作为权限边界。作者: XiKeOx */

const FILTER_TABS: ReviewFilter[] = ["待审核", "已驳回", "全部"];

/* 与服务端 TAKEDOWN_STATUSES 一致: 待审核的处置走驳回, 已上架的求助直接下架 */
const TAKEDOWNABLE = ["待接单", "已接单", "进行中"];

const STATUS_TONES: Record<string, string> = {
  待审核: "warn",
  待接单: "ok",
  已接单: "ok",
  进行中: "ok",
  待确认: "warn",
  已驳回: "muted",
  已完成: "ok",
  已取消: "muted",
};

/* 队列响应最小校验: 只确认展示必需字段, 其余字段由服务端保证 */
function isReviewTask(value: unknown): value is ReviewTask {
  if (!value || typeof value !== "object") return false;
  const task = value as Record<string, unknown>;
  return typeof task.order_id === "string" && typeof task.title === "string" && typeof task.status === "string" && typeof task.fee === "number" && typeof task.updated_at === "string";
}

function ReviewCard({ task, note, reason, busy, onNote, onReason, onDecide, onTakeDown }: {
  task: ReviewTask;
  note: string;
  reason: string;
  busy: boolean;
  onNote: (id: string, value: string) => void;
  onReason: (id: string, value: string) => void;
  onDecide: (task: ReviewTask, decision: "approve" | "reject") => void;
  onTakeDown: (task: ReviewTask, reason: string) => void;
}) {
  const pendingReview = task.status === "待审核";
  const rejected = task.status === "已驳回";
  const takedownable = TAKEDOWNABLE.includes(task.status);
  return <article className="admin-panel">
    <div className="admin-panel-head">
      <div>
        <h2>{task.title}</h2>
        <p><span className="admin-id">{task.order_id}</span> · {task.order_type} · 发布者 {task.publisher_name}{task.publisher_verified ? "（已认证）" : "（未认证）"}{task.publisher_review_count > 0 && task.publisher_rating !== null ? " · 信用 " + task.publisher_rating.toFixed(1) + "（" + task.publisher_review_count + " 条）" : " · 暂无评价"}</p>
      </div>
      <div className="admin-actions">
        <span className={"admin-badge " + (STATUS_TONES[task.status] || "muted")}>{task.status}</span>
        <span className="admin-badge muted">跑腿费 {money(task.fee)} 元</span>
      </div>
    </div>
    <div className="detail-route">
      <div><span className="route-endpoint from">取</span><div><small>{task.order_type === "代买" ? "购买地点" : "取件地点"}</small><strong>{task.pickup_location}</strong></div></div>
      <span className="detail-route-line" />
      <div><span className="route-endpoint to">送</span><div><small>送达地点</small><strong>{task.delivery_location}</strong></div></div>
    </div>
    <dl className="detail-meta">
      <div><dt>期望送达</dt><dd><time dateTime={task.expect_time}>{formatDate(task.expect_time)}</time></dd></div>
      <div><dt>提交时间</dt><dd>{formatDate(task.created_at)}</dd></div>
      <div><dt>最近更新</dt><dd>{formatDate(task.updated_at)}</dd></div>
      <div><dt>发布者编号</dt><dd>{task.publisher_id}</dd></div>
      <div><dt>接单者</dt><dd>{task.taker_name || "尚未接单"}</dd></div>
      {task.reviewed_at && <div><dt>审核时间</dt><dd>{formatDate(task.reviewed_at)}</dd></div>}
      {task.reviewed_by_name && <div><dt>审核人</dt><dd>{task.reviewed_by_name}</dd></div>}
    </dl>
    <div className="detail-note"><h3>物品说明</h3><p>{task.item_note || "发布者未填写额外说明。"}</p></div>
    {pendingReview && <div className="admin-reason" style={{ margin: "16px 0 0", maxWidth: "none", borderTop: "1px solid #edf0e8", paddingTop: 16 }}>
      <label htmlFor={"review-note-" + task.order_id} className="admin-label">审核意见：通过与驳回都必填，最多200字，发布者可见</label>
      <textarea id={"review-note-" + task.order_id} rows={3} maxLength={200} value={note} disabled={busy} placeholder="写明判定依据，驳回后发布者可见" onChange={event => onNote(task.order_id, event.target.value)} />
      <div className="admin-reason-actions">
        <ConfirmButton className="button primary compact" disabled={busy || !note.trim()} onConfirm={() => onDecide(task, "approve")} confirmText="确认通过并上架">通过并上架</ConfirmButton>
        <ConfirmButton className="button danger compact" disabled={busy || !note.trim()} onConfirm={() => onDecide(task, "reject")} confirmText="确认驳回">驳回求助</ConfirmButton>
      </div>
    </div>}
    {takedownable && <div className="admin-reason" style={{ margin: "16px 0 0", maxWidth: "none", borderTop: "1px solid #edf0e8", paddingTop: 16 }}>
      <p className="admin-hint">该求助已上架，如内容违规可直接下架。下架后求助进入已取消，发布者不能重新提交同一求助。</p>
      <label htmlFor={"takedown-reason-" + task.order_id} className="admin-label">下架原因：必填，最多200字，发布者可见</label>
      <textarea id={"takedown-reason-" + task.order_id} rows={3} maxLength={200} value={reason} disabled={busy} placeholder="写明违规依据，例如 虚假信息或诱导线下交易" onChange={event => onReason(task.order_id, event.target.value)} />
      <div className="admin-reason-actions">
        <ConfirmButton className="button danger compact" disabled={busy || !reason.trim()} onConfirm={() => onTakeDown(task, reason)} confirmText="确认下架求助">下架求助</ConfirmButton>
      </div>
    </div>}
    {rejected && <div className="admin-hint" style={{ marginTop: 16, borderTop: "1px solid #edf0e8", paddingTop: 16 }}>
      审核意见：{task.review_note || "未填写"}<br />已驳回的求助不进入求助大厅, 发布者修改后可重新提交。
    </div>}
    {!pendingReview && !takedownable && !rejected && <div className="admin-hint" style={{ marginTop: 16, borderTop: "1px solid #edf0e8", paddingTop: 16 }}>
      求助当前状态为{task.status}，审核端不能下架。如需处置请由参与方完成求助，或转求助治理处理。
    </div>}
  </article>;
}

export function ReviewQueueView() {
  const [filter, setFilter] = useState<ReviewFilter>("待审核");
  const [tasks, setTasks] = useState<ReviewTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pending, setPending] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState<AdminNoticeState>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const notify = useCallback((message: string, kind: "success" | "error" = "success") => setNotice({ message, kind }), []);
  const reload = useCallback(() => setRevision(value => value + 1), []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    adminRequest<unknown>("/api/review/tasks?status=" + encodeURIComponent(filter)).then(data => {
      if (!alive) return;
      if (!Array.isArray(data) || !data.every(isReviewTask)) throw new AdminApiError("审核队列返回格式不符合约定");
      setTasks(data);
    }).catch(failure => {
      if (!alive) return;
      setTasks([]);
      setError(failure instanceof Error ? failure.message : "无法载入审核队列");
    }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [filter, revision]);

  function updateNote(id: string, value: string) {
    setNotes(previous => ({ ...previous, [id]: value }));
  }

  function updateReason(id: string, value: string) {
    setReasons(previous => ({ ...previous, [id]: value }));
  }

  async function decide(task: ReviewTask, decision: "approve" | "reject") {
    if (pending) return;
    const note = (notes[task.order_id] || "").trim();
    if (!note) { notify("请填写审核意见，通过与驳回都需要写明依据", "error"); return; }
    if (note.length > 200) { notify("审核意见不能超过200字", "error"); return; }
    setPending(task.order_id);
    try {
      await adminRequest<ReviewTask>("/api/review/tasks/" + encodeURIComponent(task.order_id) + "/decision", { method: "POST", body: JSON.stringify({ decision, note, expected_updated_at: task.updated_at }) });
      notify(decision === "approve" ? "已通过审核，求助进入待接单" : "已驳回求助，发布者可修改后重新提交");
      updateNote(task.order_id, "");
      setRevision(value => value + 1);
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "审核判定未完成，请重试", "error");
      /* 内容已变化的判定被拒绝后直接刷新队列, 避免连续提交旧版本 */
      if (failure instanceof AdminApiError && failure.status === 409) reload();
    } finally {
      setPending("");
    }
  }

  async function takeDown(task: ReviewTask, rawReason: string) {
    if (pending) return;
    const reason = rawReason.trim();
    if (!reason) { notify("请填写下架原因", "error"); return; }
    if (reason.length > 200) { notify("下架原因不能超过200字", "error"); return; }
    setPending(task.order_id);
    try {
      await adminRequest<ReviewTask>("/api/review/tasks/" + encodeURIComponent(task.order_id) + "/takedown", { method: "POST", body: JSON.stringify({ reason }) });
      notify("求助已下架，状态变为已取消");
      updateReason(task.order_id, "");
      setRevision(value => value + 1);
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "下架未完成，请重试", "error");
    } finally {
      setPending("");
    }
  }

  return <>
    <PageHeading title="求助审核" description="先看索引, 再按条展开正文与审核操作。" action={<button className="button secondary" type="button" disabled={loading} onClick={reload}><Icon name="refresh" size={17} />刷新队列</button>} />
    <div className="my-task-tabs" aria-label="审核队列状态筛选">{FILTER_TABS.map(value => <button key={value} type="button" className={filter === value ? "active" : ""} aria-pressed={filter === value} onClick={() => { setExpanded(null); setFilter(value); }}>{value}</button>)}</div>
    {error ? <div className="admin-error" role="alert"><Icon name="info" size={16} /><span>{error}</span><button type="button" className="button secondary compact" onClick={reload}>重试</button></div>
      : loading ? <div className="admin-empty" aria-busy="true">正在载入审核队列…</div>
      : tasks.length === 0 ? <div className="admin-empty">{filter === "待审核" ? "当前没有待审核求助，队列已清空。" : "该筛选下没有求助记录。"}</div>
      : <section className="admin-panel"><div className="admin-table-wrap"><table className="admin-table">
        <thead><tr><th scope="col">求助编号</th><th scope="col">标题</th><th scope="col">类型</th><th scope="col">发布者</th><th scope="col">状态</th><th scope="col">提交时间</th><th scope="col">操作</th></tr></thead>
        <tbody>{tasks.map(task => {
          const pendingReview = task.status === "待审核";
          const open = expanded === task.order_id;
          return <Fragment key={task.order_id}>
            <tr>
              <td><span className="admin-id">{task.order_id}</span></td>
              <td>{task.title}</td>
              <td>{task.order_type}</td>
              <td>{task.publisher_name}{task.publisher_verified ? <span className="admin-sub">已认证</span> : null}</td>
              <td><span className={"admin-badge " + (STATUS_TONES[task.status] || "muted")}>{task.status}</span></td>
              <td>{formatDate(task.created_at)}</td>
              <td><button type="button" className="button compact secondary" aria-expanded={open} onClick={() => setExpanded(open ? null : task.order_id)}>{open ? "收起" : pendingReview ? "审核" : "查看详情"}</button></td>
            </tr>
            {open && <tr><td className="admin-expanded-cell" colSpan={7}><ReviewCard task={task} note={notes[task.order_id] || ""} reason={reasons[task.order_id] || ""} busy={pending === task.order_id} onNote={updateNote} onReason={updateReason} onDecide={(current, decision) => void decide(current, decision)} onTakeDown={(current, reason) => void takeDown(current, reason)} /></td></tr>}
          </Fragment>;
        })}</tbody>
      </table></div></section>}
    <AdminNotice notice={notice} onClose={() => setNotice(null)} />
  </>;
}
