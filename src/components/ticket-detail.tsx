"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { formatDate } from "@/lib/tasks";
import { Icon } from "./icons";
import { ConfirmButton, EmptyState } from "./ui";
import {
  TICKET_TYPE_LABELS,
  TicketApiError,
  TicketNotice,
  TicketStatusBadge,
  TicketThread,
  TicketTypeBadge,
  targetLabel,
  ticketRequest,
  useTicketNotice,
  type TicketDetail,
} from "./ticket-shared";

/* 我的工单详情: 展示公开消息与系统事件, 按服务端返回的 permissions 渲染可执行操作。
   页面不出现任何处置按钮, 补充说明, 撤销, 关闭, 重新打开与复制都由 /api/tickets 判定。作者: XiKeOx */

const STATUS_HINTS: Record<string, string> = {
  待受理: "工单已进入处理队列，等待处理人认领。",
  处理中: "处理人正在跟进，可在下方补充说明或回应问题。",
  待补充: "处理人要求补充材料，请补充说明后继续处理。",
  已解决: "处理人已给出结论，可确认关闭或重新打开一次。",
  已关闭: "工单已关闭，如仍有问题可新建工单。",
  已驳回: "工单未获支持，理由见处理结论。",
  已撤销: "工单已由提交人撤销，不再流转。",
};

export function TicketDetailView({ id }: { id: string }) {
  const router = useRouter();
  const [detail, setDetail] = useState<TicketDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reply, setReply] = useState("");
  const [pending, setPending] = useState("");
  const [revision, setRevision] = useState(0);
  const { notice, notify, dismiss } = useTicketNotice();
  const reload = useCallback(() => setRevision(value => value + 1), []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    ticketRequest<unknown>("/api/tickets/" + encodeURIComponent(id)).then(data => {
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

  async function act(action: string, payload: unknown, success: string) {
    if (pending) return;
    setPending(action);
    try {
      const data = await ticketRequest<TicketDetail>("/api/tickets/" + encodeURIComponent(id) + "/" + action, { method: "POST", body: JSON.stringify(payload) });
      setDetail(data);
      notify(success);
      if (action === "messages") setReply("");
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "操作未完成，请重试", "error");
      if (failure instanceof TicketApiError && failure.status === 409) reload();
    } finally {
      setPending("");
    }
  }

  async function sendReply() {
    const value = reply.trim();
    if (!value || value.length > 1000) { notify("请填写1到1000字的补充说明", "error"); return; }
    await act("messages", { body: value, visibility: "public" }, "补充说明已提交");
  }

  async function copyTicket() {
    if (pending) return;
    setPending("copy");
    try {
      const data = await ticketRequest<TicketDetail>("/api/tickets/" + encodeURIComponent(id) + "/copy", { method: "POST", body: JSON.stringify({}) });
      if (!data || typeof data.ticket_id !== "string") throw new Error("复制工单返回格式不符合约定");
      notify("已复制为新工单，可补充内容后重新提交");
      router.push("/tickets/" + encodeURIComponent(data.ticket_id));
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "复制工单未完成，请重试", "error");
    } finally {
      setPending("");
    }
  }

  if (loading) return <><Link className="back-link" href="/tickets"><Icon name="back" size={17} />返回我的工单</Link><div className="empty-state" aria-busy="true">正在载入工单详情…</div></>;
  if (!detail || error) return <><Link className="back-link" href="/tickets"><Icon name="back" size={17} />返回我的工单</Link><EmptyState icon="file" title={error ? "工单暂时无法载入" : "工单不存在或无权查看"} description={error || "工单编号可能不正确，或该工单不属于当前账号。"} action={<button className="button secondary" type="button" onClick={reload}>重试</button>} /></>;

  const permissions = detail.permissions;
  const canReply = permissions.can_reply;
  const canCancel = permissions.can_cancel;
  const canClose = permissions.can_close;
  const canReopen = permissions.can_reopen;
  const canCopy = permissions.can_copy;
  const busy = !!pending;

  return <>
    <Link className="back-link" href="/tickets"><Icon name="back" size={17} />返回我的工单</Link>
    <div className="detail-heading">
      <div>
        <span className="eyebrow">TICKET DETAILS</span>
        <h1>{detail.title}</h1>
        <p className="muted">{TICKET_TYPE_LABELS[detail.type]} · {detail.ticket_id}</p>
      </div>
      <TicketStatusBadge status={detail.status} />
    </div>
    <div className="notice-strip"><Icon name="info" size={18} /><span>{STATUS_HINTS[detail.status] || "工单状态已更新。"}</span></div>
    <div className="detail-layout">
      <div className="detail-main">
        <section className="detail-card">
          <div className="section-heading"><h2>工单信息</h2><TicketTypeBadge type={detail.type} /></div>
          <dl className="detail-meta">
            <div><dt>工单编号</dt><dd>{detail.ticket_id}</dd></div>
            <div><dt>提交人</dt><dd>{detail.requester_name}</dd></div>
            <div><dt>处理人</dt><dd>{detail.assignee_name || "尚未认领"}</dd></div>
            <div><dt>优先级</dt><dd>{detail.priority}</dd></div>
            <div><dt>关联对象</dt><dd>{targetLabel(detail)}</dd></div>
            <div><dt>提交时间</dt><dd>{formatDate(detail.created_at)}</dd></div>
            <div><dt>最近更新</dt><dd>{formatDate(detail.updated_at)}</dd></div>
            {detail.copy_of && <div><dt>复制来源</dt><dd>{detail.copy_of}</dd></div>}
          </dl>
          <div className="detail-note"><h3>情况说明</h3><p>{detail.body}</p></div>
        </section>
        {detail.resolution && <section className="detail-card">
          <div className="section-heading"><h2>处理结论</h2><span className="section-caption">由处理人给出</span></div>
          <div className="detail-note"><p>{detail.resolution}</p></div>
        </section>}
        <section className="detail-card"><TicketThread messages={detail.messages} events={detail.events} /></section>
      </div>
      <aside className="detail-aside">
        <section className="detail-actions">
          <h2>可执行操作</h2>
          <p>提交人只能补充说明，撤销与确认关闭，处置由管理端完成。</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {canReply && <div className="field">
              <label htmlFor="ticket-reply">补充说明 <span className="optional">公开可见</span></label>
              <textarea id="ticket-reply" rows={4} maxLength={1000} value={reply} disabled={busy} onChange={event => setReply(event.target.value)} placeholder="补充事实或回应处理人的问题，最多1000字" />
              <button className="button primary compact" type="button" style={{ width: "100%" }} disabled={busy || !reply.trim()} onClick={() => void sendReply()}>提交说明</button>
            </div>}
            {canClose && <ConfirmButton className="button primary" disabled={busy} onConfirm={() => void act("close", {}, "工单已确认关闭")} confirmText="确认关闭工单">确认关闭</ConfirmButton>}
            {canReopen && <ConfirmButton className="button secondary" disabled={busy} onConfirm={() => void act("reopen", {}, "工单已重新打开")} confirmText="确认重新打开">重新打开</ConfirmButton>}
            {canCancel && <ConfirmButton className="button danger" disabled={busy} onConfirm={() => void act("cancel", {}, "工单已撤销")} confirmText="确认撤销工单">撤销工单</ConfirmButton>}
            {canCopy && <button className="button secondary" type="button" disabled={busy} onClick={() => void copyTicket()}>复制工单</button>}
            {!canReply && !canCancel && !canClose && !canReopen && !canCopy && <p>当前状态下没有可执行操作。</p>}
          </div>
          {busy && <p className="muted" role="status">正在保存，请稍候…</p>}
        </section>
      </aside>
    </div>
    <TicketNotice notice={notice} onClose={dismiss} />
  </>;
}
