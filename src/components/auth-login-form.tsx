"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { login } from "@/lib/client/auth-api";
import { nextPathForRole } from "@/lib/redirect";
import type { Role } from "@/lib/roles";
import { Icon } from "./icons";
import { PageHeading } from "./ui";
import { AuthAlert, AuthFieldGroup, AuthTextField, errorMessage } from "./auth-form";

/* 登录入口: 停用账号只进入申诉页, 普通用户与开发者进入任务大厅, 审核员与管理员进入管理端。
   登录前被拦截的站内路径优先回跳, 超出角色范围的路径回落到角色首页。作者: XiKeOx */

const ROLE_HOME: Record<string, string> = { user: "/tasks", developer: "/tasks", reviewer: "/admin", admin: "/admin" };


export function LoginForm({ nextPath = "" }: { nextPath?: string }) {
  const router = useRouter();
  const [userId, setUserId] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<{ user_id?: string; password?: string }>({});
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [showRecovery, setShowRecovery] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const found: typeof errors = {};
    if (!userId.trim()) found.user_id = "请填写学号";
    if (!password) found.password = "请填写密码";
    setErrors(found);
    setMessage("");
    if (Object.keys(found).length) return;
    setPending(true);
    try {
      const result = await login(userId.trim(), password);
      const target = result.restricted
        ? "/appeal"
        : result.user.must_change_password
          ? "/password" + (nextPathForRole(nextPath, result.user.role as Role) ? "?next=" + encodeURIComponent(nextPathForRole(nextPath, result.user.role as Role)) : "")
          : nextPathForRole(nextPath, result.user.role as Role) || ROLE_HOME[result.user.role] || "/tasks";
      router.replace(target);
      router.refresh();
    } catch (error) {
      setMessage(errorMessage(error));
      setPending(false);
    }
  }

  return <>
    <div className="login-shortcuts">
      <Link className="button secondary compact" href="/demo"><Icon name="grid" size={16} />演示模式</Link>
      <Link className="button secondary compact" href="/developer/login"><Icon name="shield" size={16} />开发者登录</Link>
    </div>
    <PageHeading title="登录西科牛" description="用学号与密码登录，发布求助或接下顺路的小忙。" />
    <div className="form-layout single">
      <form className="form-card" onSubmit={submit} noValidate>
        <fieldset disabled={pending}>
          <legend>01 / 账号信息</legend>
          <AuthFieldGroup>
            <AuthTextField id="login-user-id" label="学号" name="user_id" autoComplete="username" placeholder="请输入学号" value={userId} onChange={event => { setUserId(event.target.value); setErrors(previous => ({ ...previous, user_id: undefined })); }} error={errors.user_id} hint="学号即登录账号" />
            <AuthTextField id="login-password" label="密码" name="password" type="password" autoComplete="current-password" placeholder="请输入密码" value={password} onChange={event => { setPassword(event.target.value); setErrors(previous => ({ ...previous, password: undefined })); }} error={errors.password} hint="密码区分大小写" />
          </AuthFieldGroup>
        </fieldset>
        <div className="form-submit">
          <AuthAlert>{message}</AuthAlert>
          <button className="button primary submit-button" type="submit" disabled={pending}><Icon name="arrow" size={18} />{pending ? "正在登录…" : "登录"}</button>
          <p className="form-caption"><button className="text-button" type="button" aria-expanded={showRecovery} aria-controls="login-recovery" onClick={() => setShowRecovery(value => !value)}>忘记密码？</button></p>
          {showRecovery && <p className="form-caption" id="login-recovery" role="status">请联系校内管理员核实身份后重置密码，重置后首次登录需要设置新密码。</p>}
          <p className="form-caption">还没有账号？<Link className="text-button" href="/register">注册账号</Link></p>
        </div>
      </form>
    </div>
  </>;
}
