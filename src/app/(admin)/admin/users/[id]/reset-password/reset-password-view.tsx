"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { AccountCredential } from "@/components/account-credential";
import { AdminApiError, adminRequest } from "@/components/admin-shell";
import { Icon } from "@/components/icons";
import { PageHeading } from "@/components/ui";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/lib/client/auth-api";
import { generatePassword } from "@/lib/client/password";
import type { TemporaryCredential } from "@/lib/server/users-service";

function messageOf(error: unknown): string {
  if (error instanceof AdminApiError) return error.message;
  return error instanceof Error ? error.message : "重置失败, 请稍后重试";
}

export function ResetPasswordView({ userId, displayName }: { userId: string; displayName?: string }) {
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [credential, setCredential] = useState<{ userId: string; password: string } | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (!password) {
      setError("请设置新密码或点击随机生成");
      return;
    }
    if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
      setError("密码须为" + PASSWORD_MIN_LENGTH + "到" + PASSWORD_MAX_LENGTH + "位");
      return;
    }
    setError("");
    setMessage("");
    setPending(true);
    try {
      const data = await adminRequest<TemporaryCredential>("/api/admin/users/" + encodeURIComponent(userId) + "/reset-password", {
        method: "POST",
        body: JSON.stringify({ password }),
      });
      setCredential({ userId: data.user.user_id, password: data.temporary_password });
    } catch (err) {
      setMessage(messageOf(err));
    } finally {
      setPending(false);
    }
  }

  if (credential) {
    return <div className="admin-stack">
      <PageHeading title="密码已重置" description="新密码只显示这一次。" action={<Link className="button secondary" href="/admin/users"><Icon name="back" size={16} />返回账号列表</Link>} />
      <AccountCredential userId={credential.userId} password={credential.password} label="新密码" />
    </div>;
  }

  return <div className="admin-stack">
    <PageHeading title="重置密码" description={"账号 " + (displayName ? displayName + " (" + userId + ")" : userId) + " 的新密码由本页生成或指定。"} action={<Link className="button secondary" href="/admin/users"><Icon name="back" size={16} />返回账号列表</Link>} />
    <section className="admin-panel">
      <form onSubmit={event => void submit(event)} noValidate>
        <div className="admin-form-grid">
          <label className="admin-field">新密码
            <span className="admin-password-row">
              <input type={showPassword ? "text" : "password"} value={password} maxLength={PASSWORD_MAX_LENGTH} autoComplete="off" spellCheck={false} aria-invalid={!!error} aria-describedby={error ? "reset-password-error" : "reset-password-hint"} onChange={event => { setPassword(event.target.value); setError(""); }} />
              <button type="button" className="text-button" onClick={() => setShowPassword(value => !value)}>{showPassword ? "隐藏" : "显示"}</button>
              <button type="button" className="button secondary compact" onClick={() => setPassword(generatePassword())}>随机生成</button>
            </span>
            <span id="reset-password-hint" className="field-hint">点击随机生成或手动输入; 明文只显示一次。</span>
            {error && <span className="field-error" id="reset-password-error">{error}</span>}
          </label>
        </div>
        <div className="admin-form-actions">
          <button type="submit" className="button primary" disabled={pending}>{pending ? "正在重置" : "重置密码"}</button>
          <Link className="button secondary" href="/admin/users">取消</Link>
        </div>
        {message && <p className="field-error" role="alert">{message}</p>}
      </form>
    </section>
  </div>;
}
