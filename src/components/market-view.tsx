"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { TASK_TYPES, canPublishTask, type TaskType } from "@/lib/tasks";
import { Icon } from "./icons";
import { useTasks } from "./task-provider";
import { TaskCard } from "./task-card";
import { EmptyState, LoadingCards, typeIcon } from "./ui";

function CampusIllustration() {
  return <svg className="campus-illustration" viewBox="0 0 300 190" aria-hidden="true" fill="none"><circle cx="198" cy="93" r="78" fill="#d8e9db" /><circle cx="198" cy="93" r="60" stroke="#8aae97" strokeDasharray="3 7" /><path d="M41 152h228" stroke="#87a694" strokeWidth="2" /><path d="M89 147V83l40-19 40 19v64H89Z" fill="#f9faf1" stroke="#7a9b87" strokeWidth="2" /><path d="m80 84 49-26 49 26" stroke="#174c3d" strokeWidth="4" strokeLinejoin="round" /><path d="M118 149v-29h22v29M100 93h13v13h-13zM145 93h13v13h-13z" fill="#bfd5c4" stroke="#7a9b87" strokeWidth="2" /><path d="M220 149v-39M219 133c-34-5-31-32-12-24-14-30 15-45 24-19 23-5 32 29-11 43Z" fill="#8eb89a" stroke="#557d62" strokeWidth="2" /><path d="M55 142c-5-20 23-34 39-16s43 19 56 4" stroke="#e6aa5c" strokeWidth="3" strokeDasharray="5 6" /><rect x="170" y="39" width="43" height="40" rx="11" fill="#fff9e9" transform="rotate(12 170 39)" /><path d="m180 51 12-4 10 9-1 15-15-3-6-17Z M181 52l10 7 11-3 M191 59l2 11" stroke="#99703c" strokeWidth="1.7" strokeLinejoin="round" /><circle cx="55" cy="105" r="6" fill="#e2b77d" /><path d="m244 48 3-7 3 7 7 3-7 3-3 7-3-7-7-3 7-3Z" fill="#f1c98e" /></svg>;
}

export function MarketView() {
  const { base, tasks, loading, user, refresh, refreshing } = useTasks();
  const [category, setCategory] = useState<TaskType | "全部">("全部");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("latest");
  const market = tasks.filter(task => task.status === "待接单");
  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return tasks.filter(task => task.status === "待接单" && (category === "全部" || task.order_type === category) && [task.title, task.pickup_location, task.delivery_location, task.order_id].some(value => value.toLocaleLowerCase().includes(query))).sort((a, b) => sort === "fee" ? b.fee - a.fee : sort === "deadline" ? Date.parse(a.expect_time) - Date.parse(b.expect_time) : Date.parse(b.created_at) - Date.parse(a.created_at));
  }, [tasks, category, search, sort]);
  return <>
    <div className="market-heading"><div><p className="eyebrow">CAMPUS · TOGETHER</p><h1>任务大厅<span className="heading-dot">.</span></h1><p className="muted">发现校园里的小需求，让每一趟顺路都有意义。新发布的任务审核通过后才会出现在这里。</p></div><Link href={base + "/tasks/new"} className="button primary"><Icon name="plus" size={19} />发布一个任务</Link></div>
    <section className="hero"><div className="hero-copy"><span className="hero-kicker"><span />校园生活，有人搭把手</span><h2>顺路一程，<br />帮个小忙。</h2><p>取个快递，带份晚餐，送一份资料。<br />把忙不过来的小事，交给顺路的同学。</p>{canPublishTask(user) && <Link href={base + "/tasks/new"} className="hero-link">说说你需要什么帮助<Icon name="arrow" size={17} /></Link>}</div><CampusIllustration /><span className="hero-stamp">校内互助<br /><b>JUST A LITTLE HELP</b></span></section>
    <div className="market-layout"><section className="market-main" aria-label="待接单任务">
      <div className="section-heading"><h2>找一单，顺路帮忙<span>{loading ? "—" : market.length}</span></h2><span className="section-caption">仅展示待接单任务</span></div>
      <div className="filter-row"><div className="category-filters" aria-label="任务类型筛选">{(["全部", ...TASK_TYPES] as const).map(type => <button type="button" key={type} className={`filter-chip ${category === type ? "active" : ""}`} onClick={() => setCategory(type)} aria-pressed={category === type}>{type !== "全部" && <Icon name={typeIcon[type]} size={15} />}{type === "全部" ? "全部任务" : type}</button>)}</div><label className="sort-control"><span className="sr-only">任务排序</span><select value={sort} onChange={event => setSort(event.target.value)}><option value="latest">最新发布</option><option value="deadline">最早送达</option><option value="fee">跑腿费最高</option></select></label></div>
      <div className="search-box"><Icon name="search" size={19} /><label className="sr-only" htmlFor="task-search">搜索任务、地点或编号</label><input id="task-search" value={search} onChange={event => setSearch(event.target.value)} placeholder="搜索任务、取送地点或编号" autoComplete="off" />{search && <button className="icon-button" type="button" aria-label="清空搜索" onClick={() => setSearch("")}><Icon name="close" size={16} /></button>}</div>
      <p className="results-count" role="status">{loading ? "正在寻找校园里的小需求…" : `找到 ${filtered.length} 个任务`}</p>
      {loading ? <LoadingCards /> : filtered.length ? <div className="task-grid">{filtered.map(task => <TaskCard key={task.order_id} task={task} />)}</div> : <EmptyState title={search || category !== "全部" ? "暂时没有匹配的任务" : "现在还没有待接单任务"} description="换个关键词或类型看看，也可以稍后再来。" icon="search" action={<button className="button secondary" type="button" disabled={refreshing} onClick={() => { setSearch(""); setCategory("全部"); void refresh(); }}>清除筛选并刷新</button>} />}
    </section><aside className="market-aside"><div className="how-it-works"><span className="mini-label">HOW IT WORKS</span><h2>一份小忙，<br />三步搞定。</h2>{[{ n: "01", title: "找到顺路的任务", body: "看看取送地点和时间，挑选适合自己的一单。" }, { n: "02", title: "接单并更新进度", body: "按约定完成取送，送达后提交凭证照片。" }, { n: "03", title: "发布者确认完成", body: "核对物品与凭证，跑腿费线下当面结算。" }].map(step => <div className="how-step" key={step.n}><span>{step.n}</span><div><h3>{step.title}</h3><p>{step.body}</p></div></div>)}</div><div className="safety-note"><Icon name="shield" size={23} /><h3>让互助多一份安心</h3><p>仅限校内取送，不运送贵重或违禁物品。请勿在公开信息中填写取件码、手机号等隐私内容。</p><span>平台不提供在线支付</span></div></aside></div>
  </>;
}
