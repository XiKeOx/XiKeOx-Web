"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Icon } from "./icons";
import { PageHeading } from "./ui";
import { AuthAlert, AuthFieldGroup, AuthTextField } from "./auth-form";

/* 开发者登录: 用户名与密码缺一不可, 凭证只由后端配置文件校验, 前端不提供改密。作者: XiKeOx */

export function DeveloperLoginForm() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (!username.trim() || !password) { setMessage("请填写用户名与密码"); return; }
    setPending(true);
    setMessage("");
    try {
      const response = await fetch("/api/developer/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const payload = await response.json().catch(() => null) as { message?: unknown } | null;
      if (!response.ok) {
        setMessage(payload && typeof payload.message === "string" ? payload.message : "登录失败，请核对后重试");
        setPending(false);
        return;
      }
      router.replace("/admin");
      router.refresh();
    } catch {
      setMessage("无法连接服务，请检查网络后重试");
      setPending(false);
    }
  }

  return <>
    <PageHeading title="开发者登录" description="仅限授权开发者使用；普通用户请返回学号登录。" />
    <div className="form-layout single">
      <form className="form-card" onSubmit={submit} noValidate>
        <fieldset disabled={pending}>
          <legend>开发者凭证</legend>
          <AuthFieldGroup>
            <AuthTextField id="developer-username" label="用户名" name="username" autoComplete="username" placeholder="开发者用户名" value={username} onChange={event => { setUsername(event.target.value); setMessage(""); }} />
            <AuthTextField id="developer-password" label="密码" name="password" type="password" autoComplete="current-password" placeholder="开发者密码" value={password} onChange={event => { setPassword(event.target.value); setMessage(""); }} hint="用户名与密码缺一不可" />
          </AuthFieldGroup>
        </fieldset>
        <div className="form-submit">
          <AuthAlert>{message}</AuthAlert>
          <button className="button primary submit-button" type="submit" disabled={pending}><Icon name="arrow" size={18} />{pending ? "正在登录…" : "进入管理端"}</button>
        </div>
      </form>
    </div>
  </>;
}
