"use client";

import { useEffect, useState } from "react";
import { formatDate } from "@/lib/tasks";
import { Icon } from "./icons";
import { useTasks } from "./task-provider";

/* 任务时间线: 展示每次状态迁移的时间, 操作者与结果, 供参与方核对处理过程。
   事件由服务端在状态变更的同一事务内写入, 页面只读。作者: XiKeOx */

type TaskEventAction = "create" | "update" | "review.approve" | "review.reject" | "review.takedown" | "claim" | "start" | "deliver" | "confirm" | "cancel" | "expire";

export type TaskEvent = {
  event_id: string;
  action: TaskEventAction;
  actor_id: string | null;
  actor_name: string | null;
  actor_role: string | null;
  from_status: string | null;
  to_status: string | null;
  detail: Record<string, unknown> | null;
  created_at: string;
};

const ACTION_LABELS: Record<TaskEventAction, string> = {
  create: "发布任务",
  update: "修改任务内容",
  "review.approve": "审核通过",
  "review.reject": "审核驳回",
  "review.takedown": "违规下架",
  claim: "接单",
  start: "开始配送",
  deliver: "提交送达凭证",
  confirm: "发布者确认完成",
  cancel: "取消任务",
  expire: "超时自动下架",
};

function detailNote(event: TaskEvent): string {
  const detail = event.detail || {};
  if (event.action === "review.reject" && typeof detail.note === "string") return "审核意见：" + detail.note;
  if (event.action === "review.approve" && typeof detail.note === "string") return "审核意见：" + detail.note;
  if (event.action === "cancel" && typeof detail.reason === "string") return "原因：" + detail.reason;
  if (event.action === "review.takedown" && typeof detail.reason === "string") return "原因：" + detail.reason;
  if (event.action === "expire" && typeof detail.reason === "string") return detail.reason;
  return "";
}

/* 时间线列表: 任务详情直接读取, 工单内部使用服务端已下发的记录 */
export function TaskTimelineList({ events, defaultOpen = true, label = "处理记录" }: { events: TaskEvent[]; defaultOpen?: boolean; label?: string }) {
  if (!events.length) return <p className="timeline-empty">暂无处理记录。</p>;
  return <details className="timeline" open={defaultOpen}>
    <summary><Icon name="clock" size={15} />{label}<span>{events.length} 条</span></summary>
    <ol className="timeline-list">
      {events.map(event => <li key={event.event_id} className={"timeline-item " + (event.action === "review.reject" || event.action === "review.takedown" || event.action === "cancel" || event.action === "expire" ? "negative" : "")}>
        <span className="timeline-dot" aria-hidden="true" />
        <div className="timeline-body">
          <div className="timeline-head">
            <strong>{ACTION_LABELS[event.action] || event.action}</strong>
            <time dateTime={event.created_at}>{formatDate(event.created_at)}</time>
          </div>
          <p className="timeline-meta">{event.actor_name ? event.actor_name : "系统"}{event.to_status ? " · " + event.to_status : ""}</p>
          {detailNote(event) && <p className="timeline-note">{detailNote(event)}</p>}
        </div>
      </li>)}
    </ol>
  </details>;
}

export function TaskTimeline({ orderId, version }: { orderId: string; version: string }) {
  const { mode } = useTasks();
  const [events, setEvents] = useState<TaskEvent[]>([]);
  const [loading, setLoading] = useState(mode === "api");
  const [error, setError] = useState("");
  const [denied, setDenied] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (mode !== "api") return;
    let alive = true;
    setLoading(true);
    setError("");
    setDenied(false);
    fetch("/api/tasks/" + encodeURIComponent(orderId) + "/events", { credentials: "same-origin", cache: "no-store" })
      .then(async response => {
        /* 无权访问按空态处理, 不向参与方页面暴露错误 */
        if (response.status === 403 || response.status === 404) { if (alive) { setEvents([]); setError(""); setDenied(true); } return; }
        const payload = await response.json().catch(() => null) as { data?: TaskEvent[]; message?: string } | null;
        if (!response.ok || !Array.isArray(payload?.data)) throw new Error(payload && typeof payload.message === "string" ? payload.message : "无法载入处理记录");
        if (alive) { setEvents(payload.data); setError(""); setDenied(false); }
      })
      .catch(failure => { if (alive) setError(failure instanceof Error ? failure.message : "无法载入处理记录"); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [orderId, version, revision, mode]);

  if (mode !== "api" || denied) return null;
  if (loading && !events.length) return <p className="timeline-empty" aria-busy="true">正在载入处理记录…</p>;
  if (error) return <p className="timeline-empty" role="alert">{error} <button type="button" className="text-button" onClick={() => setRevision(value => value + 1)}>重试</button></p>;
  return <TaskTimelineList events={events} />;
}
