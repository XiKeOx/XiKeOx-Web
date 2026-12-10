"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { CAMPUS_LOCATIONS, TASK_TYPES, canPublishTask, validateDraft, type DraftErrors, type Task, type TaskDraft, type TaskType } from "@/lib/tasks";
import { getApiTask } from "@/lib/client/tasks-api";
import { useTasks } from "./task-provider";
import { Icon } from "./icons";
import { BackLink, EmptyState, PageHeading, typeIcon } from "./ui";

/* datetime-local 需要本地时区的 yyyy-MM-ddTHH:mm, 这里把接口的 ISO 时间还原成输入框取值 */
function toLocalInput(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function CreateTaskView() { return <TaskForm />; }

/* 求助修改入口: 仅发布者本人, 待审核可修正内容, 已驳回可修改后重新提交 */
export function EditTaskView({ id }: { id: string }) {
  const { mode, base, tasks, user, loading } = useTasks();
  const [remote, setRemote] = useState<Task>();
  const [failed, setFailed] = useState(false);
  const userId = user?.user_id || "";
  const cached = tasks.find(task => task.order_id === id);
  useEffect(() => {
    /* 列表不返回物品说明等字段, 修改表单必须以详情接口为准 */
    if (mode !== "api" || !userId) return;
    let disposed = false;
    setRemote(undefined); setFailed(false);
    void getApiTask(id).then(task => { if (!disposed) setRemote(task); }).catch(() => { if (!disposed) setFailed(true); });
    return () => { disposed = true; };
  }, [id, userId, mode]);
  const task = mode === "api" ? remote : cached;
  const back = <Link className="button secondary" href={base + "/my-tasks"}>返回我的求助</Link>;
  if (loading || (mode === "api" && user && !task && !failed)) return <><BackLink href={base + "/tasks"} /><div className="empty-state" aria-busy="true">正在载入求助…</div></>;
  if (!task) return <><BackLink href={base + "/tasks"} /><EmptyState tone={failed ? "error" : "neutral"} icon="shield" title={failed ? "求助暂时无法载入" : "求助不存在或无权查看"} description={failed ? "请检查网络后刷新重试，或从我的求助重新进入。" : "求助可能已被移除，或你不是该求助的发布者。"} action={back} /></>;
  if (task.publisher_id !== user?.user_id) return <><BackLink href={base + "/tasks"} /><EmptyState icon="shield" title="只能修改本人发布的求助" description="如需查看求助进度，请从求助大厅或我的求助进入。" action={back} /></>;
  const demoEditable = mode === "demo" && task.status === "待接单";
  if (task.status !== "已驳回" && task.status !== "待审核" && !demoEditable) return <><BackLink href={base + "/tasks"} /><EmptyState icon="check" title="该求助当前不能修改" description="只有待审核或已被驳回的求助可以修改；已上架求助如需调整请联系管理员处理。" action={<Link className="button secondary" href={base + "/tasks/" + encodeURIComponent(id)}>返回求助详情</Link>} /></>;
  return <TaskForm key={task.order_id} task={task} />;
}

function TaskForm({ task }: { task?: Task }) {
  const editing = !!task;
  const { mode, base, user, loading, pending, create, resubmit } = useTasks();
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [type, setType] = useState<TaskType>(task?.order_type || "代取");
  const [title, setTitle] = useState(task?.title || "");
  const [pickup, setPickup] = useState(task?.pickup_location || "");
  const [delivery, setDelivery] = useState(task?.delivery_location || "");
  const [expectTime, setExpectTime] = useState(task ? toLocalInput(task.expect_time) : "");
  const [fee, setFee] = useState(task ? String(task.fee) : "");
  const [note, setNote] = useState(task?.item_note || "");
  const [agreed, setAgreed] = useState(false);
  const [errors, setErrors] = useState<DraftErrors & { agreed?: string }>({});
  const busy = !!pending;
  const demoEditable = mode === "demo" && task?.status === "待接单";
  function clearError(name: keyof typeof errors) {
    setErrors(previous => {
      if (!previous[name]) return previous;
      const next = { ...previous }; delete next[name]; return next;
    });
  }
  const placeholders = { 代取: "例如：帮忙取一件快递，送到公寓楼下", 代送: "例如：把一份资料送到图书馆", 代买: "例如：顺路带一份食堂晚餐" };

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const draft: TaskDraft = { title, order_type: type, pickup_location: pickup, delivery_location: delivery, expect_time: expectTime && Number.isFinite(Date.parse(expectTime)) ? new Date(expectTime).toISOString() : "", fee: fee.trim() ? Number(fee) : NaN, item_note: note };
    const validation: typeof errors = validateDraft(draft);
    if (!agreed) validation.agreed = "请确认校内互助与线下结算说明";
    setErrors(validation);
    if (Object.keys(validation).length) { requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()); return; }
    const saved = editing && task ? await resubmit(task.order_id, draft) : await create(draft);
    if (saved) router.push(base + "/tasks/" + encodeURIComponent(saved.order_id));
  }
  const fieldError = (name: keyof typeof errors) => errors[name] ? <span className="field-error" id={`error-${name}`}>{errors[name]}</span> : null;

  if (loading) return <div className="empty-state" aria-busy="true">正在载入身份…</div>;
  if (!user) return <><BackLink href={base + "/tasks"} /><EmptyState icon="person" title="请先登录" description="登录后即可发布校园互助求助。" action={<Link className="button secondary" href="/login">前往登录</Link>} /></>;
  if (!canPublishTask(user)) {
    const reason = user.status !== "active" ? "账号已停用，暂时不能发布求助。" : !user.verified ? "账号尚未完成校内认证，暂时不能发布求助。" : "审核员与管理员不参与求助发布，请从管理端进入对应工作台。";
    return <><BackLink /><EmptyState icon="person" title="当前账号不能发布求助" description={reason} action={<Link className="button secondary" href="/tasks">返回求助大厅</Link>} /></>;
  }

  return <><BackLink href={base + "/tasks"} /><PageHeading title={editing ? (task?.status === "已驳回" ? "修改并重新提交" : demoEditable ? "修改演示求助" : "修改待审核求助") : "发布一个求助"} description={editing ? (mode === "demo" ? "修改后重新发布，演示模式会自动通过审核。" : task?.status === "已驳回" ? "按审核意见修改后重新提交，求助会再次进入待审核。" : "修改会直接更新审核内容，求助仍在待审核队列中。") : "把需要帮忙的小事写清楚，让顺路的同学更容易接单。"} /><div className="form-layout"><form ref={formRef} className="form-card" onSubmit={submit} noValidate>
    <fieldset disabled={busy}><legend>01 / 你需要什么帮助</legend><div className="type-picker" role="group" aria-label="订单类型">{TASK_TYPES.map(value => <button className={`type-choice ${type === value ? "chosen" : ""}`} key={value} type="button" aria-pressed={type === value} onClick={() => setType(value)}><Icon name={typeIcon[value]} size={22} /><span>{value}</span>{type === value && <Icon name="check" size={15} />}</button>)}</div>
      <div className="field"><label htmlFor="task-title">求助标题 <span>*</span></label><input id="task-title" name="title" maxLength={40} value={title} onChange={event => { setTitle(event.target.value); clearError("title"); }} placeholder={placeholders[type]} aria-invalid={!!errors.title} aria-describedby={errors.title ? "error-title" : undefined} />{fieldError("title")}</div>
      <div className="form-two-cols"><div className="field"><label htmlFor="pickup-location">{type === "代买" ? "购买地点" : "取件地点"} <span>*</span></label><select id="pickup-location" value={pickup} onChange={event => { setPickup(event.target.value); clearError("pickup_location"); }} aria-invalid={!!errors.pickup_location} aria-describedby={errors.pickup_location ? "error-pickup_location" : undefined}><option value="">选择校内地点</option>{CAMPUS_LOCATIONS.map(location => <option key={location}>{location}</option>)}</select>{fieldError("pickup_location")}</div><div className="field"><label htmlFor="delivery-location">送达地点 <span>*</span></label><select id="delivery-location" value={delivery} onChange={event => { setDelivery(event.target.value); clearError("delivery_location"); }} aria-invalid={!!errors.delivery_location} aria-describedby={errors.delivery_location ? "error-delivery_location" : undefined}><option value="">选择校内地点</option>{CAMPUS_LOCATIONS.map(location => <option key={location}>{location}</option>)}</select>{fieldError("delivery_location")}</div></div>
    </fieldset><fieldset disabled={busy}><legend>02 / 约定时间与跑腿费</legend><div className="form-two-cols"><div className="field"><label htmlFor="expect-time">期望送达时间 <span>*</span></label><input id="expect-time" type="datetime-local" value={expectTime} onChange={event => { setExpectTime(event.target.value); clearError("expect_time"); }} aria-invalid={!!errors.expect_time} aria-describedby={errors.expect_time ? "error-expect_time" : "time-help"} />{fieldError("expect_time")}<small id="time-help">按当前设备的本地时间填写，须晚于现在</small></div><div className="field"><label htmlFor="task-fee">跑腿费 <span>*</span></label><div className="money-input"><span>¥</span><input id="task-fee" inputMode="decimal" value={fee} onChange={event => { setFee(event.target.value); clearError("fee"); }} placeholder="例如 5.00" aria-invalid={!!errors.fee} aria-describedby={errors.fee ? "error-fee" : "fee-help"} /></div>{fieldError("fee")}<small id="fee-help">大于0，线下当面结算</small></div></div></fieldset>
    <fieldset disabled={busy}><legend>03 / 还有什么需要说明</legend><div className="field"><label htmlFor="item-note">物品说明 <span className="optional">选填</span></label><textarea id="item-note" maxLength={200} rows={4} value={note} onChange={event => { setNote(event.target.value); clearError("item_note"); }} placeholder="说明物品数量、重量或交接注意事项。请勿填写手机号、取件码等隐私信息。" aria-invalid={!!errors.item_note} aria-describedby={errors.item_note ? "error-item_note" : "note-count"} /><span className="character-count" id="note-count">{note.length} / 200</span>{fieldError("item_note")}</div></fieldset>
    <div className="form-submit"><label className="checkbox-label"><input type="checkbox" checked={agreed} onChange={event => { setAgreed(event.target.checked); clearError("agreed"); }} disabled={busy} aria-invalid={!!errors.agreed} aria-describedby={errors.agreed ? "error-agreed" : undefined} /><span>我已确认求助仅限校内，物品符合规定，跑腿费线下结算。</span></label>{fieldError("agreed")}<button className="button primary submit-button" type="submit" disabled={busy}><Icon name={editing ? "refresh" : "plus"} size={18} />{busy ? "正在提交…" : mode === "demo" ? (editing ? "保存并重新发布" : "发布演示求助") : editing ? "重新提交审核" : "提交审核"}</button><span className="muted form-caption">{mode === "demo" ? "演示求助仅保存在当前浏览器，提交后自动通过审核。" : "提交后求助进入待审核，审核通过后才会出现在求助大厅。"}</span></div>
  </form><aside className="form-aside"><div className="how-it-works"><Icon name="file" size={28} /><h2>说清楚，<br />更容易被接单。</h2><p>地点、时间和物品情况越清楚，同学越容易判断是否顺路，审核也更容易通过。</p><ul><li>地点请从校内列表中选择</li><li>时间给对方留出合理余量</li><li>物品说明中不填写敏感信息</li><li>贵重、违禁物品不通过平台运送</li></ul></div><div className="safety-note"><Icon name="shield" /><h3>关于审核与线下结算</h3><p>{mode === "demo" ? "演示求助发布后自动通过审核并进入大厅；跑腿费只是双方约定的金额记录，平台不收款、不托管。" : "求助先由审核员审核，通过后才进入求助大厅；跑腿费只是双方约定的金额记录，平台不收款、不托管。"}</p></div></aside></div></>;
}
