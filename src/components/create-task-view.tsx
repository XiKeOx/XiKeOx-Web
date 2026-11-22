"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { API_MODE, CAMPUS_LOCATIONS, TASK_TYPES, validateDraft, type DraftErrors, type TaskDraft, type TaskType } from "@/lib/tasks";
import { useTasks } from "./task-provider";
import { Icon } from "./icons";
import { BackLink, EmptyState, PageHeading, typeIcon } from "./ui";

export function CreateTaskView() {
  const { user, loading, pending, create, switchUser } = useTasks();
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [type, setType] = useState<TaskType>("代取");
  const [title, setTitle] = useState("");
  const [pickup, setPickup] = useState("");
  const [delivery, setDelivery] = useState("");
  const [expectTime, setExpectTime] = useState("");
  const [fee, setFee] = useState("");
  const [note, setNote] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [errors, setErrors] = useState<DraftErrors & { agreed?: string }>({});
  function clearError(name: keyof typeof errors) {
    setErrors(previous => {
      if (!previous[name]) return previous;
      const next = { ...previous }; delete next[name]; return next;
    });
  }
  const placeholders = { 代取: "例如：帮忙取一件快递，送到公寓楼下", 代送: "例如：把一份资料送到图书馆", 代买: "例如：顺路带一份食堂晚餐" };

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const draft: TaskDraft = { title, order_type: type, pickup_location: pickup, delivery_location: delivery, expect_time: expectTime && Number.isFinite(Date.parse(expectTime)) ? new Date(expectTime).toISOString() : "", fee: fee.trim() ? Number(fee) : NaN, item_note: note };
    const validation: typeof errors = validateDraft(draft);
    if (!agreed) validation.agreed = "请确认校内互助与线下结算说明";
    setErrors(validation);
    if (Object.keys(validation).length) { requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()); return; }
    const task = await create(draft);
    if (task) router.push(`/tasks/${encodeURIComponent(task.order_id)}`);
  }
  const fieldError = (name: keyof typeof errors) => errors[name] ? <span className="field-error" id={`error-${name}`}>{errors[name]}</span> : null;

  if (loading) return <div className="empty-state" aria-busy="true">正在载入身份…</div>;
  if (!user || user.role !== "publisher" || !user.verified) return <><BackLink /><EmptyState icon="person" title="发布任务需要发布者身份" description={API_MODE === "demo" ? "当前为跑腿员演示身份，切换为林同学后即可体验发布任务。" : "请使用已完成校内认证的发布者账号登录后操作。"} action={API_MODE === "demo" ? <button className="button primary" type="button" onClick={() => switchUser("demo-publisher")}>切换为发布者演示身份</button> : <Link className="button secondary" href="/tasks">返回任务大厅</Link>} /></>;

  return <><BackLink /><PageHeading eyebrow="A LITTLE HELP" title="发布一个任务" description="把需要帮忙的小事写清楚，让顺路的同学更容易接单。" /><div className="form-layout"><form ref={formRef} className="form-card" onSubmit={submit} noValidate>
    <fieldset disabled={!!pending}><legend>01 / 你需要什么帮助</legend><div className="type-picker" role="group" aria-label="订单类型">{TASK_TYPES.map(value => <button className={`type-choice ${type === value ? "chosen" : ""}`} key={value} type="button" aria-pressed={type === value} onClick={() => setType(value)}><Icon name={typeIcon[value]} size={22} /><span>{value}</span>{type === value && <Icon name="check" size={15} />}</button>)}</div>
      <div className="field"><label htmlFor="task-title">任务标题 <span>*</span></label><input id="task-title" name="title" maxLength={40} value={title} onChange={event => { setTitle(event.target.value); clearError("title"); }} placeholder={placeholders[type]} aria-invalid={!!errors.title} aria-describedby={errors.title ? "error-title" : undefined} />{fieldError("title")}</div>
      <div className="form-two-cols"><div className="field"><label htmlFor="pickup-location">{type === "代买" ? "购买地点" : "取件地点"} <span>*</span></label><select id="pickup-location" value={pickup} onChange={event => { setPickup(event.target.value); clearError("pickup_location"); }} aria-invalid={!!errors.pickup_location} aria-describedby={errors.pickup_location ? "error-pickup_location" : undefined}><option value="">选择校内地点</option>{CAMPUS_LOCATIONS.map(location => <option key={location}>{location}</option>)}</select>{fieldError("pickup_location")}</div><div className="field"><label htmlFor="delivery-location">送达地点 <span>*</span></label><select id="delivery-location" value={delivery} onChange={event => { setDelivery(event.target.value); clearError("delivery_location"); }} aria-invalid={!!errors.delivery_location} aria-describedby={errors.delivery_location ? "error-delivery_location" : undefined}><option value="">选择校内地点</option>{CAMPUS_LOCATIONS.map(location => <option key={location}>{location}</option>)}</select>{fieldError("delivery_location")}</div></div>
    </fieldset><fieldset disabled={!!pending}><legend>02 / 约定时间与跑腿费</legend><div className="form-two-cols"><div className="field"><label htmlFor="expect-time">期望送达时间 <span>*</span></label><input id="expect-time" type="datetime-local" value={expectTime} onChange={event => { setExpectTime(event.target.value); clearError("expect_time"); }} aria-invalid={!!errors.expect_time} aria-describedby={errors.expect_time ? "error-expect_time" : "time-help"} />{fieldError("expect_time")}<small id="time-help">按当前设备的本地时间填写，须晚于现在</small></div><div className="field"><label htmlFor="task-fee">跑腿费 <span>*</span></label><div className="money-input"><span>¥</span><input id="task-fee" inputMode="decimal" value={fee} onChange={event => { setFee(event.target.value); clearError("fee"); }} placeholder="例如 5.00" aria-invalid={!!errors.fee} aria-describedby={errors.fee ? "error-fee" : "fee-help"} /></div>{fieldError("fee")}<small id="fee-help">大于0，线下当面结算</small></div></div></fieldset>
    <fieldset disabled={!!pending}><legend>03 / 还有什么需要说明</legend><div className="field"><label htmlFor="item-note">物品说明 <span className="optional">选填</span></label><textarea id="item-note" maxLength={200} rows={4} value={note} onChange={event => { setNote(event.target.value); clearError("item_note"); }} placeholder="说明物品数量、重量或交接注意事项。请勿填写手机号、取件码等隐私信息。" aria-invalid={!!errors.item_note} aria-describedby={errors.item_note ? "error-item_note" : "note-count"} /><span className="character-count" id="note-count">{note.length} / 200</span>{fieldError("item_note")}</div></fieldset>
    <div className="form-submit"><label className="checkbox-label"><input type="checkbox" checked={agreed} onChange={event => { setAgreed(event.target.checked); clearError("agreed"); }} disabled={!!pending} aria-invalid={!!errors.agreed} aria-describedby={errors.agreed ? "error-agreed" : undefined} /><span>我已确认任务仅限校内，物品符合规定，跑腿费线下结算。</span></label>{fieldError("agreed")}<button className="button primary submit-button" type="submit" disabled={!!pending}><Icon name="plus" size={18} />{pending === "create" ? "正在发布…" : "发布任务"}</button><span className="muted form-caption">{API_MODE === "demo" ? "演示任务仅保存在当前浏览器，不会向其他同学发布。" : "发布后任务将进入待接单列表。"}</span></div>
  </form><aside className="form-aside"><div className="how-it-works"><Icon name="file" size={28} /><h2>说清楚，<br />更容易被接单。</h2><p>地点、时间和物品情况越清楚，同学越容易判断是否顺路。</p><ul><li>地点请从校内列表中选择</li><li>时间给对方留出合理余量</li><li>物品说明中不填写敏感信息</li><li>贵重、违禁物品不通过平台运送</li></ul></div><div className="safety-note"><Icon name="shield" /><h3>关于线下结算</h3><p>跑腿费只是双方约定的金额记录，平台不收款、不托管，也不提供在线退款。</p></div>{API_MODE === "demo" && <p className="demo-footnote">当前楼栋为演示地点，真实校园地点由小组确认后统一替换。</p>}</aside></div></>;
}
