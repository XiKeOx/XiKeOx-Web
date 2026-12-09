"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { DISPLAY_NAME_MAX_LENGTH, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, USER_ID_PATTERN, register, sendRegisterCode } from "@/lib/client/auth-api";
import { Icon } from "./icons";
import { EmptyState, PageHeading } from "./ui";
import { AuthAlert, AuthFieldGroup, AuthTextField, errorMessage } from "./auth-form";

/* 注册入口: 自助注册只能得到普通用户身份, 必须完成邮箱验证码校验, 成功后直接进入任务大厅。作者: XiKeOx */

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function RegisterForm({ emailVerificationEnabled = true, registrationEnabled = true }: { emailVerificationEnabled?: boolean; registrationEnabled?: boolean }) {
  const router = useRouter();
  const [userId, setUserId] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmed, setConfirmed] = useState("");
  const [errors, setErrors] = useState<{ user_id?: string; display_name?: string; email?: string; code?: string; password?: string; confirmed?: string }>({});
  const [message, setMessage] = useState("");
  const [codeNotice, setCodeNotice] = useState("");
  const [codeSending, setCodeSending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown(value => Math.max(0, value - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  /* 注册开关关闭时只渲染空态, 不渲染任何可提交的表单与邮箱字段 */
  if (!registrationEnabled) {
    return <>
      <PageHeading eyebrow="SIGN UP" title="注册西科牛" description="自助注册由管理员统一开关控制，当前已关闭。" />
      <EmptyState icon="shield" title="系统当前未开放自助注册" description="账号改由管理员或开发者按流程开通；已有账号的同学可直接登录。" action={<Link className="button secondary" href="/login"><Icon name="back" size={17} />返回登录</Link>} />
    </>;
  }

  async function requestCode() {
    if (codeSending || cooldown > 0) return;
    const target = email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(target)) { setErrors(previous => ({ ...previous, email: "请填写有效的邮箱地址" })); return; }
    setCodeSending(true);
    setCodeNotice("");
    try {
      await sendRegisterCode(target);
      setCooldown(60);
      setCodeNotice("验证码已发送，请查收邮件（含垃圾箱），10 分钟内有效。");
      setErrors(previous => ({ ...previous, email: undefined, code: undefined }));
    } catch (error) {
      setCodeNotice(errorMessage(error));
    } finally {
      setCodeSending(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const target = email.trim().toLowerCase();
    const found: typeof errors = {};
    if (!USER_ID_PATTERN.test(userId.trim())) found.user_id = "学号须为4到32位字母、数字、下划线或连字符";
    if (!displayName.trim() || displayName.trim().length > DISPLAY_NAME_MAX_LENGTH) found.display_name = "昵称须为1到20字";
    if (emailVerificationEnabled) {
      if (!EMAIL_PATTERN.test(target)) found.email = "请填写有效的邮箱地址";
      if (!/^\d{6}$/.test(code.trim())) found.code = "请填写 6 位邮箱验证码";
    }
    if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) found.password = "口令长度须在" + PASSWORD_MIN_LENGTH + "到" + PASSWORD_MAX_LENGTH + "位之间";
    else if (confirmed !== password) found.confirmed = "两次输入的口令不一致";
    setErrors(found);
    setMessage("");
    if (Object.keys(found).length) return;
    setPending(true);
    try {
      await register({
        user_id: userId.trim(),
        display_name: displayName.trim(),
        password,
        ...(emailVerificationEnabled ? { email: target, code: code.trim() } : {}),
      });
      router.replace("/tasks");
      router.refresh();
    } catch (error) {
      setMessage(errorMessage(error));
      setPending(false);
    }
  }

  return <>
    <PageHeading eyebrow="SIGN UP" title="注册西科牛" description={emailVerificationEnabled ? "用学号与校内邮箱创建账号，完成后即可发布求助与接单。" : "用学号创建账号，完成后即可发布求助与接单。"} />
    <div className="form-layout">
      <form className="form-card" onSubmit={submit} noValidate>
        <fieldset disabled={pending}>
          <legend>01 / 账号信息</legend>
          <AuthFieldGroup>
            <AuthTextField id="register-user-id" label="学号" name="user_id" autoComplete="username" placeholder="例如 20230001" value={userId} onChange={event => { setUserId(event.target.value); setErrors(previous => ({ ...previous, user_id: undefined })); }} error={errors.user_id} hint="4到32位字母、数字、下划线或连字符，注册后不可修改" />
            <AuthTextField id="register-display-name" label="昵称" name="display_name" autoComplete="nickname" placeholder="展示给其他同学的名字" maxLength={DISPLAY_NAME_MAX_LENGTH} value={displayName} onChange={event => { setDisplayName(event.target.value); setErrors(previous => ({ ...previous, display_name: undefined })); }} error={errors.display_name} hint="1到20字，请勿填写联系方式" />
            {emailVerificationEnabled && <AuthTextField id="register-email" label="邮箱" name="email" type="email" autoComplete="email" inputMode="email" placeholder="用于注册验证与安全通知" value={email} onChange={event => { setEmail(event.target.value); setErrors(previous => ({ ...previous, email: undefined })); }} error={errors.email} hint="邮箱只用于验证与账号安全，不在任务中公开" />}
          </AuthFieldGroup>
        </fieldset>
        {emailVerificationEnabled && <fieldset disabled={pending}>
          <legend>02 / 邮箱验证</legend>
          <AuthFieldGroup>
            <div className="field">
              <label htmlFor="register-code">邮箱验证码 <span>*</span></label>
              <div style={{ display: "flex", gap: 8, alignItems: "stretch" }}>
                <input id="register-code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="6 位数字" value={code} aria-invalid={!!errors.code} aria-describedby={errors.code ? "error-register-code" : "register-code-hint"} onChange={event => { setCode(event.target.value.replace(/\D/g, "").slice(0, 6)); setErrors(previous => ({ ...previous, code: undefined })); }} />
                <button className="button secondary compact" type="button" disabled={codeSending || cooldown > 0 || pending} onClick={() => void requestCode()}>{cooldown > 0 ? cooldown + " 秒后重发" : codeSending ? "发送中…" : "获取验证码"}</button>
              </div>
              <small id="register-code-hint">先填写邮箱并获取验证码，验证码 10 分钟内有效</small>
              {errors.code ? <span className="field-error" id="error-register-code">{errors.code}</span> : null}
              {codeNotice && <span className={codeNotice.startsWith("验证码已发送") ? "form-caption" : "field-error"} role="status">{codeNotice}</span>}
            </div>
          </AuthFieldGroup>
        </fieldset>}
        <fieldset disabled={pending}>
          <legend>{emailVerificationEnabled ? "03" : "02"} / 登录口令</legend>
          <AuthFieldGroup>
            <AuthTextField id="register-password" label="口令" name="password" type="password" autoComplete="new-password" placeholder={"至少" + PASSWORD_MIN_LENGTH + "位"} maxLength={PASSWORD_MAX_LENGTH} value={password} onChange={event => { setPassword(event.target.value); setErrors(previous => ({ ...previous, password: undefined })); }} error={errors.password} hint={"长度" + PASSWORD_MIN_LENGTH + "到" + PASSWORD_MAX_LENGTH + "位，请勿与他人共用"} />
            <AuthTextField id="register-confirmed" label="确认口令" name="confirmed" type="password" autoComplete="new-password" placeholder="再次输入口令" maxLength={PASSWORD_MAX_LENGTH} value={confirmed} onChange={event => { setConfirmed(event.target.value); setErrors(previous => ({ ...previous, confirmed: undefined })); }} error={errors.confirmed} hint="两次输入须保持一致" />
          </AuthFieldGroup>
        </fieldset>
        <div className="form-submit">
          <AuthAlert>{message}</AuthAlert>
          <button className="button primary submit-button" type="submit" disabled={pending}><Icon name="plus" size={18} />{pending ? "正在注册…" : "注册普通用户"}</button>
          <p className="form-caption">注册只能得到普通用户身份，审核员、管理员与开发者账号由管理员或部署方按流程开通。</p>
          <p className="form-caption">已有账号？<Link className="text-button" href="/login">返回登录</Link></p>
        </div>
      </form>
      <aside className="form-aside">
        <div className="how-it-works">
          <Icon name="person" size={28} />
          <h2>注册后，<br />你只是普通用户。</h2>
          <p>普通用户可以发布求助、接单、跟进任务与提交工单，没有任何管理端权限。</p>
          <ul><li>自助注册不提供审核员、管理员与开发者角色</li><li>学号即登录账号，请妥善保管</li>{emailVerificationEnabled ? <li>邮箱用于验证与安全通知，不会公开展示</li> : <li>可在个人设置中绑定邮箱</li>}<li>跑腿费线下当面结算</li></ul>
        </div>
        <div className="safety-note">
          <Icon name="info" />
          {emailVerificationEnabled ? <>
            <h3>邮箱验证</h3>
            <p>验证码只发送到你填写的邮箱，10 分钟内有效且只能使用一次；请勿把验证码转发给他人。</p>
          </> : <>
            <h3>邮箱验证已关闭</h3>
            <p>当前注册不需要邮箱与验证码，注册后可在个人设置中用口令绑定邮箱。</p>
          </>}
          <span>请勿在昵称或任务说明中填写手机号、取件码等隐私信息。</span>
        </div>
      </aside>
    </div>
  </>;
}
