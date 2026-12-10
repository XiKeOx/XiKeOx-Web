"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { changeEmail, getAccountEmail, sendEmailChangeCode } from "@/lib/client/auth-api";
import { Icon } from "./icons";
import { PageHeading } from "./ui";
import { AuthTextField } from "./auth-form";
import { useEmailCode } from "./use-email-code";

/* 个人设置: 查看当前绑定邮箱, 通过新邮箱验证码与当前密码完成变更。
   变更成功后清除其他设备会话, 当前设备保持登录。作者: XiKeOx */

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Notice = { kind: "success" | "error"; message: string };

export function SettingsView({ emailVerificationEnabled = true }: { emailVerificationEnabled?: boolean }) {
  const [currentEmail, setCurrentEmail] = useState<string | null>(null);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [loadError, setLoadError] = useState("");
  const { email, updateEmail, code, setCode, codeNotice, codeSending, cooldown, requestCode: sendCode } = useEmailCode(sendEmailChangeCode);
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<{ email?: string; code?: string; password?: string }>({});
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  /* 可重试的加载函数: 失败只进入独立错误态, 不把错误串写进邮箱值位 */
  const loadAccount = useCallback(async () => {
    const token = ++loadToken.current;
    setLoadState("loading");
    setLoadError("");
    try {
      const value = await getAccountEmail();
      if (token !== loadToken.current) return;
      setCurrentEmail(value);
      setLoadState("ready");
    } catch (error) {
      if (token !== loadToken.current) return;
      setCurrentEmail(null);
      setLoadError(error instanceof Error && error.message ? error.message : "无法读取当前邮箱，请重试");
      setLoadState("error");
    }
  }, []);

  useEffect(() => {
    void loadAccount();
    return () => { loadToken.current += 1; };
  }, [loadAccount]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), notice.kind === "error" ? 8000 : 4500);
    return () => clearTimeout(timer);
  }, [notice]);

  async function requestCode() {
    if (codeSending || cooldown > 0) return;
    const target = email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(target)) { setErrors(previous => ({ ...previous, email: "请填写有效的邮箱地址" })); return; }
    if (await sendCode()) {
      setErrors(previous => ({ ...previous, email: undefined, code: undefined }));
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const target = email.trim().toLowerCase();
    const found: typeof errors = {};
    if (!EMAIL_PATTERN.test(target)) found.email = "请填写有效的邮箱地址";
    if (emailVerificationEnabled && !/^\d{6}$/.test(code.trim())) found.code = "请填写 6 位邮箱验证码";
    if (!password) found.password = "请输入当前密码";
    setErrors(found);
    if (Object.keys(found).length) return;
    setPending(true);
    try {
      const saved = await changeEmail(target, emailVerificationEnabled ? code.trim() : "", password);
      setCurrentEmail(saved);
      updateEmail(""); setCode(""); setPassword("");
      setNotice({ kind: "success", message: "邮箱已更新，其他设备需要重新登录" });
    } catch (error) {
      setNotice({ kind: "error", message: error instanceof Error ? error.message : "邮箱变更未完成，请重试" });
    } finally {
      setPending(false);
    }
  }

  return <>
    <PageHeading eyebrow="ACCOUNT SETTINGS" title="个人设置" description="管理账号绑定的邮箱。邮箱用于注册验证与安全通知，不会在任务中公开。" />
    <div className="form-layout">
      <form className="form-card" onSubmit={submit} noValidate>
        <fieldset disabled={pending || loading}>
          <legend>01 / 当前邮箱</legend>
          <div className="field">
            <label>已绑定邮箱</label>
            <p className="settings-email">{loading ? "正在读取…" : loadState === "error" ? "暂时无法读取" : currentEmail || "尚未绑定邮箱"}</p>
            <small>如邮箱已失效，可直接在下方验证新邮箱后替换。</small>
          </div>
        </fieldset>
        {loadState === "error" && <div className="field-error" role="alert" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 12 }}>
          <Icon name="info" size={15} />
          <span>{loadError}</span>
          <button className="button secondary compact" type="button" onClick={() => void loadAccount()}><Icon name="refresh" size={15} />重试</button>
        </div>}
        <fieldset disabled={pending || loadState !== "ready"}>
          <legend>02 / 更换邮箱</legend>
          <div className="field">
            <label htmlFor="settings-email">新邮箱 <span>*</span></label>
            <input id="settings-email" type="email" inputMode="email" autoComplete="email" placeholder="新的邮箱地址" value={email} aria-invalid={!!errors.email} aria-describedby={errors.email ? "error-settings-email" : undefined} onChange={event => { updateEmail(event.target.value); setErrors(previous => ({ ...previous, email: undefined, code: undefined })); setNotice(null); }} />
            {errors.email ? <span className="field-error" id="error-settings-email">{errors.email}</span> : null}
          </div>
          {emailVerificationEnabled && <>
          <div className="field" style={{ marginTop: 16 }}>
            <label htmlFor="settings-code">验证码 <span>*</span></label>
            <div className="email-code-row">
              <input id="settings-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="6 位数字" value={code} aria-invalid={!!errors.code} aria-describedby={errors.code ? "error-settings-code" : "settings-code-hint"} onChange={event => { setCode(event.target.value.replace(/\D/g, "").slice(0, 6)); setErrors(previous => ({ ...previous, code: undefined })); }} />
              <button className="button secondary compact" type="button" disabled={codeSending || cooldown > 0 || pending} onClick={() => void requestCode()}>{cooldown > 0 ? cooldown + " 秒后重发" : codeSending ? "发送中…" : "获取验证码"}</button>
            </div>
            <small id="settings-code-hint">验证码发送到上面的新邮箱，10 分钟内有效</small>
            {errors.code ? <span className="field-error" id="error-settings-code">{errors.code}</span> : null}
            {codeNotice && <span className={codeNotice.startsWith("验证码已发送") ? "form-caption" : "field-error"} role="status">{codeNotice}</span>}
          </div>
          </>}
          <div className="field" style={{ marginTop: 16 }}>
            <AuthTextField id="settings-password" label="当前密码" type="password" autoComplete="current-password" placeholder="用于确认本次操作" value={password} error={errors.password} onChange={event => { setPassword(event.target.value); setErrors(previous => ({ ...previous, password: undefined })); }} hint="请输入当前密码确认更换邮箱；变更后其他设备需要重新登录。" />
          </div>
        </fieldset>
        <div className="form-submit">
          <button className="button primary submit-button" type="submit" disabled={pending || loadState !== "ready"}><Icon name="check" size={18} />{pending ? "正在提交…" : "保存新邮箱"}</button>
          <p className="form-caption">需要修改登录密码？<Link className="text-button" href="/password">前往修改密码</Link></p>
        </div>
      </form>
      <aside className="form-aside">
        <div className="how-it-works">
          <Icon name="shield" size={28} />
          <h2>换邮箱，<br />要多一步确认。</h2>
          <p>更换邮箱需要输入当前密码确认，请先核对新邮箱地址，确保之后能正常收信。</p>
          <ul>{emailVerificationEnabled ? <><li>验证码只发往新邮箱</li><li>验证码 10 分钟内有效</li><li>必须输入当前密码</li></> : <><li>输入当前密码确认更换</li><li>请确认新邮箱可以正常收信</li></>}<li>变更后其他设备重新登录</li></ul>
        </div>
        <div className="safety-note">
          <Icon name="info" />
          {emailVerificationEnabled ? <><h3>没有收到验证码</h3><p>请检查垃圾邮件目录，确认邮箱地址无误后再获取一次；同一邮箱 1 分钟内只能发送一次。</p><span>请勿把验证码转发给他人。</span></> : <><h3>核对新邮箱</h3><p>请仔细检查地址，避免绑定到他人的邮箱。</p><span>请勿向他人透露当前密码。</span></>}
        </div>
      </aside>
    </div>
    {notice && <div className={`toast ${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}><Icon name={notice.kind === "error" ? "info" : "check"} /><span>{notice.message}</span><button type="button" className="icon-button" aria-label="关闭提示" onClick={() => setNotice(null)}><Icon name="close" size={17} /></button></div>}
  </>;
}
