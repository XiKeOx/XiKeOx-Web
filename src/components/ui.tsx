"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Icon, type IconName } from "./icons";
import { type TaskStatus, type TaskType } from "@/lib/tasks";

export const typeIcon: Record<TaskType, IconName> = { 代取: "box", 代送: "send", 代买: "coffee" };
const statusClass: Record<TaskStatus, string> = { 待审核: "review", 待接单: "waiting", 已接单: "claimed", 进行中: "active", 待确认: "review", 已完成: "done", 已取消: "cancelled", 已驳回: "cancelled" };
export function StatusBadge({ status }: { status: TaskStatus }) { return <span className={`status-badge ${statusClass[status]}`}><i />{status}</span>; }
export function TypeIcon({ type, size = 23 }: { type: TaskType; size?: number }) { return <span className={`type-icon type-${type}`}><Icon name={typeIcon[type]} size={size} /></span>; }

/* 星级展示: 五颗星按评分点亮, 保留无障碍可读文本, 不依赖颜色传达信息 */
export function RatingStars({ rating, size = 14, className = "" }: { rating: number; size?: number; className?: string }) {
  const filled = Math.round(rating);
  return <span className={`rating-stars ${className}`.trim()} role="img" aria-label={"评分 " + (rating > 0 ? rating + " 分（满分5分）" : "暂无评分")}>
    {[1, 2, 3, 4, 5].map(value => <svg key={value} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className={value <= filled ? "on" : ""}><path d="M12 3l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.9 6.1 21l1.2-6.5L2.5 9.9 9.1 9 12 3z" fill="currentColor" /></svg>)}
  </span>;
}

export function ConfirmButton({ children, onConfirm, disabled, className = "button primary", confirmText = "再次点击确认" }: { children: ReactNode; onConfirm: () => void; disabled?: boolean; className?: string; confirmText?: string }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const timeout = setTimeout(() => setArmed(false), 3000); return () => clearTimeout(timeout); }, [armed]);
  return <button type="button" disabled={disabled} className={`${className} ${armed ? "armed" : ""}`} onClick={() => { if (armed) { setArmed(false); onConfirm(); } else setArmed(true); }} aria-label={armed ? `${confirmText}，3秒内再次点击` : undefined}>{armed ? confirmText : children}</button>;
}

export function EmptyState({ title, description, icon = "bag", action, tone = "neutral" }: { title: string; description: string; icon?: IconName; action?: ReactNode; tone?: "neutral" | "error" }) {
  return <div className={"empty-state" + (tone === "error" ? " error" : "")} role={tone === "error" ? "alert" : undefined}><span className="empty-icon"><Icon name={icon} size={30} /></span><h2>{title}</h2><p>{description}</p>{action}</div>;
}
export function LoadingCards() { return <div className="task-grid" aria-label="正在加载求助" aria-busy="true">{[1, 2, 3, 4].map(i => <div className="task-card skeleton" key={i}><div /><div /><div /><div /></div>)}</div>; }
export function PageHeading({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return <div className="page-heading"><div><h1>{title}</h1><p className="muted">{description}</p></div>{action}</div>;
}
export function BackLink({ href = "/tasks", label = "返回求助大厅" }: { href?: string; label?: string }) { return <Link className="back-link" href={href}><Icon name="back" size={17} />{label}</Link>; }
