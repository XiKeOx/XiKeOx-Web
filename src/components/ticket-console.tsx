"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { formatDate, isSafeImageUrl, money } from "@/lib/tasks";
import { ROLE_LABELS } from "@/lib/roles";
import { AdminApiError, AdminNotice, adminRequest, type AdminNoticeState } from "./admin-shell";
import { Icon } from "./icons";
import { ConfirmButton, EmptyState } from "./ui";
import { TaskTimelineList } from "./task-timeline";
import { TICKET_TYPE_LABELS, TicketThread, targetLabel, type TicketDetail } from "./ticket-shared";

/* 工单处理台: 认领, 内部备注, 公开回复, 要求补充, 处理结论, 转派与关闭。
   可执行动作由服务端返回的 permissions 决定, 页面隐藏不作为权限边界。作者: XiKeOx */

const STATUS_TONES: Record<string, string> = {
  待受理: "warn",
  处理中: "ok",
  待补充: "warn",
  已解决: "ok",
  已关闭: "muted",
  已驳回: "muted",
  已撤销: "muted",
};

type StaffOption = { user_id: string; display_name: string; role: string };

/* 关联任务卡片: 处理端可见完整任务字段与送达凭证, 并可依据举报或争议下架任务 */
function TargetTaskPanel({ ticket, busy, onTakeDown }: {
  ticket: TicketDetail;
  busy: boolean;
  onTakeDown: (taskId: string, reason: string) => Promise<boolean>;
}) {
  const [reason, setReason] = useState("");
  if (ticket.target_type !== "task") return null;
  const task = ticket.target_task;
  const takedownable = !!task && ["待接单", "已接单", "进行中"].includes(task.status);
  return <section className="admin-panel">
    <div className="admin-panel-head">
      <div><h2>关联任务</h2><p>处理端可见完整任务字段与送达凭证，提交人页面不展示。</p></div>
      <div className="admin-actions">
        <span className="admin-badge muted">{ticket.target_id}</span>
        {task && <span className="admin-badge ok">{task.status}</span>}
      </div>
    </div>
    {task ? <>
      <div className="detail-route">
        <div><span className="route-endpoint from">取</span><div><small>{task.order_type === "代买" ? "购买地点" : "取件地点"}</small><strong>{task.pickup_location}</strong></div></div>
        <span className="detail-route-line" />
        <div><span className="route-endpoint to">送</span><div><small>送达地点</small><strong>{task.delivery_location}</strong></div></div>
      </div>
      <dl className="detail-meta">
        <div><dt>发布者</dt><dd>{task.publisher_name}</dd></div>
        <div><dt>接单者</dt><dd>{task.taker_name || "尚未接单"}</dd></div>
        <div><dt>任务类型</dt><dd>{task.order_type}</dd></div>
        <div><dt>跑腿费</dt><dd>{money(task.fee)} 元</dd></div>
        <div><dt>期望送达</dt><dd>{formatDate(task.expect_time)}</dd></div>
        <div><dt>发布时间</dt><dd>{formatDate(task.created_at)}</dd></div>
        {task.cancel_reason && <div><dt>取消原因</dt><dd>{task.cancel_reason}</dd></div>}
      </dl>
      <div className="detail-note"><h3>物品说明</h3><p>{task.item_note || "发布者未填写额外说明。"}</p></div>
      {task.proof_url && <div className="detail-note">
        <h3>送达凭证</h3>
        {isSafeImageUrl(task.proof_url) ? <Image src={task.proof_url} alt="接单者提交的送达位置凭证" width={900} height={600} unoptimized className="proof-image" /> : <p className="field-error">凭证地址不可用。</p>}
      </div>}
      <TaskTimelineList events={ticket.target_events ?? []} defaultOpen={false} label="任务处理记录" />
      {takedownable && <div className="admin-reason" style={{ margin: "16px 0 0", maxWidth: "none", borderTop: "1px solid #edf0e8", paddingTop: 16 }}>
        <p className="admin-hint">认定举报或争议成立时可直接下架该任务。下架后任务进入已取消，发布者不能重新提交同一任务。</p>
        <label htmlFor="takedown-reason" className="admin-hint">下架原因：必填，最多200字，发布者可见</label>
        <textarea id="takedown-reason" rows={3} maxLength={200} value={reason} disabled={busy} placeholder="写明违规依据，作为下架原因记录并写入审计" onChange={event => setReason(event.target.value)} />
        <div className="admin-reason-actions">
          <ConfirmButton className="button danger compact" disabled={busy || !reason.trim()} onConfirm={() => void onTakeDown(task.order_id, reason).then(done => { if (done) setReason(""); })} confirmText="确认下架任务">下架任务</ConfirmButton>
        </div>
      </div>}
    </> : <p className="admin-hint">关联任务不可用，可能已被删除或当前账号无审核权限。</p>}
  </section>;
}

export function TicketConsoleView({ id }: { id: string }) {
  const [detail, setDetail] = useState<TicketDetail | null>(null);
  const [me, setMe] = useState<{ user_id: string; role: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [pending, setPending] = useState("");
  const [reply, setReply] = useState("");
  const [visibility, setVisibility] = useState<"public" | "internal">("public");
  const [resolution, setResolution] = useState("");
  const [transferNote, setTransferNote] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [staff, setStaff] = useState<StaffOption[]>([]);
  const [staffError, setStaffError] = useState("");
  const [staffRevision, setStaffRevision] = useState(0);
  const [notice, setNotice] = useState<AdminNoticeState>(null);
  const notify = useCallback((message: string, kind: "success" | "error" = "success") => setNotice({ message, kind }), []);
  const reload = useCallback(() => setRevision(value => value + 1), []);

  useEffect(() => {
    let alive = true;
    adminRequest<unknown>("/api/auth/me").then(data => {
      if (!alive || !data || typeof data !== "object") return;
      const user = data as { user_id?: unknown; role?: unknown };
      if (typeof user.user_id === "string" && typeof user.role === "string") setMe({ user_id: user.user_id, role: user.role });
    }).catch(() => { /* 身份读取失败时隐藏转派与接管入口 */ });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    adminRequest<unknown>("/api/tickets/" + encodeURIComponent(id)).then(data => {
      if (!alive) return;
      if (!data || typeof data !== "object" || typeof (data as TicketDetail).ticket_id !== "string") throw new Error("工单详情返回格式不符合约定");
      setDetail(data as TicketDetail);
    }).catch(failure => {
      if (!alive) return;
      setDetail(null);
      setError(failure instanceof Error ? failure.message : "无法载入工单详情");
    }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [id, revision]);

  const canTransfer = detail?.permissions.can_transfer === true;

  /* 转派候选: 仅处理角色, 具体类型可处理性由服务端再次校验 */
  useEffect(() => {
    if (!canTransfer || staff.length) return;
    let alive = true;
    setStaffError("");
    adminRequest<unknown>("/api/admin/staff").then(data => {
      if (!alive) return;
      if (!Array.isArray(data)) throw new Error("处理人候选返回格式不符合约定");
      const candidates: StaffOption[] = [];
      for (const row of data) {
        if (!row || typeof row !== "object") continue;
        const record = row as { user_id?: unknown; display_name?: unknown; role?: unknown };
        if (typeof record.user_id === "string" && typeof record.display_name === "string" && typeof record.role === "string" && record.role !== "user") {
          candidates.push({ user_id: record.user_id, display_name: record.display_name, role: record.role });
        }
      }
      setStaff(candidates);
    }).catch(failure => { if (alive) setStaffError(failure instanceof Error ? failure.message : "无法载入处理人候选"); });
    return () => { alive = false; };
  }, [canTransfer, staff.length, staffRevision]);

  async function act(action: string, payload: unknown, success: string) {
    if (pending) return;
    setPending(action);
    try {
      const data = await adminRequest<TicketDetail>("/api/tickets/" + encodeURIComponent(id) + "/" + action, { method: "POST", body: JSON.stringify(payload) });
      setDetail(data);
      notify(success);
      if (action === "messages") setReply("");
      if (action === "resolve") setResolution("");
      if (action === "transfer") { setTransferNote(""); setAssigneeId(""); }
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "操作未完成，请重试", "error");
      /* 只在状态被他人变更时重新拉取, 其余错误保留已填写的表单内容 */
      if (failure instanceof AdminApiError && failure.status === 409) reload();
    } finally {
      setPending("");
    }
  }

  async function sendMessage() {
    const body = reply.trim();
    if (!body || body.length > 1000) { notify("请填写1到1000字的内容", "error"); return; }
    /* 内部备注只对处理角色开放, 无内部权限时统一按公开回复提交 */
    const scope = detail?.permissions.can_reply_internal === true && visibility === "internal" ? "internal" : "public";
    await act("messages", { body, visibility: scope }, scope === "internal" ? "内部备注已保存" : "公开回复已发送");
  }

  async function requestSupplement() {
    const note = reply.trim();
    if (!note) { notify("要求补充时必须填写说明", "error"); return; }
    await act("supplement", { note }, "已要求提交人补充材料");
  }

  async function resolve(decision: "resolve" | "reject") {
    const text = resolution.trim();
    if (!text || text.length > 500) { notify("请填写1到500字的处理结论", "error"); return; }
    await act("resolve", { decision, resolution: text }, decision === "resolve" ? "工单已标记为已解决" : "工单已驳回");
  }

  async function transferTo(assignee: string) {
    if (!assignee) { notify("请选择转派的处理人", "error"); return; }
    await act("transfer", { assignee_id: assignee, note: transferNote.trim() || undefined }, "工单已转派");
  }

  /* 依据工单下架关联任务: 与审核工作台共用下架接口, 状态进入已取消 */
  async function takeDownLinkedTask(taskId: string, rawReason: string) {
    if (pending) return false;
    const reason = rawReason.trim();
    if (!reason) { notify("请填写下架原因", "error"); return false; }
    if (reason.length > 200) { notify("下架原因不能超过200字", "error"); return false; }
    setPending("takedown");
    try {
      await adminRequest<unknown>("/api/review/tasks/" + encodeURIComponent(taskId) + "/takedown", { method: "POST", body: JSON.stringify({ reason }) });
      notify("关联任务已下架，状态变为已取消");
      setRevision(value => value + 1);
      return true;
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "下架未完成，请重试", "error");
      return false;
    } finally {
      setPending("");
    }
  }

  if (loading) return <><Link className="back-link" href="/admin/tickets"><Icon name="back" size={17} />返回工单中心</Link><div className="admin-empty" aria-busy="true">正在载入工单详情…</div></>;
  if (!detail || error) return <><Link className="back-link" href="/admin/tickets"><Icon name="back" size={17} />返回工单中心</Link><EmptyState icon="file" title={error ? "工单暂时无法载入" : "工单不存在或无权查看"} description={error || "工单编号可能不正确，或该类型工单不在当前角色的处理范围。"} action={<button className="button secondary" type="button" onClick={reload}>重试</button>} /></>;

  const permissions = detail.permissions;
  const busy = !!pending;
  const canReply = permissions.can_reply;

  return <>
    <Link className="back-link" href="/admin/tickets"><Icon name="back" size={17} />返回工单中心</Link>
    <div className="detail-heading">
      <div>
        <span className="eyebrow">TICKET CONSOLE</span>
        <h1>{detail.title}</h1>
        <p className="muted">{TICKET_TYPE_LABELS[detail.type]} · {detail.ticket_id}</p>
      </div>
      <span className={"admin-badge " + (STATUS_TONES[detail.status] || "muted")}>{detail.status}</span>
    </div>
    <div className="admin-stack">
      <section className="admin-panel">
        <div className="admin-panel-head">
          <div><h2>工单信息</h2><p>内部备注与账号信息只在处理端展示，提交人看不到。</p></div>
          <div className="admin-actions">
            <span className="admin-badge muted">优先级 {detail.priority}</span>
            <span className={detail.assignee_name ? "admin-badge ok" : "admin-badge warn"}>{detail.assignee_name ? "处理人 " + detail.assignee_name : "尚未认领"}</span>
          </div>
        </div>
        <dl className="detail-meta">
          <div><dt>提交人</dt><dd>{detail.requester_name}</dd></div>
          <div><dt>处理人</dt><dd>{detail.assignee_name || "尚未认领"}</dd></div>
          <div><dt>关联对象</dt><dd>{targetLabel(detail)}</dd></div>
          <div><dt>提交时间</dt><dd>{formatDate(detail.created_at)}</dd></div>
          <div><dt>最近更新</dt><dd>{formatDate(detail.updated_at)}</dd></div>
          {detail.resolved_at && <div><dt>处理完成</dt><dd>{formatDate(detail.resolved_at)}</dd></div>}
          {detail.closed_at && <div><dt>关闭时间</dt><dd>{formatDate(detail.closed_at)}</dd></div>}
          {detail.copy_of && <div><dt>复制来源</dt><dd>{detail.copy_of}</dd></div>}
        </dl>
        <div className="detail-note"><h3>提交内容</h3><p>{detail.body}</p></div>
        {detail.resolution && <div className="detail-note"><h3>处理结论</h3><p>{detail.resolution}</p></div>}
      </section>
      <TargetTaskPanel ticket={detail} busy={busy} onTakeDown={takeDownLinkedTask} />
      <section className="admin-panel">
        <TicketThread messages={detail.messages} events={detail.events} />
      </section>
      <section className="admin-panel">
        <div className="admin-panel-head"><div><h2>处理操作</h2><p>所有动作都会写入工单事件与审计日志，内部备注不会出现在提交人页面。</p></div></div>

        {permissions.can_claim && <div style={{ paddingBottom: 16 }}>
          <p className="admin-hint" style={{ marginBottom: 10 }}>该工单尚未认领，认领后由你负责处理。</p>
          <ConfirmButton className="button primary compact" disabled={busy} onConfirm={() => void act("claim", {}, "已认领工单")} confirmText="确认认领">认领工单</ConfirmButton>
        </div>}

        {(canReply || permissions.can_reply_internal) && <div style={{ borderTop: "1px solid var(--border)", paddingTop: 16 }}>
          <h3 style={{ fontSize: 13, marginBottom: 10 }}>回复与备注</h3>
          <div className="admin-form-grid">
            <label className="admin-field">可见范围
              <select value={visibility} disabled={busy} onChange={event => setVisibility(event.target.value === "internal" ? "internal" : "public")}>
                <option value="public">公开回复（提交人可见）</option>
                {permissions.can_reply_internal && <option value="internal">内部备注（仅处理角色可见）</option>}
              </select>
            </label>
          </div>
          <div className="field" style={{ marginTop: 12 }}>
            <label htmlFor="ticket-reply" className="sr-only">回复内容</label>
            <textarea id="ticket-reply" rows={4} maxLength={1000} value={reply} disabled={busy} onChange={event => setReply(event.target.value)} placeholder="写明处理进展或需要提交人补充的内容，最多1000字" />
          </div>
          <div className="admin-actions" style={{ justifyContent: "flex-start", marginTop: 10 }}>
            <button className="button primary compact" type="button" disabled={busy || !reply.trim()} onClick={() => void sendMessage()}>发送</button>
            {permissions.can_request_supplement && <button className="button secondary compact" type="button" disabled={busy || !reply.trim()} onClick={() => void requestSupplement()}>要求补充材料</button>}
          </div>
        </div>}

        {permissions.can_resolve && <div style={{ borderTop: "1px solid var(--border)", marginTop: 18, paddingTop: 16 }}>
          <h3 style={{ fontSize: 13, marginBottom: 10 }}>处理结论</h3>
          <div className="field">
            <label htmlFor="ticket-resolution" className="sr-only">处理结论</label>
            <textarea id="ticket-resolution" rows={3} maxLength={500} value={resolution} disabled={busy} onChange={event => setResolution(event.target.value)} placeholder="填写结论依据，结论会作为公开回复告知提交人，最多500字" />
          </div>
          <div className="admin-actions" style={{ justifyContent: "flex-start", marginTop: 10 }}>
            <ConfirmButton className="button primary compact" disabled={busy || !resolution.trim()} onConfirm={() => void resolve("resolve")} confirmText="确认标记已解决">标记已解决</ConfirmButton>
            <ConfirmButton className="button danger compact" disabled={busy || !resolution.trim()} onConfirm={() => void resolve("reject")} confirmText="确认驳回">驳回工单</ConfirmButton>
          </div>
        </div>}

        {canTransfer && <div style={{ borderTop: "1px solid var(--border)", marginTop: 18, paddingTop: 16 }}>
          <h3 style={{ fontSize: 13, marginBottom: 10 }}>转派与接管</h3>
          {staffError && <div className="admin-error" role="alert" style={{ marginBottom: 10 }}><span>{staffError}</span><button className="button secondary compact" type="button" onClick={() => { setStaffError(""); setStaffRevision(value => value + 1); }}>重试</button></div>}
          <div className="admin-form-grid">
            <label className="admin-field">转派给
              <select value={assigneeId} disabled={busy} onChange={event => setAssigneeId(event.target.value)}>
                <option value="">选择处理人</option>
                {staff.map(option => <option key={option.user_id} value={option.user_id}>{option.display_name} · {ROLE_LABELS[option.role as keyof typeof ROLE_LABELS] || option.role}</option>)}
              </select>
            </label>
            <label className="admin-field wide">转派说明
              <input value={transferNote} maxLength={1000} disabled={busy} onChange={event => setTransferNote(event.target.value)} placeholder="选填，转派说明写入内部备注" />
            </label>
          </div>
          <div className="admin-actions" style={{ justifyContent: "flex-start", marginTop: 10 }}>
            <button className="button primary compact" type="button" disabled={busy || !assigneeId} onClick={() => void transferTo(assigneeId)}>转派工单</button>
            {me && <button className="button secondary compact" type="button" disabled={busy} onClick={() => void transferTo(me.user_id)}>转派给自己（接管）</button>}
          </div>
        </div>}

        {permissions.can_close && <div style={{ borderTop: "1px solid var(--border)", marginTop: 18, paddingTop: 16 }}>
          <p className="admin-hint" style={{ marginBottom: 10 }}>工单已解决，可由提交人确认关闭，也可在处理端直接关闭。</p>
          <ConfirmButton className="button primary compact" disabled={busy} onConfirm={() => void act("close", {}, "工单已关闭")} confirmText="确认关闭">关闭工单</ConfirmButton>
        </div>}

        {!permissions.can_claim && !canReply && !permissions.can_resolve && !canTransfer && !permissions.can_close && <p className="admin-hint">当前身份或工单状态下没有可执行操作。管理员与开发者可接管已认领的工单。</p>}
        {busy && <p className="admin-hint" role="status" style={{ marginTop: 10 }}>正在保存，请稍候…</p>}
      </section>
    </div>
    <AdminNotice notice={notice} onClose={() => setNotice(null)} />
  </>;
}
