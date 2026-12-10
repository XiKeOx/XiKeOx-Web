"use client";

import Link from "next/link";
import { useState } from "react";
import { canPublishTask, isParticipant } from "@/lib/tasks";
import { useTasks } from "./task-provider";
import { TaskCard } from "./task-card";
import { EmptyState, LoadingCards, PageHeading } from "./ui";
import { Icon } from "./icons";

const TABS = ["全部", "待审核", "进行中", "待确认", "已驳回", "已结束"] as const;
type Tab = (typeof TABS)[number];

export function MyTasksView() {
  const { base, tasks, user, loading, mode } = useTasks();
  const [filter, setFilter] = useState<Tab>("全部");
  const mine = tasks.filter(task => isParticipant(task, user)).sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
  const published = mine.filter(task => task.publisher_id === user?.user_id);
  const accepted = mine.filter(task => task.taker_id === user?.user_id);
  const pending = mine.filter(task => task.status === "待审核");
  const rejected = mine.filter(task => task.status === "已驳回");
  const waitingConfirm = mine.filter(task => task.status === "待确认");
  const running = mine.filter(task => ["待接单", "已接单", "进行中"].includes(task.status));
  const ended = mine.filter(task => ["已完成", "已取消"].includes(task.status));
  const filtered = filter === "待审核" ? pending : filter === "进行中" ? running : filter === "待确认" ? waitingConfirm : filter === "已驳回" ? rejected : filter === "已结束" ? ended : mine;
  const stats = [
    { name: "我发布的", value: published.length, icon: "file" as const },
    { name: "我接取的", value: accepted.length, icon: "bag" as const },
    mode === "demo" ? { name: "待接取", value: mine.filter(task => task.status === "待接单").length, icon: "clock" as const } : { name: "待审核", value: pending.length, icon: "clock" as const },
    { name: "已完成", value: mine.filter(task => task.status === "已完成").length, icon: "check" as const },
  ];
  const visibleTabs = mode === "demo" ? TABS.filter(value => value !== "待审核") : TABS;
  return <><PageHeading title="我的求助" description="这里同时展示你发布与接取的求助，可按状态查看审核结果与取送进度。" action={canPublishTask(user) ? <Link className="button primary" href={base + "/tasks/new"}><Icon name="plus" />发布一个求助</Link> : undefined} /><div className="stats-row">{stats.map(stat => <div className="stat-card" key={stat.name}><span>{stat.name}</span><strong>{loading ? "—" : stat.value}</strong><Icon name={stat.icon} size={23} /></div>)}</div><div className="my-task-tabs" aria-label="我的求助状态筛选">{visibleTabs.map(value => <button type="button" key={value} className={filter === value ? "active" : ""} aria-pressed={filter === value} onClick={() => setFilter(value)}>{value}</button>)}</div>{loading ? <LoadingCards /> : filtered.length ? <div className="task-grid my-grid">{filtered.map(task => <TaskCard key={task.order_id} task={task} />)}</div> : <EmptyState title={filter === "全部" ? "这里暂时没有求助" : "这个状态下还没有求助"} description={filter === "全部" ? "发布一份小需求，或去大厅接下一份顺路的小忙。" : filter === "已驳回" ? "被驳回的求助会显示审核意见，修改后可重新提交。" : "可以切换其他筛选查看。"} action={<Link href={base + "/tasks"} className="button secondary">去求助大厅看看<Icon name="arrow" size={16} /></Link>} />}</>;
}
