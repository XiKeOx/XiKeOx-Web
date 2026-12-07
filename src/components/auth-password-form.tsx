"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, changePassword } from "@/lib/client/auth-api";
import { Icon } from "./icons";
import { PageHeading } from "./ui";
import { AuthAlert, AuthFieldGroup, AuthTextField, errorMessage } from "./auth-form";

/* 修改口令: 校验当前口令后更新为新口令, 成功后回到原页面或角色首页。作者: XiKeOx */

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
    if (!current) found.current = "请填写当前口令";
    if (next.length < PASSWORD_MIN_LENGTH || next.length > PASSWORD_MAX_LENGTH) found.next = "新口令长度须在" + PASSWORD_MIN_LENGTH + "到" + PASSWORD_MAX_LENGTH + "位之间";
    else if (next === current) found.next = "新口令不能与当前口令相同";
    else if (confirmed !== next) found.confirmed = "两次输入的新口令不一致";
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
    <PageHeading eyebrow="PASSWORD" title={forced ? "首次登录，请修改口令" : "修改口令"} description={forced ? "当前口令由管理员或部署方临时签发，修改后才能使用任务功能。" : "修改成功后，其他设备上的登录会话将立即失效。"} />
    <div className="form-layout">
      <form className="form-card" onSubmit={submit} noValidate>
        <fieldset disabled={pending}>
          <legend>01 / 口令信息</legend>
          <AuthFieldGroup>
            <AuthTextField id="password-current" label="当前口令" name="current_password" type="password" autoComplete="current-password" placeholder="请输入当前口令" value={current} onChange={event => { setCurrent(event.target.value); setErrors(previous => ({ ...previous, current: undefined })); }} error={errors.current} hint={"当前登录账号：" + displayName} />
            <AuthTextField id="password-next" label="新口令" name="new_password" type="password" autoComplete="new-password" placeholder={"至少" + PASSWORD_MIN_LENGTH + "位"} maxLength={PASSWORD_MAX_LENGTH} value={next} onChange={event => { setNext(event.target.value); setErrors(previous => ({ ...previous, next: undefined })); }} error={errors.next} hint={"长度" + PASSWORD_MIN_LENGTH + "到" + PASSWORD_MAX_LENGTH + "位，不得与当前口令相同"} />
            <AuthTextField id="password-confirmed" label="确认新口令" name="confirmed" type="password" autoComplete="new-password" placeholder="再次输入新口令" maxLength={PASSWORD_MAX_LENGTH} value={confirmed} onChange={event => { setConfirmed(event.target.value); setErrors(previous => ({ ...previous, confirmed: undefined })); }} error={errors.confirmed} hint="两次输入须保持一致" />
          </AuthFieldGroup>
        </fieldset>
        <div className="form-submit">
          <AuthAlert>{message}</AuthAlert>
          <button className="button primary submit-button" type="submit" disabled={pending}><Icon name="check" size={18} />{pending ? "正在提交…" : "保存新口令"}</button>
          <p className="form-caption">修改成功后仅保留当前设备的登录状态，其他会话需要重新登录。</p>
        </div>
      </form>
      <aside className="form-aside">
        <div className="how-it-works">
          <Icon name="shield" size={28} />
          <h2>口令只属于<br />你自己的账号。</h2>
          <p>请不要把口令告知他人，也不要在不同平台之间复用同一个口令。</p>
          <ul><li>口令长度不少于6位</li><li>避免使用学号、生日等易猜组合</li><li>他人代签发的临时口令请立即更换</li><li>修改后其他会话立即失效</li></ul>
        </div>
        <div className="safety-note">
          <Icon name="info" />
          <h3>忘记当前口令</h3>
          <p>平台不提供自助找回，请联系校内管理员核实身份后重置口令。</p>
          <span>管理员重置口令后会强制下线，并要求下次登录时修改口令。</span>
        </div>
      </aside>
    </div>
  </>;
}
