"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { AdminApiError, AdminNotice, adminRequest, type AdminNoticeState } from "@/components/admin-shell";
import { Icon } from "@/components/icons";
import { ConfirmButton } from "@/components/ui";
import { ROLES, ROLE_LABELS, type Role } from "@/lib/roles";
import { formatDate, type User } from "@/lib/tasks";
import type { ManagedUser, UserListResult } from "@/lib/server/users-service";

/* 账号管理视图: 列表筛选, 角色与状态调整, 密码重置与强制下线。
   页面只负责展示与二次确认, 目标范围与本人保护全部由服务端判定。作者: XiKeOx */

const PAGE_SIZE = 10;
const ASSIGNABLE_ROLES: Role[] = ["user", "reviewer", "admin"];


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


  async function revokeSessions(row: ManagedUser): Promise<void> {
    setBusy("revoke:" + row.user_id);
    try {
      const data = await adminRequest<{ removed: number }>("/api/admin/users/" + encodeURIComponent(row.user_id) + "/revoke-sessions", { method: "POST" });
      setNotice({ message: "已强制 " + row.display_name + " 下线, 清除 " + data.removed + " 个登录会话", kind: "success" });
      await load();
    } catch (error) {
      setNotice({ message: describeError(error), kind: "error" });
    } finally {
      setBusy("");
    }
  }


  return <div className="admin-stack">
    <div className="page-heading">
      <div><h1>账号管理</h1><p className="muted">管理员可调整普通用户与审核员; 开发者可创建账号并调整管理员。所有写操作写入审计。</p></div>
      <div className="admin-heading-actions">
        {isDeveloper && <Link className="button primary" href="/admin/users/new"><Icon name="plus" size={18} />创建账号</Link>}
        <span className={`admin-role-badge role-${actor.role}`}>{ROLE_LABELS[actor.role]}</span>
      </div>
    </div>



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
                  {allowed && <Link className="button compact secondary" href={"/admin/users/" + encodeURIComponent(row.user_id) + "/reset-password?name=" + encodeURIComponent(row.display_name)}>重置密码</Link>}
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
