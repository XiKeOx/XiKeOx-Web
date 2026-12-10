"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { AccountCredential } from "@/components/account-credential";
import { AdminApiError, adminRequest } from "@/components/admin-shell";
import { Icon } from "@/components/icons";
import { PageHeading } from "@/components/ui";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/lib/client/auth-api";
import { generatePassword } from "@/lib/client/password";
import { ROLE_LABELS, type Role } from "@/lib/roles";
import type { TemporaryCredential } from "@/lib/server/users-service";

const ROLES: Role[] = ["user", "reviewer", "admin"];

function messageOf(error: unknown): string {
  if (error instanceof AdminApiError) return error.message;
  return error instanceof Error ? error.message : "创建失败, 请稍后重试";
}

export function CreateUserView() {
  const [userId, setUserId] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [role, setRole] = useState<Role>("user");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<{ user_id?: string; display_name?: string; password?: string }>({});
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [credential, setCredential] = useState<{ userId: string; password: string } | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const next: typeof errors = {};
    if (!userId.trim()) next.user_id = "请填写学号";
    if (!displayName.trim()) next.display_name = "请填写昵称";
    if (!password) next.password = "请设置初始密码或点击随机生成";
    else if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
      next.password = "密码须为" + PASSWORD_MIN_LENGTH + "到" + PASSWORD_MAX_LENGTH + "位";
    }
    setErrors(next);
    setMessage("");
    if (Object.keys(next).length) return;
    setPending(true);
    try {
      const data = await adminRequest<TemporaryCredential>("/api/dev/users", {
        method: "POST",
        body: JSON.stringify({ user_id: userId.trim(), display_name: displayName.trim(), role, password }),
      });
      setCredential({ userId: data.user.user_id, password: data.temporary_password });
    } catch (error) {
      setMessage(messageOf(error));
    } finally {
      setPending(false);
    }
  }

  if (credential) {
    return <div className="admin-stack">
      <PageHeading title="账号已创建" description="账号和初始密码只显示这一次。" action={<Link className="button secondary" href="/admin/users"><Icon name="back" size={16} />返回账号列表</Link>} />
      <AccountCredential userId={credential.userId} password={credential.password} />
    </div>;
  }

  return <div className="admin-stack">
    <PageHeading title="创建账号" description="设置身份与初始密码; 账号首次登录后仍需修改密码。" action={<Link className="button secondary" href="/admin/users"><Icon name="back" size={16} />返回账号列表</Link>} />
    <section className="admin-panel">
      <form onSubmit={event => void submit(event)} noValidate>
        <div className="admin-form-grid">
          <label className="admin-field">学号
            <input value={userId} maxLength={32} autoComplete="off" placeholder="4到32位字母, 数字, 下划线或连字符" aria-invalid={!!errors.user_id} aria-describedby={errors.user_id ? "create-user-id-error" : undefined} onChange={event => { setUserId(event.target.value); setErrors(previous => ({ ...previous, user_id: undefined })); }} />
            {errors.user_id && <span className="field-error" id="create-user-id-error">{errors.user_id}</span>}
          </label>
          <label className="admin-field">昵称
            <input value={displayName} maxLength={20} autoComplete="off" placeholder="1到20字" aria-invalid={!!errors.display_name} aria-describedby={errors.display_name ? "create-display-name-error" : undefined} onChange={event => { setDisplayName(event.target.value); setErrors(previous => ({ ...previous, display_name: undefined })); }} />
            {errors.display_name && <span className="field-error" id="create-display-name-error">{errors.display_name}</span>}
          </label>
          <label className="admin-field">角色
            <select value={role} onChange={event => setRole(event.target.value as Role)}>{ROLES.map(value => <option key={value} value={value}>{ROLE_LABELS[value]}</option>)}</select>
          </label>
          <label className="admin-field">初始密码
            <span className="admin-password-row">
              <input type={showPassword ? "text" : "password"} value={password} maxLength={PASSWORD_MAX_LENGTH} autoComplete="off" spellCheck={false} aria-invalid={!!errors.password} aria-describedby={errors.password ? "create-password-error" : "create-password-hint"} onChange={event => { setPassword(event.target.value); setErrors(previous => ({ ...previous, password: undefined })); }} />
              <button type="button" className="text-button" onClick={() => setShowPassword(value => !value)}>{showPassword ? "隐藏" : "显示"}</button>
              <button type="button" className="button secondary compact" onClick={() => setPassword(generatePassword())}>随机生成</button>
            </span>
            <span id="create-password-hint" className="field-hint">点击随机生成或手动输入; 明文创建后只显示一次。</span>
            {errors.password && <span className="field-error" id="create-password-error">{errors.password}</span>}
          </label>
        </div>
        <div className="admin-form-actions">
          <button type="submit" className="button primary" disabled={pending}>{pending ? "正在创建" : "创建账号"}</button>
          <Link className="button secondary" href="/admin/users">取消</Link>
        </div>
        {message && <p className="field-error" role="alert">{message}</p>}
      </form>
    </section>
  </div>;
}
