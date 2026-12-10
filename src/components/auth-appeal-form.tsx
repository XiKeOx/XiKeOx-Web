"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { submitAppeal } from "@/lib/client/auth-api";
import { Icon } from "./icons";
import { PageHeading } from "./ui";
import { AuthAlert, AuthFieldGroup, AuthTextArea, AuthTextField, errorMessage } from "./auth-form";

/* 账号申诉: 停用账号在受限会话内提交申诉工单, 成功后进入本人工单列表。作者: XiKeOx */

const TITLE_MAX_LENGTH = 60;
const BODY_MAX_LENGTH = 1000;

export function AppealForm({ displayName, restricted }: { displayName: string; restricted: boolean }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [errors, setErrors] = useState<{ title?: string; body?: string }>({});
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const found: typeof errors = {};
    if (title.trim().length < 2 || title.trim().length > TITLE_MAX_LENGTH) found.title = "标题须为2到" + TITLE_MAX_LENGTH + "字";
    if (body.trim().length < 10 || body.trim().length > BODY_MAX_LENGTH) found.body = "说明须为10到" + BODY_MAX_LENGTH + "字";
    setErrors(found);
    setMessage("");
    if (Object.keys(found).length) return;
    setPending(true);
    try {
      await submitAppeal(title.trim(), body.trim());
      router.replace("/tickets");
      router.refresh();
    } catch (error) {
      setMessage(errorMessage(error));
      setPending(false);
    }
  }

  if (!restricted) {
    return <>
      <PageHeading title="账号申诉" description="账号申诉用于被停用账号说明情况。" />
      <div className="empty-state">
        <span className="empty-icon"><Icon name="check" size={30} /></span>
        <h2>当前账号状态正常</h2>
        <p>无需提交申诉，可直接使用任务功能。</p>
        <Link className="button primary" href="/tasks">返回任务大厅</Link>
      </div>
    </>;
  }

  return <>
    <PageHeading title="账号申诉" description="说明账号被停用的情况，提交后由管理员与开发者核实处理。" />
    <div className="notice-strip" role="alert"><Icon name="shield" size={18} /><span>当前账号已停用，登录后仅可提交申诉、查看本人工单与通知，任务大厅、发布与接单暂不可用。申诉处理期间账号保持停用状态。</span></div>
    <div className="form-layout single">
      <form className="form-card" onSubmit={submit} noValidate>
        <fieldset disabled={pending}>
          <legend>01 / 申诉内容</legend>
          <AuthFieldGroup>
            <AuthTextField id="appeal-title" label="申诉标题" name="title" placeholder="用一句话说明申诉事项" maxLength={TITLE_MAX_LENGTH} value={title} onChange={event => { setTitle(event.target.value); setErrors(previous => ({ ...previous, title: undefined })); }} error={errors.title} hint={"2到" + TITLE_MAX_LENGTH + "字"} />
            <AuthTextArea id="appeal-body" label="申诉说明" name="body" rows={7} placeholder="说明账号被停用的时间、当时的使用场景，以及希望核实的情况。请勿填写密码、验证码等敏感信息。" maxLength={BODY_MAX_LENGTH} value={body} onChange={event => { setBody(event.target.value); setErrors(previous => ({ ...previous, body: undefined })); }} error={errors.body} hint={"10到" + BODY_MAX_LENGTH + "字"} />
          </AuthFieldGroup>
        </fieldset>
        <div className="form-submit">
          <AuthAlert>{message}</AuthAlert>
          <button className="button primary submit-button" type="submit" disabled={pending}><Icon name="send" size={18} />{pending ? "正在提交…" : "提交申诉"}</button>
          <p className="form-caption">提交后可在工单列表查看处理进度，补充材料请在工单内回复。</p>
          <p className="form-caption"><Link className="text-button" href="/tickets">查看我的工单</Link> · <Link className="text-button" href="/notifications">查看通知</Link></p>
        </div>
      </form>
    </div>
  </>;
}
