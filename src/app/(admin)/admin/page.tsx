import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Icon, type IconName } from "@/components/icons";
import { ROLE_LABELS, type Role } from "@/lib/roles";
import { currentUser } from "@/lib/server/auth";
import { loadAdminOverview } from "@/lib/server/users-service";

export const metadata: Metadata = { title: "管理端工作台" };

/* 管理端首页: 按角色展示可进入的入口与职责范围内的简要统计, 不出现发布与接单入口。作者: XiKeOx */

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
  if (overview.audit) stats.push({ label: "审计记录", value: overview.audit.total, icon: "shield" });
  return <div className="admin-stack">
    <div className="page-heading">
      <div><p className="eyebrow">ADMIN WORKSPACE</p><h1>管理端工作台</h1><p className="muted">当前身份: {ROLE_LABELS[user.role]}。{ROLE_HINT[user.role]}</p></div>
      <span className={`admin-role-badge role-${user.role}`}>{ROLE_LABELS[user.role]}</span>
    </div>
    <div className="stats-row">{stats.map(stat => <div className="stat-card" key={stat.label}><span>{stat.label}</span><strong>{stat.value}</strong><Icon name={stat.icon} size={23} /></div>)}</div>
    <section>
      <div className="section-heading"><h2>可进入的管理入口</h2><span className="section-caption">仅展示当前角色可用的入口</span></div>
      <div className="admin-entry-grid">{entries.map(entry => <Link key={entry.href} href={entry.href} className="admin-entry"><span className="admin-entry-icon"><Icon name={entry.icon} size={21} /></span><h2>{entry.title}</h2><p>{entry.description}</p><span className="admin-entry-meta">进入<Icon name="arrow" size={15} /></span></Link>)}</div>
    </section>
    <p className="admin-hint">管理端不提供发布与接单入口; 角色或状态变更后, 该账号的全部登录会话会被立即清除, 需重新登录。</p>
  </div>;
}
