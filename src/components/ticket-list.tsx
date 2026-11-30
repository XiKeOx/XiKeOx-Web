"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { formatDate } from "@/lib/tasks";
import { Icon } from "./icons";
import { EmptyState, PageHeading } from "./ui";
import {
  TicketApiError,
  TicketNotice,
  TicketStatusBadge,
  TicketTypeBadge,
  targetLabel,
  ticketRequest,
  toTicketItems,
  useTicketNotice,
  type TicketSummary,
} from "./ticket-shared";

/* 我的工单: 只展示本人提交的工单, 不含任何处置入口。
   列表与筛选数据都来自服务端, 页面过滤只影响当前视图。作者: XiKeOx */

const GROUPS = ["全部", "待受理", "处理中", "待补充", "已解决", "已结束"] as const;
type Group = (typeof GROUPS)[number];

const ENDED_STATUSES = ["已关闭", "已驳回", "已撤销"];

function inGroup(ticket: TicketSummary, group: Group) {
  if (group === "全部") return true;
  if (group === "已结束") return ENDED_STATUSES.includes(ticket.status);
  return ticket.status === group;
}

function TicketCard({ ticket }: { ticket: TicketSummary }) {
  const href = "/tickets/" + encodeURIComponent(ticket.ticket_id);
  return <article className="task-card">
    <div className="card-top">
      <div className="category-label">
        <TicketTypeBadge type={ticket.type} />
        <span>{ticket.ticket_id}<small>{ticket.assignee_name ? "处理人 " + ticket.assignee_name : "等待受理"}</small></span>
      </div>
      <TicketStatusBadge status={ticket.status} />
    </div>
    <Link className="card-title" href={href}>{ticket.title}</Link>
    <p className="muted" style={{ fontSize: 11, marginBottom: 10 }}>{targetLabel(ticket)}</p>
    <p className="card-time"><Icon name="clock" size={15} /><time dateTime={ticket.created_at}>{formatDate(ticket.created_at)}</time></p>
    <div className="card-bottom">
      <span className="muted" style={{ fontSize: 11 }}>优先级 {ticket.priority}</span>
      <Link className="button secondary compact" href={href}>查看详情<Icon name="arrow" size={16} /></Link>
    </div>
  </article>;
}

export function TicketListView() {
  const [items, setItems] = useState<TicketSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [group, setGroup] = useState<Group>("全部");
  const [revision, setRevision] = useState(0);
  const { notice, dismiss } = useTicketNotice();
  const reload = useCallback(() => setRevision(value => value + 1), []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    ticketRequest<unknown>("/api/tickets?limit=100").then(data => {
      if (!alive) return;
      const list = toTicketItems(data);
      if (!list) throw new TicketApiError("工单列表返回格式不符合约定");
      setItems(list);
    }).catch(failure => {
      if (!alive) return;
      setItems([]);
      setError(failure instanceof Error ? failure.message : "无法载入工单列表");
    }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [revision]);

  const visible = items.filter(ticket => inGroup(ticket, group));

  return <>
    <PageHeading eyebrow="MY TICKETS" title="我的工单" description="举报、任务争议与系统反馈都在这里跟进。提交人可补充说明与撤销，处置由管理端完成。" action={<Link className="button primary" href="/tickets/new"><Icon name="plus" size={18} />新建工单</Link>} />
    <div className="notice-strip"><Icon name="shield" size={18} /><span>任务举报可从任务详情页直接带入；同一对象存在未结束工单时不能重复提交。</span></div>
    <div className="my-task-tabs" aria-label="工单状态筛选">{GROUPS.map(value => <button key={value} type="button" className={group === value ? "active" : ""} aria-pressed={group === value} onClick={() => setGroup(value)}>{value}</button>)}</div>
    {error
      ? <EmptyState icon="file" title="工单列表暂时无法载入" description={error} action={<button className="button secondary" type="button" onClick={reload}>重试</button>} />
      : loading
        ? <div className="empty-state" aria-busy="true">正在载入工单…</div>
        : visible.length
          ? <div className="task-grid my-grid">{visible.map(ticket => <TicketCard key={ticket.ticket_id} ticket={ticket} />)}</div>
          : <EmptyState icon="file" title="这里还没有工单" description={group === "全部" ? "遇到违规内容或任务争议时，可以在这里提交工单并跟进处理进度。" : "这个状态下还没有工单，可以切换其他筛选。"} action={<Link className="button secondary" href="/tickets/new">新建工单<Icon name="arrow" size={16} /></Link>} />}
    <TicketNotice notice={notice} onClose={dismiss} />
  </>;
}
