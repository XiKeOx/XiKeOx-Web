"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Icon } from "./icons";
import { PageHeading } from "./ui";
import { AuthAlert, AuthFieldGroup, AuthTextField } from "./auth-form";

/* 开发者登录: 用户名与口令缺一不可, 凭证只由后端配置文件校验, 前端不提供改密。作者: XiKeOx */

export function DeveloperLoginForm() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (!username.trim() || !password) { setMessage("请填写用户名与口令"); return; }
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
    <PageHeading eyebrow="DEVELOPER" title="开发者登录" description="仅限配置文件中指定的开发者账号使用，普通用户请返回学号登录。" />
    <div className="form-layout">
      <form className="form-card" onSubmit={submit} noValidate>
        <fieldset disabled={pending}>
          <legend>开发者凭证</legend>
          <AuthFieldGroup>
            <AuthTextField id="developer-username" label="用户名" name="username" autoComplete="username" placeholder="开发者用户名" value={username} onChange={event => { setUsername(event.target.value); setMessage(""); }} />
            <AuthTextField id="developer-password" label="口令" name="password" type="password" autoComplete="current-password" placeholder="开发者口令" value={password} onChange={event => { setPassword(event.target.value); setMessage(""); }} hint="用户名与口令缺一不可" />
          </AuthFieldGroup>
        </fieldset>
        <div className="form-submit">
          <AuthAlert>{message}</AuthAlert>
          <button className="button primary submit-button" type="submit" disabled={pending}><Icon name="arrow" size={18} />{pending ? "正在登录…" : "进入管理端"}</button>
          <p className="form-caption">开发者账号口令只能通过后端配置修改，本页面不提供改密入口。</p>
          <p className="form-caption">普通用户？<Link className="text-button" href="/login">返回学号登录</Link></p>
        </div>
      </form>
      <aside className="form-aside">
        <div className="how-it-works">
          <Icon name="shield" size={28} />
          <h2>独立入口，<br />不与会话混用。</h2>
          <p>开发者凭证只从后端配置文件读取，普通登录入口不接受开发者角色。</p>
          <ul><li>用户名与口令缺一不可</li><li>口令只能在后端配置中修改</li><li>登录后进入管理端</li><li>凭证不写入数据库</li></ul>
        </div>
        <div className="safety-note">
          <Icon name="info" />
          <h3>请勿共用</h3>
          <p>开发者账号拥有全站治理权限，请只在受控设备上使用，并在离开时退出登录。</p>
          <span>如怀疑凭证泄露，请在后端更换口令密文并重启服务。</span>
        </div>
      </aside>
    </div>
  </>;
}
