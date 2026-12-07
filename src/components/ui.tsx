"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Icon, type IconName } from "./icons";
import { type TaskStatus, type TaskType } from "@/lib/tasks";

export const typeIcon: Record<TaskType, IconName> = { 代取: "box", 代送: "send", 代买: "coffee" };
const statusClass: Record<TaskStatus, string> = { 待审核: "review", 待接单: "waiting", 已接单: "claimed", 进行中: "active", 待确认: "review", 已完成: "done", 已取消: "cancelled", 已驳回: "cancelled" };
export function StatusBadge({ status }: { status: TaskStatus }) { return <span className={`status-badge ${statusClass[status]}`}><i />{status}</span>; }
export function TypeIcon({ type, size = 23 }: { type: TaskType; size?: number }) { return <span className={`type-icon type-${type}`}><Icon name={typeIcon[type]} size={size} /></span>; }

export function ConfirmButton({ children, onConfirm, disabled, className = "button primary", confirmText = "再次点击确认" }: { children: ReactNode; onConfirm: () => void; disabled?: boolean; className?: string; confirmText?: string }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const timeout = setTimeout(() => setArmed(false), 3000); return () => clearTimeout(timeout); }, [armed]);
  return <button type="button" disabled={disabled} className={`${className} ${armed ? "armed" : ""}`} onClick={() => { if (armed) { setArmed(false); onConfirm(); } else setArmed(true); }} aria-label={armed ? `${confirmText}，3秒内再次点击` : undefined}>{armed ? confirmText : children}</button>;
}

export function EmptyState({ title, description, icon = "bag", action }: { title: string; description: string; icon?: IconName; action?: ReactNode }) {
  return <div className="empty-state"><span className="empty-icon"><Icon name={icon} size={30} /></span><h2>{title}</h2><p>{description}</p>{action}</div>;
}
export function LoadingCards() { return <div className="task-grid" aria-label="正在加载任务" aria-busy="true">{[1, 2, 3, 4].map(i => <div className="task-card skeleton" key={i}><div /><div /><div /><div /></div>)}</div>; }
export function PageHeading({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: ReactNode }) {
  return <div className="page-heading"><div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p className="muted">{description}</p></div>{action}</div>;
}
export function BackLink() { return <Link className="back-link" href="/tasks"><Icon name="back" size={17} />返回任务大厅</Link>; }
