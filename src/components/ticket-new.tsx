"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Icon } from "./icons";
import { PageHeading } from "./ui";
import {
  TICKET_TYPE_LABELS,
  TicketApiError,
  TicketNotice,
  ticketRequest,
  useTicketNotice,
  type TicketDetail,
  type TicketType,
} from "./ticket-shared";

/* 新建工单: 只提供举报, 任务争议与系统反馈三类, 账号申诉走独立入口。
   任务举报从任务详情带入 taskId 并预填, 提交人身份与对象合法性由服务端校验。作者: XiKeOx */

const SUBMIT_TYPES: TicketType[] = ["report", "dispute", "feedback"];

const TYPE_HINTS: Record<string, string> = {
  report: "举报违规或虚假的任务内容，处理人为审核员，也可由管理员与开发者兼办。",
  dispute: "对任务履行有异议，只有任务参与方可以发起，处理人为管理员。",
  feedback: "提交功能缺陷或使用建议，处理人为开发者，可关联当前页面。",
};

const TASK_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

type FieldErrors = { title?: string; body?: string; task?: string };

export function TicketNewView({ initialType, initialTaskId }: { initialType?: string; initialTaskId?: string }) {
  const router = useRouter();
  const [type, setType] = useState<TicketType>(SUBMIT_TYPES.includes(initialType as TicketType) ? initialType as TicketType : "report");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [taskId, setTaskId] = useState((initialTaskId || "").trim());
  const [taskTitle, setTaskTitle] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [pending, setPending] = useState(false);
  const { notice, notify, dismiss } = useTicketNotice();
  const needsTask = type === "report" || type === "dispute";
  const prefilled = !!initialTaskId && taskId.trim() === initialTaskId.trim();

  /* 关联任务摘要只用于确认对象, 读取失败不影响提交, 服务端会再次校验; 输入停顿后再查询 */
  useEffect(() => {
    const id = taskId.trim();
    if (!needsTask || !TASK_ID_PATTERN.test(id)) { setTaskTitle(""); return; }
    let alive = true;
    const timer = setTimeout(() => {
      ticketRequest<unknown>("/api/tasks/" + encodeURIComponent(id)).then(data => {
        if (!alive) return;
        const taskName = data && typeof data === "object" ? (data as { title?: unknown }).title : null;
        setTaskTitle(typeof taskName === "string" ? taskName : "");
      }).catch(() => { if (alive) setTaskTitle(""); });
    }, 400);
    return () => { alive = false; clearTimeout(timer); };
  }, [taskId, needsTask]);

  function validate(): boolean {
    const next: FieldErrors = {};
    if (!title.trim() || title.trim().length > 60) next.title = "请填写1到60字的工单标题";
    if (!body.trim() || body.trim().length > 1000) next.body = "请填写1到1000字的情况说明";
    if (needsTask && !TASK_ID_PATTERN.test(taskId.trim())) next.task = "请填写有效的关联任务编号";
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!validate()) return;
    setPending(true);
    try {
      const detail = await ticketRequest<TicketDetail>("/api/tickets", {
        method: "POST",
        body: JSON.stringify({
          type,
          title: title.trim(),
          body: body.trim(),
          target_type: needsTask ? "task" : null,
          target_id: needsTask ? taskId.trim() : null,
        }),
      });
      if (!detail || typeof detail.ticket_id !== "string") throw new TicketApiError("工单接口返回格式不符合约定");
      router.push("/tickets/" + encodeURIComponent(detail.ticket_id));
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "工单提交未完成，请重试", "error");
    } finally {
      setPending(false);
    }
  }

  return <>
    <Link className="back-link" href="/tickets"><Icon name="back" size={17} />返回我的工单</Link>
    <PageHeading eyebrow="NEW TICKET" title="新建工单" description="把情况写清楚，处理人才能准确判断。提交后可在我的工单里跟进进度。" />
    <div className="form-layout">
      <form className="form-card" onSubmit={submit} noValidate>
        <fieldset disabled={pending}>
          <legend>01 / 工单类型</legend>
          <div className="field">
            <label htmlFor="ticket-type">类型 <span>*</span></label>
            <select id="ticket-type" value={type} onChange={event => { setType(event.target.value as TicketType); setErrors(previous => ({ ...previous, task: undefined })); }}>
              {SUBMIT_TYPES.map(value => <option key={value} value={value}>{TICKET_TYPE_LABELS[value]}</option>)}
            </select>
            <small>{TYPE_HINTS[type]}</small>
          </div>
          {needsTask && <div className="field" style={{ marginTop: 18 }}>
            <label htmlFor="ticket-target">关联任务编号 <span>*</span></label>
            <input id="ticket-target" value={taskId} maxLength={64} onChange={event => { setTaskId(event.target.value); setErrors(previous => ({ ...previous, task: undefined })); }} placeholder="例如 XKO-1A2B3C4D" aria-invalid={!!errors.task} />
            {errors.task ? <span className="field-error" role="alert">{errors.task}</span> : <small>{prefilled ? "已从任务详情带入，" : ""}{taskTitle ? "关联任务：" + taskTitle : "填写任务详情页显示的任务编号"}</small>}
          </div>}
        </fieldset>
        <fieldset disabled={pending} style={{ marginTop: 24 }}>
          <legend>02 / 情况说明</legend>
          <div className="field">
            <label htmlFor="ticket-title">标题 <span>*</span></label>
            <input id="ticket-title" value={title} maxLength={60} onChange={event => { setTitle(event.target.value); setErrors(previous => ({ ...previous, title: undefined })); }} placeholder="一句话概括问题，例如 任务内容与实际不符" aria-invalid={!!errors.title} />
            {errors.title && <span className="field-error" role="alert">{errors.title}</span>}
          </div>
          <div className="field" style={{ marginTop: 18 }}>
            <label htmlFor="ticket-body">详细说明 <span>*</span></label>
            <textarea id="ticket-body" rows={7} maxLength={1000} value={body} onChange={event => { setBody(event.target.value); setErrors(previous => ({ ...previous, body: undefined })); }} placeholder="说明时间、地点与经过。请勿填写手机号、取件码等隐私信息。" aria-invalid={!!errors.body} />
            <span className="character-count">{body.length} / 1000</span>
            {errors.body && <span className="field-error" role="alert">{errors.body}</span>}
          </div>
        </fieldset>
        <div className="form-submit">
          <button className="button primary submit-button" type="submit" disabled={pending}><Icon name="send" size={18} />{pending ? "正在提交…" : "提交工单"}</button>
          <span className="muted form-caption">提交后由对应处理角色受理，处理结论会以公开回复告知。</span>
        </div>
      </form>
      <aside className="form-aside">
        <div className="how-it-works">
          <Icon name="file" size={28} />
          <h2>说清楚，<br />更容易被处理。</h2>
          <p>工单是举报、争议与反馈的统一入口，处理流程与结论全程留痕。</p>
          <ul>
            <li>举报人与被举报人身份互不可见</li>
            <li>同一对象存在未结束工单时不能重复提交</li>
            <li>处理人可要求补充材料，请及时回复</li>
            <li>已解决的工单可确认关闭或重新打开一次</li>
          </ul>
        </div>
        <div className="safety-note">
          <Icon name="shield" />
          <h3>关于处置结果</h3>
          <p>举报属实会由处理人下架违规任务或移交账号处罚；处置由管理端完成，提交人只能补充说明与撤销工单。</p>
        </div>
        {prefilled && <p className="demo-footnote">本次举报由任务详情页带入关联任务，如需更换任务请在任务详情页重新发起。</p>}
      </aside>
    </div>
    <TicketNotice notice={notice} onClose={dismiss} />
  </>;
}
