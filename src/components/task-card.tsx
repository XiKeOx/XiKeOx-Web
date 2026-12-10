"use client";

import Link from "next/link";
import { canAct, formatDate, money, shortDate, type Task } from "@/lib/tasks";
import { reviewNote } from "@/lib/client/tasks-api";
import { useTasks } from "./task-provider";
import { Icon } from "./icons";
import { ConfirmButton, StatusBadge, TypeIcon } from "./ui";

export function TaskCard({ task }: { task: Task }) {
  const { base, user, pending, act, mode } = useTasks();
  const published = task.publisher_id === user?.user_id;
  const taken = task.taker_id === user?.user_id;
  const rejected = task.status === "已驳回" && published;
  const demoEditable = mode === "demo" && task.status === "待接单" && published;
  return <article className="task-card">
    <div className="card-top"><div className="category-label"><TypeIcon type={task.order_type} /><span>{task.order_type}<small>{published ? "我发布的" : taken ? "我接取的" : task.publisher_name}</small></span></div><StatusBadge status={task.status} /></div>
    <Link className="card-title" href={base + "/tasks/" + encodeURIComponent(task.order_id)}>{task.title}</Link>
    <div className="task-route"><div><span className="route-dot from" /><span className="route-label">取</span><span>{task.pickup_location}</span></div><span className="route-connector" /><div><span className="route-dot to" /><span className="route-label">送</span><span>{task.delivery_location}</span></div></div>
    <p className="card-time"><Icon name="clock" size={15} /><time dateTime={task.expect_time} title={formatDate(task.expect_time)}>{shortDate(task.expect_time)} 前送达</time></p>
    {rejected && <div className="detail-note"><h3>驳回原因</h3><p>{reviewNote(task) || "审核员未填写驳回原因，请按平台规则修改后重新提交。"}</p></div>}
    <div className="card-bottom"><div className="reward"><small>跑腿费</small><span><i>¥</i>{money(task.fee)}</span></div>{canAct(task, user, "claim") ? <ConfirmButton className="button primary compact" onConfirm={() => void act(task.order_id, "claim")} disabled={!!pending} confirmText="确认接单">接下这单<Icon name="arrow" size={16} /></ConfirmButton> : rejected ? <Link className="button primary compact" href={base + "/tasks/" + encodeURIComponent(task.order_id) + "/edit"}>修改后重新提交<Icon name="arrow" size={16} /></Link> : <Link className="button secondary compact" href={base + "/tasks/" + encodeURIComponent(task.order_id)}>{published ? "查看进度" : "查看求助"}<Icon name="arrow" size={16} /></Link>}</div>
  </article>;
}
