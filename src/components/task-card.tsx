"use client";

import Link from "next/link";
import { canAct, formatDate, money, shortDate, type Task } from "@/lib/tasks";
import { useTasks } from "./task-provider";
import { Icon } from "./icons";
import { ConfirmButton, StatusBadge, TypeIcon } from "./ui";

export function TaskCard({ task }: { task: Task }) {
  const { user, pending, act } = useTasks();
  const mine = task.publisher_id === user?.user_id;
  return <article className="task-card">
    <div className="card-top"><div className="category-label"><TypeIcon type={task.order_type} /><span>{task.order_type}<small>{mine ? "我发布的" : task.publisher_name}</small></span></div><StatusBadge status={task.status} /></div>
    <Link className="card-title" href={`/tasks/${encodeURIComponent(task.order_id)}`}>{task.title}</Link>
    <div className="task-route"><div><span className="route-dot from" /><span className="route-label">取</span><span>{task.pickup_location}</span></div><span className="route-connector" /><div><span className="route-dot to" /><span className="route-label">送</span><span>{task.delivery_location}</span></div></div>
    <p className="card-time"><Icon name="clock" size={15} /><time dateTime={task.expect_time} title={formatDate(task.expect_time)}>{shortDate(task.expect_time)} 前送达</time></p>
    <div className="card-bottom"><div className="reward"><small>跑腿费</small><span><i>¥</i>{money(task.fee)}</span></div>{canAct(task, user, "claim") ? <ConfirmButton className="button primary compact" onConfirm={() => void act(task.order_id, "claim")} disabled={!!pending} confirmText="确认接单">接下这单<Icon name="arrow" size={16} /></ConfirmButton> : <Link className="button secondary compact" href={`/tasks/${encodeURIComponent(task.order_id)}`}>{mine ? "查看进度" : "查看任务"}<Icon name="arrow" size={16} /></Link>}</div>
  </article>;
}
