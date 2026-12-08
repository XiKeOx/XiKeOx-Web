import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Icon, type IconName } from "@/components/icons";
import { ROLE_LABELS, type Role } from "@/lib/roles";
import { currentUser } from "@/lib/server/auth";
import { loadAdminOverview } from "@/lib/server/users-service";

export const metadata: Metadata = { title: "管理端工作台" };

/* 管理端首页: 按角色展示可进入的入口与职责范围内的积压与趋势, 不出现发布与接单入口。作者: XiKeOx */

type AdminEntry = { href: string; title: string; description: string; icon: IconName; roles: Role[] };

const REVIEWER_PLUS: Role[] = ["reviewer", "admin", "developer"];
const ADMIN_PLUS: Role[] = ["admin", "developer"];

const ENTRIES: AdminEntry[] = [
  { href: "/admin/review", title: "审核工作台", description: "处理待审核任务与违规内容, 管理员可代审。", icon: "check", roles: REVIEWER_PLUS },
  { href: "/admin/tickets", title: "工单中心", description: "受理举报, 任务争议, 账号申诉与系统反馈。", icon: "send", roles: REVIEWER_PLUS },
  { href: "/admin/users", title: "账号管理", description: "检索账号, 调整角色与状态, 重置口令与强制下线。", icon: "person", roles: ADMIN_PLUS },
  { href: "/admin/tasks", title: "任务管理", description: "查看全量任务, 强制取消与软删除并填写原因。", icon: "box", roles: ADMIN_PLUS },
  { href: "/admin/audit", title: "审计日志", description: "按时间, 操作者与动作检索管理动作留痕。", icon: "shield", roles: ADMIN_PLUS },
  { href: "/admin/logs", title: "分级日志", description: "按身份层级查看系统日志与导出可见层级。", icon: "file", roles: REVIEWER_PLUS },
  { href: "/admin/system", title: "系统运维", description: "健康检查, 运行指标与功能开关。", icon: "info", roles: ["developer"] },
];

const ROLE_HINT: Record<Role, string> = {
  user: "普通用户不能进入管理端。",
  reviewer: "审核员负责任务审核与内容类工单处置, 不能访问账号管理。",
  admin: "管理员负责账号与任务治理, 可查看审计日志。",
  developer: "开发者拥有全部管理能力, 开发者账号只能通过运维通道维护。",
};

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
  const entries = ENTRIES.filter(entry => entry.roles.includes(user.role));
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
      <div><p className="eyebrow">ADMIN WORKSPACE</p><h1>管理端工作台</h1><p className="muted">当前身份: {ROLE_LABELS[user.role]}。{ROLE_HINT[user.role]}</p></div>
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
        <div className="section-heading"><h2>积压与响应</h2><span className="section-caption">越久未处理越需要优先介入</span></div>
        <dl className="admin-aging">
          <div><dt>待审核任务</dt><dd>{overview.tasks.pending_review} 条{overview.tasks.oldest_pending_minutes !== null && <small>最久等待 {waitText(overview.tasks.oldest_pending_minutes)}</small>}</dd></div>
          <div><dt>待受理工单</dt><dd>{overview.tickets.pending_accept} 条{overview.tickets.oldest_accept_minutes !== null && <small>最久等待 {waitText(overview.tickets.oldest_accept_minutes)}</small>}</dd></div>
          <div><dt>处理中工单</dt><dd>{overview.tickets.in_progress} 条<small>待补充 {overview.tickets.need_info} 条</small></dd></div>
          <div><dt>近七天互评</dt><dd>{overview.reviews_7d} 条<small>完成一次任务双方各评一次</small></dd></div>
        </dl>
        {overview.tickets.by_type.length > 0 && <div className="admin-type-chips" aria-label="工单类型分布">
          {overview.tickets.by_type.map(item => <span key={item.type} className={"admin-type-chip" + (item.open > 0 ? " active" : "")}>
            {item.label}<b>{item.open}</b><small>/ {item.total}</small>
          </span>)}
        </div>}
      </div>
    </section>

    <section>
      <div className="section-heading"><h2>可进入的管理入口</h2><span className="section-caption">仅展示当前角色可用的入口</span></div>
      <div className="admin-entry-grid">{entries.map(entry => <Link key={entry.href} href={entry.href} className="admin-entry"><span className="admin-entry-icon"><Icon name={entry.icon} size={21} /></span><h2>{entry.title}</h2><p>{entry.description}</p><span className="admin-entry-meta">进入<Icon name="arrow" size={15} /></span></Link>)}</div>
    </section>
    <p className="admin-hint">管理端不提供发布与接单入口; 角色或状态变更后, 该账号的全部登录会话会被立即清除, 需重新登录。</p>
  </div>;
}
