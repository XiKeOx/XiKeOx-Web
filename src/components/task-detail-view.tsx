"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { API_MODE, canAct, formatDate, isParticipant, isSafeImageUrl, money, validateProof, type Task } from "@/lib/tasks";
import { getApiTask } from "@/lib/client/tasks-api";
import { useTasks } from "./task-provider";
import { Icon } from "./icons";
import { BackLink, ConfirmButton, EmptyState, StatusBadge, TypeIcon } from "./ui";

function TaskActions({ task }: { task: Task }) {
  const { user, pending, act, notify } = useTasks();
  const [proof, setProof] = useState<File>();
  const [proofError, setProofError] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const reasonInput = useRef<HTMLTextAreaElement>(null);
  const busy = !!pending;
  async function deliver() {
    const invalid = validateProof(proof);
    if (invalid) { setProofError(invalid); input.current?.focus(); return; }
    if (await act(task.order_id, "deliver", proof)) { setProof(undefined); setProofError(""); }
  }
  async function cancel() {
    if (!reason.trim() || reason.trim().length > 200) { notify("请填写1—200字的取消原因", "error"); reasonInput.current?.focus(); return; }
    if (await act(task.order_id, "cancel", reason.trim())) setCancelling(false);
  }
  return <section className="detail-actions"><h2>下一步</h2>
    {canAct(task, user, "claim") && <><p>确认取送地点与时间适合自己，再接下这份小忙。</p><ConfirmButton onConfirm={() => void act(task.order_id, "claim")} disabled={busy} confirmText="确认接下这单">接下这单<Icon name="arrow" size={17} /></ConfirmButton></>}
    {canAct(task, user, "start") && <><p>已完成取件？更新进度，让发布者知道你已经出发。</p><ConfirmButton onConfirm={() => void act(task.order_id, "start")} disabled={busy} confirmText="确认已经取件">已取件，开始配送</ConfirmButton></>}
    {canAct(task, user, "deliver") && <><p>送达后上传交接位置照片，再交由发布者确认。</p><label className="upload-zone" htmlFor="delivery-proof"><Icon name="upload" size={24} /><strong>{proof ? proof.name : "选择送达凭证"}</strong><span>JPG / PNG / WebP，最大5MB</span></label><input ref={input} id="delivery-proof" className="proof-input" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} aria-invalid={!!proofError} aria-describedby="proof-help" onChange={event => { const file = event.target.files?.[0]; const invalid = validateProof(file); setProof(file); setProofError(file ? invalid || "" : ""); }} />{proofError && <p className="field-error" role="alert">{proofError}</p>}<small id="proof-help">照片请避开人脸、姓名、手机号和取件码。</small><ConfirmButton onConfirm={() => void deliver()} disabled={busy || !proof || !!proofError} confirmText="确认提交送达凭证">提交凭证，标记送达</ConfirmButton></>}
    {canAct(task, user, "confirm") && <><p>请核对物品和送达照片，确认后任务即结束。费用线下结算。</p><ConfirmButton onConfirm={() => void act(task.order_id, "confirm")} disabled={busy || !task.proof_url || !isSafeImageUrl(task.proof_url)} confirmText="确认物品已收到">确认收到，完成任务</ConfirmButton>{!task.proof_url && <p className="field-error">尚无送达凭证，请联系跑腿员补充。</p>}</>}
    {task.publisher_id === user?.user_id && task.status === "待接单" && <p>任务已进入大厅，等待顺路的同学接单。</p>}
    {task.publisher_id === user?.user_id && ["已接单", "进行中"].includes(task.status) && <p>{task.status === "已接单" ? "跑腿员已经接单，等待取件并更新进度。" : "跑腿员正在配送，请耐心等待送达凭证。"}</p>}
    {task.taker_id === user?.user_id && task.status === "待确认" && <p>已提交送达凭证，等待发布者核对并确认完成。</p>}
    {task.status === "已完成" && <p className="completion-note"><Icon name="check" />这份小忙已完成。感谢彼此的信任，费用请线下当面结算。</p>}
    {task.status === "已取消" && <p>该任务已取消，无法继续操作。</p>}
    {!isParticipant(task, user) && !canAct(task, user, "claim") && <p>{user?.role === "publisher" ? "当前为发布者身份。跑腿员认证后可以接取任务。" : "当前身份无法操作此任务。"}</p>}
    {canAct(task, user, "cancel") && <div className="cancel-area">{cancelling ? <><label htmlFor="cancel-reason">取消原因 <span className="muted">必填，最多200字</span></label><textarea ref={reasonInput} id="cancel-reason" rows={3} maxLength={200} value={reason} disabled={busy} onChange={event => setReason(event.target.value)} placeholder="说明取消原因，方便对方了解情况" /><div className="action-row"><ConfirmButton className="button danger" disabled={busy} onConfirm={() => void cancel()} confirmText="确认取消任务">取消任务</ConfirmButton><button className="button secondary" type="button" disabled={busy} onClick={() => setCancelling(false)}>继续任务</button></div></> : <button className="text-button danger-text" type="button" disabled={busy} onClick={() => { setCancelling(true); requestAnimationFrame(() => reasonInput.current?.focus()); }}>需要取消这个任务？</button>}</div>}
    {task.status === "进行中" && isParticipant(task, user) && <small className="action-hint">配送中无法自行取消，如有异常请联系小组管理员处理。</small>}
    {pending === task.order_id && <p className="muted" role="status">正在保存，请稍候…</p>}
  </section>;
}

export function TaskDetailView({ id }: { id: string }) {
  const { tasks, user, loading, refreshing } = useTasks();
  const [remote, setRemote] = useState<{ key: string; task?: Task; error?: string }>();
  const [retry, setRetry] = useState(0);
  const key = `${id}:${user?.user_id || ""}`;
  const cached = tasks.find(task => task.order_id === id);
  useEffect(() => {
    if (API_MODE !== "api" || loading || !user || cached) return;
    let disposed = false;
    void getApiTask(id).then(task => { if (!disposed) setRemote({ key, task }); }).catch(error => { if (!disposed) setRemote({ key, error: error instanceof Error ? error.message : "无法载入任务" }); });
    return () => { disposed = true; };
  }, [id, key, user, loading, cached, retry]);
  const task = cached || (remote?.key === key ? remote.task : undefined);
  const failure = remote?.key === key ? remote.error : undefined;
  if (loading || (!task && API_MODE === "api" && !failure && user)) return <><BackLink /><div className="empty-state" aria-busy="true">正在载入任务详情…</div></>;
  if (!task || (!isParticipant(task, user) && task.status !== "待接单")) return <><BackLink /><EmptyState icon="shield" title={failure ? "任务暂时无法载入" : "任务不存在或无权查看"} description={failure || "任务可能已被移除，或你不是该任务的参与者。"} action={failure ? <button className="button secondary" disabled={refreshing} onClick={() => { setRemote(undefined); setRetry(value => value + 1); }}>重试</button> : <Link className="button secondary" href="/tasks">返回任务大厅</Link>} /></>;
  const participant = isParticipant(task, user);
  const steps = ["待接单", "已接单", "进行中", "待确认", "已完成"];
  const index = steps.indexOf(task.status);
  return <><BackLink /><div className="detail-heading"><div className="detail-title"><TypeIcon type={task.order_type} size={28} /><div><span className="eyebrow">{participant ? "TASK DETAILS" : "PUBLIC TASK PREVIEW"}</span><h1>{task.title}</h1></div></div><StatusBadge status={task.status} /></div>
    {!participant && <div className="notice-strip"><Icon name="shield" size={18} /><span>当前为公开任务摘要。参与者可查看完整物品说明和送达凭证。</span></div>}
    <div className="detail-layout"><div className="detail-main"><section className="detail-card"><div className="section-heading"><h2>取送信息</h2><span className="category-tag">{task.order_type}</span></div><div className="detail-route"><div><span className="route-endpoint from">取</span><div><small>{task.order_type === "代买" ? "购买地点" : "取件地点"}</small><strong>{task.pickup_location}</strong></div></div><span className="detail-route-line" /><div><span className="route-endpoint to">送</span><div><small>送达地点</small><strong>{task.delivery_location}</strong></div></div></div><dl className="detail-meta"><div><dt>期望送达</dt><dd><time dateTime={task.expect_time}>{formatDate(task.expect_time)}</time></dd></div><div><dt>任务发布者</dt><dd>{task.publisher_name}</dd></div>{task.taker_name && <div><dt>接单跑腿员</dt><dd>{task.taker_name}</dd></div>}<div><dt>任务编号</dt><dd>{task.order_id}</dd></div><div><dt>发布时间</dt><dd>{formatDate(task.created_at)}</dd></div></dl>{participant && <div className="detail-note"><h3>物品说明</h3><p>{task.item_note || "发布者未填写额外说明。"}</p></div>}</section>
      <section className="detail-card"><div className="section-heading"><h2>任务进度</h2><span className="section-caption">{task.status === "已取消" ? "流程已结束" : "按实际操作更新"}</span></div>{task.status === "已取消" ? <div className="cancelled-note"><StatusBadge status={task.status} />{participant && <p>取消原因：{task.cancel_reason || "未提供原因"}</p>}</div> : <ol className="progress-steps">{steps.map((step, i) => <li key={step} className={i < index ? "passed" : i === index ? "current" : ""}><span>{i < index ? <Icon name="check" size={15} /> : String(i + 1).padStart(2, "0")}</span><strong>{step}</strong></li>)}</ol>}<p className="updated-at">最近更新：{formatDate(task.updated_at)}</p></section>
      {participant && task.proof_url && <section className="detail-card"><div className="section-heading"><h2>送达凭证</h2><span className="section-caption">仅任务参与者可见</span></div>{isSafeImageUrl(task.proof_url) ? <Image src={task.proof_url} alt="跑腿员提交的送达位置凭证" width={900} height={600} unoptimized className="proof-image" /> : <p className="field-error">凭证地址不可用，请联系跑腿员核验。</p>}</section>}
    </div><aside className="detail-aside"><section className="reward-panel"><span>约定跑腿费</span><strong><small>¥</small>{money(task.fee)}</strong><p>线下当面结算</p><span className="reward-note"><Icon name="shield" size={15} />平台不收款、不托管费用</span></section><TaskActions key={`${id}:${user?.user_id}`} task={task} /></aside></div>
  </>;
}
