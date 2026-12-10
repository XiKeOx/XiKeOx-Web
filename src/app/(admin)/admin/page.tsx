import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Icon, type IconName } from "@/components/icons";
import { ROLE_LABELS } from "@/lib/roles";
import { currentUser } from "@/lib/server/auth";
import { loadAdminOverview } from "@/lib/server/users-service";

export const metadata: Metadata = { title: "管理端工作台" };

/* 管理端首页: 按角色展示可进入的入口与职责范围内的积压与趋势, 不出现发布与接单入口。作者: XiKeOx */

/* 等待时长按分钟向下取整, 超过一天折算为天与小时, 便于判断积压严重程度 */
function waitText(minutes: number): string {
  if (minutes <= 0) return "不足 1 分钟";
  if (minutes < 60) return minutes + " 分钟";
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + " 小时";
  const days = Math.floor(hours / 24);
  return days + " 天 " + (hours % 24) + " 小时";
}

export default async function AdminHomePage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.role === "user") redirect("/tasks");
  if (user.must_change_password) redirect("/password");
  if (user.status !== "active") return null;
  const overview = await loadAdminOverview(user);
  const stats: { label: string; value: number; icon: IconName }[] = [];
  if (overview.users) {
    stats.push({ label: "账号总数", value: overview.users.total, icon: "person" });
    stats.push({ label: "已停用账号", value: overview.users.disabled, icon: "shield" });
  }
  stats.push({ label: "待审核任务", value: overview.tasks.pending_review, icon: "check" });
  stats.push({ label: "待处理工单", value: overview.tickets.open, icon: "file" });
  stats.push({ label: "近七天新增任务", value: overview.tasks.created_7d, icon: "box" });
  stats.push({ label: "近七天完成任务", value: overview.tasks.completed_7d, icon: "check" });
  stats.push({ label: "近七天工单解决", value: overview.tickets.resolved_7d, icon: "send" });
  if (overview.audit) stats.push({ label: "审计记录", value: overview.audit.total, icon: "shield" });
  const maxTrend = Math.max(1, ...overview.trend.map(point => Math.max(point.tasks, point.tickets)));
  return <div className="admin-stack">
    <div className="page-heading">
      <div><h1>管理端工作台</h1></div>
      <span className={`admin-role-badge role-${user.role}`}>{ROLE_LABELS[user.role]}</span>
    </div>
    <div className="stats-row">{stats.map(stat => <div className="stat-card" key={stat.label}><span>{stat.label}</span><strong>{stat.value}</strong><Icon name={stat.icon} size={23} /></div>)}</div>

    <section className="admin-trend-grid">
      <div className="admin-trend-card">
        <div className="section-heading"><h2>近 7 天新增</h2><span className="section-caption">按 Asia/Shanghai 自然日统计</span></div>
        <div className="admin-trend-chart" role="img" aria-label={"近 7 天任务与工单新增: " + overview.trend.map(point => point.label + " 任务 " + point.tasks + " 条, 工单 " + point.tickets + " 条").join("; ")}>
          {overview.trend.map(point => <div className="admin-trend-col" key={point.day}>
            <span className="admin-trend-values">{point.tasks} / {point.tickets}</span>
            <span className="admin-trend-bars">
              <span className="admin-trend-bar tasks" style={{ height: Math.max(3, Math.round((point.tasks / maxTrend) * 100)) + "%" }} />
              <span className="admin-trend-bar tickets" style={{ height: Math.max(3, Math.round((point.tickets / maxTrend) * 100)) + "%" }} />
            </span>
            <span className="admin-trend-label">{point.label}</span>
          </div>)}
        </div>
        <p className="admin-trend-legend"><span className="dot tasks" />任务 <span className="dot tickets" />工单</p>
      </div>
      <div className="admin-trend-card">
        <div className="section-heading"><h2>积压与响应</h2></div>
        <dl className="admin-aging">
          <div><dt>待审核任务</dt><dd>{overview.tasks.pending_review} 条{overview.tasks.oldest_pending_minutes !== null && <small>最久等待 {waitText(overview.tasks.oldest_pending_minutes)}</small>}</dd></div>
          <div><dt>待受理工单</dt><dd>{overview.tickets.pending_accept} 条{overview.tickets.oldest_accept_minutes !== null && <small>最久等待 {waitText(overview.tickets.oldest_accept_minutes)}</small>}</dd></div>
          <div><dt>处理中工单</dt><dd>{overview.tickets.in_progress} 条<small>待补充 {overview.tickets.need_info} 条</small></dd></div>
          <div><dt>近七天互评</dt><dd>{overview.reviews_7d} 条</dd></div>
        </dl>
        {overview.tickets.by_type.length > 0 && <div className="admin-type-chips" aria-label="工单类型分布">
          {overview.tickets.by_type.map(item => <span key={item.type} className={"admin-type-chip" + (item.open > 0 ? " active" : "")}>
            {item.label}<b>{item.open}</b><small>/ {item.total}</small>
          </span>)}
        </div>}
      </div>
    </section>

  </div>;
}
