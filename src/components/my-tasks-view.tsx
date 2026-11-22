"use client";

import Link from "next/link";
import { useState } from "react";
import { isParticipant } from "@/lib/tasks";
import { useTasks } from "./task-provider";
import { TaskCard } from "./task-card";
import { EmptyState, LoadingCards, PageHeading } from "./ui";
import { Icon } from "./icons";

export function MyTasksView() {
  const { tasks, user, loading } = useTasks();
  const [filter, setFilter] = useState("全部");
  const mine = tasks.filter(task => isParticipant(task, user)).sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
  const open = mine.filter(task => !["已完成", "已取消"].includes(task.status));
  const review = mine.filter(task => task.status === "待确认");
  const ended = mine.filter(task => ["已完成", "已取消"].includes(task.status));
  const filtered = filter === "进行中" ? open : filter === "待确认" ? review : filter === "已结束" ? ended : mine;
  return <><PageHeading eyebrow="MY CAMPUS TASKS" title="我的任务" description={user?.role === "runner" ? "这里记录你接下的小忙，及时更新进度，让对方放心。" : "看看你发布的任务，跟进取送进度，送达后及时确认。"} action={<Link className="button primary" href={user?.role === "runner" ? "/tasks" : "/tasks/new"}><Icon name={user?.role === "runner" ? "grid" : "plus"} />{user?.role === "runner" ? "去大厅找任务" : "发布一个任务"}</Link>} /><div className="stats-row">{[{ name: user?.role === "runner" ? "我接取的" : "我发布的", value: mine.length, icon: "bag" }, { name: "尚未结束", value: open.length, icon: "clock" }, { name: "等待发布者确认", value: review.length, icon: "file" }, { name: "已完成", value: mine.filter(task => task.status === "已完成").length, icon: "check" }].map(stat => <div className="stat-card" key={stat.name}><span>{stat.name}</span><strong>{loading ? "—" : stat.value}</strong><Icon name={stat.icon as "bag" | "clock" | "file" | "check"} size={23} /></div>)}</div><div className="my-task-tabs" aria-label="我的任务状态筛选">{["全部", "进行中", "待确认", "已结束"].map(value => <button type="button" key={value} className={filter === value ? "active" : ""} aria-pressed={filter === value} onClick={() => setFilter(value)}>{value === "进行中" ? "尚未结束" : value}</button>)}</div>{loading ? <LoadingCards /> : filtered.length ? <div className="task-grid my-grid">{filtered.map(task => <TaskCard key={task.order_id} task={task} />)}</div> : <EmptyState title="这里暂时没有任务" description={filter === "全部" ? "发布一份小需求，或去大厅接下一份顺路的小忙。" : "这个状态下还没有任务，可以切换其他筛选。"} action={<Link href="/tasks" className="button secondary">去任务大厅看看<Icon name="arrow" size={16} /></Link>} />}</>;
}
