"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { DISPLAY_NAME_MAX_LENGTH, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, USER_ID_PATTERN, register } from "@/lib/client/auth-api";
import { Icon } from "./icons";
import { PageHeading } from "./ui";
import { AuthAlert, AuthFieldGroup, AuthTextField, errorMessage } from "./auth-form";

/* 注册入口: 自助注册只能得到普通用户身份, 成功后直接进入任务大厅。作者: XiKeOx */

export function RegisterForm() {
  const router = useRouter();
  const [userId, setUserId] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmed, setConfirmed] = useState("");
  const [errors, setErrors] = useState<{ user_id?: string; display_name?: string; password?: string; confirmed?: string }>({});
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const found: typeof errors = {};
    if (!USER_ID_PATTERN.test(userId.trim())) found.user_id = "学号须为4到32位字母、数字、下划线或连字符";
    if (!displayName.trim() || displayName.trim().length > DISPLAY_NAME_MAX_LENGTH) found.display_name = "昵称须为1到20字";
    if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) found.password = "口令长度须在" + PASSWORD_MIN_LENGTH + "到" + PASSWORD_MAX_LENGTH + "位之间";
    else if (confirmed !== password) found.confirmed = "两次输入的口令不一致";
    setErrors(found);
    setMessage("");
    if (Object.keys(found).length) return;
    setPending(true);
    try {
      await register({ user_id: userId.trim(), display_name: displayName.trim(), password });
      router.replace("/tasks");
      router.refresh();
    } catch (error) {
      setMessage(errorMessage(error));
      setPending(false);
    }
  }

  return <>
    <PageHeading eyebrow="SIGN UP" title="注册西科牛" description="创建账号后即可发布求助与接下顺路的小忙。" />
    <div className="form-layout">
      <form className="form-card" onSubmit={submit} noValidate>
        <fieldset disabled={pending}>
          <legend>01 / 账号信息</legend>
          <AuthFieldGroup>
            <AuthTextField id="register-user-id" label="学号" name="user_id" autoComplete="username" placeholder="例如 20230001" value={userId} onChange={event => { setUserId(event.target.value); setErrors(previous => ({ ...previous, user_id: undefined })); }} error={errors.user_id} hint="4到32位字母、数字、下划线或连字符，注册后不可修改" />
            <AuthTextField id="register-display-name" label="昵称" name="display_name" autoComplete="nickname" placeholder="展示给其他同学的名字" maxLength={DISPLAY_NAME_MAX_LENGTH} value={displayName} onChange={event => { setDisplayName(event.target.value); setErrors(previous => ({ ...previous, display_name: undefined })); }} error={errors.display_name} hint="1到20字，请勿填写联系方式" />
          </AuthFieldGroup>
        </fieldset>
        <fieldset disabled={pending}>
          <legend>02 / 登录口令</legend>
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
          <ul><li>自助注册不提供审核员、管理员与开发者角色</li><li>学号即登录账号，请妥善保管</li><li>昵称会展示给其他同学</li><li>跑腿费线下当面结算</li></ul>
        </div>
        <div className="safety-note">
          <Icon name="info" />
          <h3>注册即登录</h3>
          <p>注册成功后会直接进入任务大厅，本次会话有效期内无需重复登录。</p>
          <span>请勿在昵称或任务说明中填写手机号、取件码等隐私信息。</span>
        </div>
      </aside>
    </div>
  </>;
}
