"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AdminApiError, AdminNotice, adminRequest, type AdminNoticeState } from "@/components/admin-shell";
import { Icon } from "@/components/icons";
import { ConfirmButton } from "@/components/ui";
import { ROLES, ROLE_LABELS, type Role } from "@/lib/roles";
import { formatDate, type User } from "@/lib/tasks";
import type { ManagedUser, TemporaryCredential, UserListResult } from "@/lib/server/users-service";

/* 账号管理视图: 列表筛选, 角色与状态调整, 密码重置与强制下线。
   页面只负责展示与二次确认, 目标范围与本人保护全部由服务端判定。作者: XiKeOx */

const PAGE_SIZE = 10;
const ASSIGNABLE_ROLES: Role[] = ["user", "reviewer", "admin"];

type Credential = { user_id: string; password: string };

function describeError(error: unknown): string {
  if (error instanceof AdminApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "操作未完成, 请稍后重试";
}

export function UsersView({ actor }: { actor: User }) {
  const [rows, setRows] = useState<ManagedUser[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState("");
  const [appliedKeyword, setAppliedKeyword] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState<AdminNoticeState>(null);
  const [busy, setBusy] = useState("");
  const [draftRoles, setDraftRoles] = useState<Record<string, Role>>({});
  const [credential, setCredential] = useState<Credential | null>(null);
  const [createForm, setCreateForm] = useState<{ user_id: string; display_name: string; role: Role }>({ user_id: "", display_name: "", role: "user" });
  const [createErrors, setCreateErrors] = useState<{ user_id?: string; display_name?: string }>({});
  const [creating, setCreating] = useState(false);
  const requestId = useRef(0);
  const isDeveloper = actor.role === "developer";
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setLoadError("");
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
      if (roleFilter) params.set("role", roleFilter);
      if (statusFilter) params.set("status", statusFilter);
      if (appliedKeyword) params.set("keyword", appliedKeyword);
      const data = await adminRequest<UserListResult>("/api/admin/users?" + params.toString());
      if (id !== requestId.current) return;
      setRows(data.items);
      setTotal(data.total);
      setDraftRoles({});
    } catch (error) {
      if (id !== requestId.current) return;
      setRows([]);
      setTotal(0);
      setLoadError(describeError(error));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [page, roleFilter, statusFilter, appliedKeyword]);

  useEffect(() => { void load(); }, [load]);

  function manageable(row: ManagedUser): boolean {
    if (row.user_id === actor.user_id) return false;
    return isDeveloper ? row.role !== "developer" : row.role === "user" || row.role === "reviewer";
  }

  function assignableRoles(): Role[] {
    return isDeveloper ? ASSIGNABLE_ROLES : (["user", "reviewer"] as Role[]);
  }

  function updatePath(row: ManagedUser): string {
    return (isDeveloper ? "/api/dev/users/" : "/api/admin/users/") + encodeURIComponent(row.user_id);
  }

  async function applyRole(row: ManagedUser): Promise<void> {
    const nextRole = draftRoles[row.user_id];
    if (!nextRole || nextRole === row.role) return;
    setBusy("role:" + row.user_id);
    try {
      await adminRequest<ManagedUser>(updatePath(row), { method: "PATCH", body: JSON.stringify({ role: nextRole }) });
      setNotice({ message: "已将 " + row.display_name + " 调整为" + ROLE_LABELS[nextRole] + ", 该账号的全部登录会话已清除", kind: "success" });
      await load();
    } catch (error) {
      setNotice({ message: describeError(error), kind: "error" });
    } finally {
      setBusy("");
    }
  }

  async function toggleStatus(row: ManagedUser): Promise<void> {
    const nextStatus = row.status === "active" ? "disabled" : "active";
    setBusy("status:" + row.user_id);
    try {
      await adminRequest<ManagedUser>(updatePath(row), { method: "PATCH", body: JSON.stringify({ status: nextStatus }) });
      setNotice({ message: (nextStatus === "disabled" ? "已停用 " : "已启用 ") + row.display_name + " 的账号, 该账号的全部登录会话已清除", kind: "success" });
      await load();
    } catch (error) {
      setNotice({ message: describeError(error), kind: "error" });
    } finally {
      setBusy("");
    }
  }

  async function resetPassword(row: ManagedUser): Promise<void> {
    setBusy("reset:" + row.user_id);
    try {
      const data = await adminRequest<TemporaryCredential>(updatePath(row) + "/reset-password", { method: "POST" });
      setCredential({ user_id: data.user.user_id, password: data.temporary_password });
      setNotice({ message: "已重置 " + row.display_name + " 的密码, 该账号需重新登录并立即改密", kind: "success" });
      await load();
    } catch (error) {
      setNotice({ message: describeError(error), kind: "error" });
    } finally {
      setBusy("");
    }
  }

  async function revokeSessions(row: ManagedUser): Promise<void> {
    setBusy("revoke:" + row.user_id);
    try {
      const data = await adminRequest<{ removed: number }>(updatePath(row) + "/revoke-sessions", { method: "POST" });
      setNotice({ message: "已强制 " + row.display_name + " 下线, 清除 " + data.removed + " 个登录会话", kind: "success" });
      await load();
    } catch (error) {
      setNotice({ message: describeError(error), kind: "error" });
    } finally {
      setBusy("");
    }
  }

  async function submitCreate(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const fieldErrors: { user_id?: string; display_name?: string } = {};
    if (!createForm.user_id.trim()) fieldErrors.user_id = "请填写学号";
    if (!createForm.display_name.trim()) fieldErrors.display_name = "请填写昵称";
    setCreateErrors(fieldErrors);
    if (Object.keys(fieldErrors).length) return;
    setCreating(true);
    try {
      const data = await adminRequest<TemporaryCredential>("/api/dev/users", { method: "POST", body: JSON.stringify(createForm) });
      setCredential({ user_id: data.user.user_id, password: data.temporary_password });
      setNotice({ message: "已创建账号 " + data.user.user_id + ", 请转交临时密码", kind: "success" });
      setCreateForm({ user_id: "", display_name: "", role: "user" });
      setCreateErrors({});
      if (page !== 1) setPage(1); else await load();
    } catch (error) {
      setNotice({ message: describeError(error), kind: "error" });
    } finally {
      setCreating(false);
    }
  }

  async function copyCredential(): Promise<void> {
    if (!credential) return;
    try {
      await navigator.clipboard.writeText(credential.password);
      setNotice({ message: "临时密码已复制到剪贴板", kind: "success" });
    } catch {
      setNotice({ message: "复制失败, 请手动选择密码文本后转交", kind: "error" });
    }
  }

  return <div className="admin-stack">
    <div className="page-heading">
      <div><h1>账号管理</h1><p className="muted">管理员可调整普通用户与审核员; 开发者可创建账号并调整管理员。所有写操作写入审计。</p></div>
      <span className={`admin-role-badge role-${actor.role}`}>{ROLE_LABELS[actor.role]}</span>
    </div>

    {credential && <div className="admin-secret"><Icon name="info" size={18} /><span>账号 <strong>{credential.user_id}</strong> 的临时密码:</span><code>{credential.password}</code><button type="button" className="text-button" onClick={() => void copyCredential()}>复制</button><button type="button" className="icon-button" aria-label="关闭临时密码提示" onClick={() => setCredential(null)}><Icon name="close" size={16} /></button><p>临时密码仅显示一次, 请通过安全渠道转交; 该账号首次登录必须先修改密码。</p></div>}

    {isDeveloper ? <section className="admin-panel">
      <div className="admin-panel-head"><div><h2>创建账号</h2><p>角色可选普通用户、审核员或管理员。</p></div></div>
      <form onSubmit={event => void submitCreate(event)}>
        <div className="admin-form-grid">
          <label className="admin-field">学号<input value={createForm.user_id} maxLength={32} autoComplete="off" placeholder="4到32位字母, 数字, 下划线或连字符" aria-invalid={!!createErrors.user_id} aria-describedby={createErrors.user_id ? "create-user-id-error" : undefined} onChange={event => { setCreateForm(prev => ({ ...prev, user_id: event.target.value })); setCreateErrors(prev => ({ ...prev, user_id: undefined })); }} />{createErrors.user_id && <span className="field-error" id="create-user-id-error">{createErrors.user_id}</span>}</label>
          <label className="admin-field">昵称<input value={createForm.display_name} maxLength={20} autoComplete="off" placeholder="1到20字" aria-invalid={!!createErrors.display_name} aria-describedby={createErrors.display_name ? "create-display-name-error" : undefined} onChange={event => { setCreateForm(prev => ({ ...prev, display_name: event.target.value })); setCreateErrors(prev => ({ ...prev, display_name: undefined })); }} />{createErrors.display_name && <span className="field-error" id="create-display-name-error">{createErrors.display_name}</span>}</label>
          <label className="admin-field">角色<select value={createForm.role} onChange={event => setCreateForm(prev => ({ ...prev, role: event.target.value as Role }))}>{ASSIGNABLE_ROLES.map(role => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}</select></label>
          <div className="admin-form-actions"><button type="submit" className="button primary" disabled={creating}>{creating ? "正在创建" : "创建账号"}</button></div>
        </div>
      </form>
    </section> : <p className="admin-hint">创建账号与管理员角色调整需要开发者身份。</p>}

    <section className="admin-panel">
      <div className="admin-panel-head"><div><h2>账号列表</h2><p>按学号或昵称检索, 支持角色与状态筛选; 共 {total} 个账号。</p></div></div>
      <div className="admin-toolbar">
        <label className="admin-field wide">关键字<input value={keyword} maxLength={40} placeholder="学号或昵称" onChange={event => setKeyword(event.target.value)} onKeyDown={event => { if (event.key === "Enter") { setPage(1); setAppliedKeyword(keyword.trim()); } }} /></label>
        <label className="admin-field">角色<select value={roleFilter} onChange={event => { setPage(1); setRoleFilter(event.target.value); }}><option value="">全部角色</option>{ROLES.map(role => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}</select></label>
        <label className="admin-field">状态<select value={statusFilter} onChange={event => { setPage(1); setStatusFilter(event.target.value); }}><option value="">全部状态</option><option value="active">正常</option><option value="disabled">已停用</option></select></label>
        <button type="button" className="button primary" onClick={() => { setPage(1); setAppliedKeyword(keyword.trim()); }}>查询</button>
        <button type="button" className="button secondary" onClick={() => { setKeyword(""); setAppliedKeyword(""); setRoleFilter(""); setStatusFilter(""); setPage(1); }}>重置</button>
      </div>
      {loadError ? <div className="admin-error"><Icon name="info" size={17} /><span>{loadError}</span><button type="button" className="text-button" onClick={() => void load()}>重试</button></div>
        : <div className="admin-table-wrap"><table className="admin-table">
        <thead><tr><th scope="col">学号</th><th scope="col">昵称</th><th scope="col">角色</th><th scope="col">状态</th><th scope="col">认证</th><th scope="col">创建时间</th><th scope="col">会话</th><th scope="col">操作</th></tr></thead>
        <tbody>
          {loading ? <tr><td colSpan={8} className="admin-empty">正在加载账号列表</td></tr>
            : rows.length === 0 ? <tr><td colSpan={8} className={"admin-empty" + (appliedKeyword || roleFilter || statusFilter ? " empty" : "")}>没有符合条件的账号, 可调整筛选或关键字后重试</td></tr>
            : rows.map(row => {
              const allowed = manageable(row);
              const nextRole = draftRoles[row.user_id] ?? row.role;
              return <tr key={row.user_id}>
                <td><span className="admin-id">{row.user_id}</span>{row.must_change_password && <span className="admin-sub">待首次改密</span>}</td>
                <td>{row.display_name}</td>
                <td>{allowed ? <select aria-label={"调整 " + row.display_name + " 的角色"} value={nextRole} disabled={!!busy} onChange={event => setDraftRoles(prev => ({ ...prev, [row.user_id]: event.target.value as Role }))}>{assignableRoles().map(role => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}</select> : <span className="admin-badge muted">{ROLE_LABELS[row.role]}</span>}</td>
                <td>{row.status === "active" ? <span className="admin-badge ok">正常</span> : <span className="admin-badge warn">已停用</span>}</td>
                <td>{row.verified ? <span className="admin-badge ok">已认证</span> : <span className="admin-badge muted">未认证</span>}</td>
                <td>{formatDate(row.created_at)}</td>
                <td>{row.session_count > 0 ? row.session_count : <span className="muted">无</span>}</td>
                <td><div className="admin-actions">
                  {allowed && nextRole !== row.role && <><ConfirmButton className="button compact primary" confirmText="确认调整角色" disabled={!!busy} onConfirm={() => void applyRole(row)}>确认调整角色</ConfirmButton><button type="button" className="text-button" onClick={() => setDraftRoles(prev => { const next = { ...prev }; delete next[row.user_id]; return next; })}>取消</button></>}
                  <ConfirmButton className="button compact secondary" confirmText="确认禁用" disabled={!allowed || !!busy} onConfirm={() => void toggleStatus(row)}>{row.status === "active" ? "禁用" : "启用"}</ConfirmButton>
                  <ConfirmButton className="button compact secondary" confirmText="确认重置密码" disabled={!allowed || !!busy} onConfirm={() => void resetPassword(row)}>重置密码</ConfirmButton>
                  <ConfirmButton className="button compact secondary" confirmText="确认强制下线" disabled={!allowed || !!busy} onConfirm={() => void revokeSessions(row)}>强制下线</ConfirmButton>
                  {!allowed && <span className="admin-sub">{row.user_id === actor.user_id ? "本人账号" : "仅开发者可操作"}</span>}
                </div></td>
              </tr>;
            })}
        </tbody>
      </table></div>}
      <div className="admin-pagination">
        <span>共 {total} 条 · 第 {page} / {totalPages} 页</span>
        <div className="admin-pagination-actions">
          <button type="button" className="button compact secondary" disabled={page <= 1 || loading} onClick={() => setPage(previous => Math.max(1, previous - 1))}>上一页</button>
          <button type="button" className="button compact secondary" disabled={page >= totalPages || loading} onClick={() => setPage(previous => Math.min(totalPages, previous + 1))}>下一页</button>
        </div>
      </div>
    </section>
    <AdminNotice notice={notice} onClose={() => setNotice(null)} />
  </div>;
}
