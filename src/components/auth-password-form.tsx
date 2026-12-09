"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, changePassword } from "@/lib/client/auth-api";
import { Icon } from "./icons";
import { PageHeading } from "./ui";
import { AuthAlert, AuthFieldGroup, AuthTextField, errorMessage } from "./auth-form";

/* 修改密码: 校验当前密码后更新为新密码, 成功后回到原页面或角色首页。作者: XiKeOx */

function newPasswordError(value: string, current: string): string | undefined {
  if (value.length < PASSWORD_MIN_LENGTH || value.length > PASSWORD_MAX_LENGTH) return "新密码长度须在" + PASSWORD_MIN_LENGTH + "到" + PASSWORD_MAX_LENGTH + "位之间";
  if (value === current) return "新密码不能与当前密码相同";
}

export function PasswordForm({ displayName, forced, nextPath }: { displayName: string; forced: boolean; nextPath: string }) {
  const router = useRouter();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirmed, setConfirmed] = useState("");
  const [errors, setErrors] = useState<{ current?: string; next?: string; confirmed?: string }>({});
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const found: typeof errors = {};
    if (!current) found.current = "请填写当前密码";
    const nextError = newPasswordError(next, current);
    if (nextError) found.next = nextError;
    if (confirmed !== next) found.confirmed = "两次输入的新密码不一致";
    setErrors(found);
    setMessage("");
    if (Object.keys(found).length) return;
    setPending(true);
    try {
      const result = await changePassword(current, next, nextPath);
      router.replace(result.redirect);
      router.refresh();
    } catch (error) {
      setMessage(errorMessage(error));
      setPending(false);
    }
  }

  return <>
    <PageHeading eyebrow="PASSWORD" title={forced ? "首次登录，请修改密码" : "修改密码"} description={forced ? "当前密码由管理员或部署方临时签发，修改后才能使用任务功能。" : "修改成功后，其他设备上的登录会话将立即失效。"} />
    <div className="form-layout">
      <form className="form-card" onSubmit={submit} noValidate>
        <fieldset disabled={pending}>
          <legend>01 / 密码信息</legend>
          <AuthFieldGroup>
            <AuthTextField id="password-current" label="当前密码" name="current_password" type="password" autoComplete="current-password" placeholder="请输入当前密码" value={current} onChange={event => { setCurrent(event.target.value); setErrors(previous => ({ ...previous, current: undefined, next: previous.next ? newPasswordError(next, event.target.value) : undefined })); setMessage(""); }} error={errors.current} hint={"当前登录账号：" + displayName} />
            <AuthTextField id="password-next" label="新密码" name="new_password" type="password" autoComplete="new-password" placeholder={"至少" + PASSWORD_MIN_LENGTH + "位"} maxLength={PASSWORD_MAX_LENGTH} value={next} onChange={event => { setNext(event.target.value); setErrors(previous => ({ ...previous, next: previous.next ? newPasswordError(event.target.value, current) : undefined, confirmed: previous.confirmed && event.target.value !== confirmed ? "两次输入的新密码不一致" : undefined })); setMessage(""); }} error={errors.next} hint={"长度" + PASSWORD_MIN_LENGTH + "到" + PASSWORD_MAX_LENGTH + "位，不得与当前密码相同"} />
            <AuthTextField id="password-confirmed" label="确认新密码" name="confirmed" type="password" autoComplete="new-password" placeholder="再次输入新密码" maxLength={PASSWORD_MAX_LENGTH} value={confirmed} onChange={event => { setConfirmed(event.target.value); setErrors(previous => ({ ...previous, confirmed: previous.confirmed && event.target.value !== next ? "两次输入的新密码不一致" : undefined })); setMessage(""); }} error={errors.confirmed} hint="两次输入须保持一致" />
          </AuthFieldGroup>
        </fieldset>
        <div className="form-submit">
          <AuthAlert>{message}</AuthAlert>
          <button className="button primary submit-button" type="submit" disabled={pending}><Icon name="check" size={18} />{pending ? "正在提交…" : "保存新密码"}</button>
          <p className="form-caption">修改成功后仅保留当前设备的登录状态，其他会话需要重新登录。</p>
        </div>
      </form>
      <aside className="form-aside">
        <div className="how-it-works">
          <Icon name="shield" size={28} />
          <h2>密码只属于<br />你自己的账号。</h2>
          <p>请不要把密码告知他人，也不要在不同平台之间复用同一个密码。</p>
          <ul><li>密码长度不少于6位</li><li>避免使用学号、生日等易猜组合</li><li>他人代签发的临时密码请立即更换</li><li>修改后其他会话立即失效</li></ul>
        </div>
        <div className="safety-note">
          <Icon name="info" />
          <h3>忘记当前密码</h3>
          <p>平台不提供自助找回，请联系校内管理员核实身份后重置密码。</p>
          <span>管理员重置密码后会强制下线，并要求下次登录时修改密码。</span>
        </div>
      </aside>
    </div>
  </>;
}
