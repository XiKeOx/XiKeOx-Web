"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { canAct, formatDate, isOverdue, isParticipant, isSafeImageUrl, money, remainingText, validateProof, type Task } from "@/lib/tasks";
import { getApiTask, reviewNote } from "@/lib/client/tasks-api";
import { useTasks } from "./task-provider";
import { Icon } from "./icons";
import { BackLink, ConfirmButton, EmptyState, StatusBadge, TypeIcon } from "./ui";
import { TaskReviews } from "./task-reviews";
import { TaskTimeline } from "./task-timeline";

function editHref(task: Task, base = "") { return base + "/tasks/" + encodeURIComponent(task.order_id) + "/edit"; }

/* 内联信用: 详情页展示对方的评价均分, 帮助接单前判断; 无评价时不占位 */
function UserCredit({ userId }: { userId: string }) {
  const { mode } = useTasks();
  const [summary, setSummary] = useState<{ average: number; count: number }>();
  useEffect(() => {
    if (mode !== "api") return;
    let alive = true;
    fetch("/api/users/" + encodeURIComponent(userId) + "/profile", { credentials: "same-origin", cache: "no-store" })
      .then(response => response.ok ? response.json() : null)
      .then(payload => {
        const rating = payload?.data?.rating;
        if (alive && rating && Number.isFinite(Number(rating.average)) && Number.isFinite(Number(rating.count))) {
          setSummary({ average: Number(rating.average), count: Number(rating.count) });
        }
      })
      .catch(() => { /* 信用读取失败不影响任务详情 */ });
    return () => { alive = false; };
  }, [userId, mode]);
  if (mode !== "api" || !summary || summary.count <= 0) return null;
  return <Link className="credit-inline" href={"/profile/" + encodeURIComponent(userId)} aria-label={"信用评分 " + summary.average.toFixed(1) + " 分, 共 " + summary.count + " 条评价"}>
    <span aria-hidden="true">★</span>{summary.average.toFixed(1)}<small>{summary.count} 条</small>
  </Link>;
}

function TaskActions({ task }: { task: Task }) {
  const { mode, base, user, pending, act, notify } = useTasks();
  const router = useRouter();
  const [proof, setProof] = useState<File>();
  const [proofError, setProofError] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  const [openingChat, setOpeningChat] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const reasonInput = useRef<HTMLTextAreaElement>(null);
  const busy = !!pending;
  const owner = task.publisher_id === user?.user_id;
  async function deliver() {
    const invalid = validateProof(proof);
    if (invalid) { setProofError(invalid); input.current?.focus(); return; }
    if (await act(task.order_id, "deliver", proof)) { setProof(undefined); setProofError(""); }
  }
  async function openChat() {
    if (mode !== "api" || openingChat) return;
    setOpeningChat(true);
    try {
      const response = await fetch("/api/tasks/" + encodeURIComponent(task.order_id) + "/conversation", { credentials: "same-origin", cache: "no-store" });
      const payload = await response.json().catch(() => null) as { data?: { conversation_id?: unknown }; message?: unknown } | null;
      const conversationId = payload?.data?.conversation_id;
      if (!response.ok || typeof conversationId !== "string") {
        throw new Error(typeof payload?.message === "string" ? payload.message : "无法打开会话，请稍后重试");
      }
      router.push("/messages/" + encodeURIComponent(conversationId));
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "无法打开会话，请稍后重试", "error");
    } finally {
      setOpeningChat(false);
    }
  }
  async function cancel() {
    if (!reason.trim() || reason.trim().length > 200) { notify("请填写1—200字的取消原因", "error"); reasonInput.current?.focus(); return; }
    if (await act(task.order_id, "cancel", reason.trim())) setCancelling(false);
  }
  return <section className="detail-actions"><h2>下一步</h2>
    {canAct(task, user, "claim") && <><p>确认取送地点与时间适合自己，再接下这份小忙。</p><ConfirmButton onConfirm={() => void act(task.order_id, "claim")} disabled={busy} confirmText="确认接下这单">接下这单<Icon name="arrow" size={17} /></ConfirmButton></>}
    {canAct(task, user, "start") && <><p>已完成取件？更新进度，让发布者知道你已经出发。</p><ConfirmButton onConfirm={() => void act(task.order_id, "start")} disabled={busy} confirmText="确认已经取件">已取件，开始配送</ConfirmButton></>}
    {canAct(task, user, "deliver") && <><p>送达后上传交接位置照片，再交由发布者确认。</p><label className="upload-zone" htmlFor="delivery-proof"><Icon name="upload" size={24} /><strong>{proof ? proof.name : "选择送达凭证"}</strong><span>JPG / PNG / WebP，最大5MB</span></label><input ref={input} id="delivery-proof" className="proof-input" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} aria-invalid={!!proofError} aria-describedby="proof-help" onChange={event => { const file = event.target.files?.[0]; const invalid = validateProof(file); setProof(file); setProofError(file ? invalid || "" : ""); }} />{proofError && <p className="field-error" role="alert">{proofError}</p>}<small id="proof-help">照片请避开人脸、姓名、手机号和取件码。</small><ConfirmButton onConfirm={() => void deliver()} disabled={busy || !proof || !!proofError} confirmText="确认提交送达凭证">提交凭证，标记送达</ConfirmButton></>}
    {canAct(task, user, "confirm") && <><p>请核对物品和送达照片，确认后任务即结束。费用线下结算。</p><ConfirmButton onConfirm={() => void act(task.order_id, "confirm")} disabled={busy || !task.proof_url || !isSafeImageUrl(task.proof_url)} confirmText="确认物品已收到">确认收到，完成任务</ConfirmButton>{!task.proof_url && <p className="field-error">尚无送达凭证，请联系接单同学补充。</p>}</>}
    {task.status === "待审核" && <p>任务已提交，正在等待审核员审核。审核通过后会出现在任务大厅。</p>}
    {owner && task.status === "待审核" && <Link className="button secondary compact" href={editHref(task, base)}>修改任务内容<Icon name="arrow" size={16} /></Link>}
    {task.status === "已驳回" && <p>任务已被驳回，请按驳回原因修改后重新提交。</p>}
    {owner && task.status === "已驳回" && <Link className="button primary" href={editHref(task, base)}>修改后重新提交<Icon name="arrow" size={17} /></Link>}
    {owner && task.status === "待接单" && <p>审核已通过，任务已进入大厅，等待顺路的同学接单。</p>}
    {owner && ["已接单", "进行中"].includes(task.status) && <p>{task.status === "已接单" ? "已有同学接单，等待取件并更新进度。" : "接单同学正在配送，请耐心等待送达凭证。"}</p>}
    {task.taker_id === user?.user_id && task.status === "待确认" && <p>已提交送达凭证，等待发布者核对并确认完成。</p>}
    {task.status === "已完成" && <p className="completion-note"><Icon name="check" />这份小忙已完成。感谢彼此的信任，费用请线下当面结算。</p>}
    {task.status === "已取消" && <p>该任务已取消，无法继续操作。</p>}
    {task.status === "待接单" && !owner && !canAct(task, user, "claim") && <p>当前账号暂时无法接取此任务，请确认账号状态与校内认证。</p>}
    {canAct(task, user, "cancel") && <div className="cancel-area">{cancelling ? <><label htmlFor="cancel-reason">取消原因 <span className="muted">必填，最多200字</span></label><textarea ref={reasonInput} id="cancel-reason" rows={3} maxLength={200} value={reason} disabled={busy} onChange={event => setReason(event.target.value)} placeholder="说明取消原因，方便对方了解情况" /><div className="action-row"><ConfirmButton className="button danger" disabled={busy} onConfirm={() => void cancel()} confirmText="确认取消任务">取消任务</ConfirmButton><button className="button secondary" type="button" disabled={busy} onClick={() => setCancelling(false)}>继续任务</button></div></> : <button className="text-button danger-text" type="button" disabled={busy} onClick={() => { setCancelling(true); requestAnimationFrame(() => reasonInput.current?.focus()); }}>需要取消这个任务？</button>}</div>}
    {mode === "api" && isParticipant(task, user) && task.taker_id && task.status !== "待审核" && task.status !== "已驳回" && <div className="action-row"><button className="button secondary compact" type="button" disabled={busy || openingChat} onClick={() => void openChat()}><Icon name="send" size={15} />{openingChat ? "正在打开…" : owner ? "联系接单同学" : "联系发布者"}</button></div>}
    {task.status === "进行中" && isParticipant(task, user) && <small className="action-hint">配送中无法自行取消，如有异常请提交工单或联系管理员处理。</small>}
    {pending === task.order_id && <p className="muted" role="status">正在保存，请稍候…</p>}
  </section>;
}

export function TaskDetailView({ id }: { id: string }) {
  const { mode, base, tasks, user, loading, refreshing } = useTasks();
  const [remote, setRemote] = useState<{ key: string; task?: Task; error?: string }>();
  const [retry, setRetry] = useState(0);
  const key = `${id}:${user?.user_id || ""}`;
  const cached = tasks.find(task => task.order_id === id);
  useEffect(() => {
    /* 列表不返回物品说明与送达凭证, 进详情页时以详情接口为准 */
    if (mode !== "api" || !user) return;
    let disposed = false;
    void getApiTask(id).then(task => { if (!disposed) setRemote({ key, task }); }).catch(error => { if (!disposed) setRemote({ key, error: error instanceof Error ? error.message : "无法载入任务" }); });
    return () => { disposed = true; };
  }, [id, key, user, retry, mode]);
  /* 详情接口结果与列表缓存可能不同步, 取更新时间较新的一份, 保证操作后立即看到新状态 */
  const detail = remote?.key === key ? remote.task : undefined;
  const task = detail && (!cached || Date.parse(detail.updated_at) >= Date.parse(cached.updated_at)) ? detail : cached;
  const failure = remote?.key === key ? remote.error : undefined;
  if (loading || (mode === "api" && !task && !failure && user)) return <><BackLink href={base + "/tasks"} /><div className="empty-state" aria-busy="true">正在载入任务详情…</div></>;
  if (!task || (!isParticipant(task, user) && task.status !== "待接单")) return <><BackLink href={base + "/tasks"} /><EmptyState icon="shield" title={failure ? "任务暂时无法载入" : "任务不存在或无权查看"} description={failure || "任务可能已被移除，或你不是该任务的参与者。"} action={failure ? <button className="button secondary" disabled={refreshing} onClick={() => { setRemote(undefined); setRetry(value => value + 1); }}>重试</button> : <Link className="button secondary" href={base + "/tasks"}>返回任务大厅</Link>} /></>;
  const participant = isParticipant(task, user);
  const owner = task.publisher_id === user?.user_id;
  const rejected = task.status === "已驳回";
  const cancelled = task.status === "已取消";
  /* 审核状态并入进度条, 已驳回与已取消单独展示结论 */
  const steps = ["待审核", "待接单", "已接单", "进行中", "待确认", "已完成"];
  const index = rejected || cancelled ? -1 : steps.indexOf(task.status);
  const reportHref = `/tickets/new?type=report&taskId=${encodeURIComponent(task.order_id)}`;
  const disputeHref = `/tickets/new?type=dispute&taskId=${encodeURIComponent(task.order_id)}`;
  /* 争议仅任务参与方且已有接单者时可发起 */
  const canDispute = participant && !!task.taker_id && !["待审核", "已驳回"].includes(task.status);
  return <><BackLink href={base + "/tasks"} /><div className="detail-heading"><div className="detail-title"><TypeIcon type={task.order_type} size={28} /><div><span className="eyebrow">{participant ? "TASK DETAILS" : "PUBLIC TASK PREVIEW"}</span><h1>{task.title}</h1></div></div><StatusBadge status={task.status} /></div>
    {!participant && <div className="notice-strip"><Icon name="shield" size={18} /><span>当前为公开任务摘要。参与者可查看完整物品说明和送达凭证。</span></div>}
    {task.status === "待审核" && <div className="notice-strip"><Icon name="info" size={18} /><span>该任务正在等待审核，审核通过后才会出现在任务大厅。</span></div>}
    {rejected && <div className="notice-strip"><Icon name="shield" size={18} /><span>该任务已被审核驳回，发布者可修改后重新提交。</span></div>}
    {isOverdue(task) && <div className="notice-strip overdue"><Icon name="clock" size={18} /><span>已超过约定的期望送达时间。请双方及时沟通；如果确实无法完成，任务参与方可提交工单交由管理员处理。</span></div>}
    <div className="detail-layout"><div className="detail-main"><section className="detail-card"><div className="section-heading"><h2>取送信息</h2><span className="category-tag">{task.order_type}</span></div><div className="detail-route"><div><span className="route-endpoint from">取</span><div><small>{task.order_type === "代买" ? "购买地点" : "取件地点"}</small><strong>{task.pickup_location}</strong></div></div><span className="detail-route-line" /><div><span className="route-endpoint to">送</span><div><small>送达地点</small><strong>{task.delivery_location}</strong></div></div></div><dl className="detail-meta"><div><dt>期望送达</dt><dd><time dateTime={task.expect_time}>{formatDate(task.expect_time)}</time></dd></div><div><dt>任务发布者</dt><dd>{mode === "api" ? <Link className="profile-link" href={"/profile/" + encodeURIComponent(task.publisher_id)}>{task.publisher_name}</Link> : <span>{task.publisher_name}</span>}{(!participant || task.status !== "已完成") && <UserCredit userId={task.publisher_id} />}</dd></div>{task.taker_name && task.taker_id && <div><dt>接单跑腿员</dt><dd>{mode === "api" ? <Link className="profile-link" href={"/profile/" + encodeURIComponent(task.taker_id)}>{task.taker_name}</Link> : <span>{task.taker_name}</span>}{(!participant || task.status !== "已完成") && <UserCredit userId={task.taker_id} />}</dd></div>}<div><dt>任务编号</dt><dd>{task.order_id}</dd></div><div><dt>发布时间</dt><dd>{formatDate(task.created_at)}</dd></div></dl>{participant && <div className="detail-note"><h3>物品说明</h3><p>{task.item_note || "发布者未填写额外说明。"}</p></div>}</section>
      <section className="detail-card"><div className="section-heading"><h2>任务进度</h2><span className="section-caption">{rejected ? "审核未通过" : cancelled ? "流程已结束" : task.status === "待审核" ? "等待审核" : "按实际操作更新"}</span></div>{cancelled ? <div className="cancelled-note"><StatusBadge status={task.status} />{participant && <p>取消原因：{task.cancel_reason || "未提供原因"}</p>}</div> : rejected ? <div className="cancelled-note"><StatusBadge status={task.status} /><p>驳回原因：{reviewNote(task) || "审核员未填写驳回原因"}</p>{owner && <p><Link className="button secondary compact" href={editHref(task, base)}>修改后重新提交</Link></p>}</div> : <ol className="progress-steps">{steps.map((step, i) => <li key={step} className={i < index ? "passed" : i === index ? "current" : ""}><span>{i < index ? <Icon name="check" size={15} /> : String(i + 1).padStart(2, "0")}</span><strong>{step}</strong></li>)}</ol>}{["已接单", "进行中", "待确认"].includes(task.status) && <p className={"countdown-note" + (isOverdue(task) ? " overdue" : "")}><Icon name="clock" size={15} />{remainingText(task.expect_time)}</p>}
        <p className="updated-at">最近更新：{formatDate(task.updated_at)}</p>
        {participant && mode === "api" && <TaskTimeline orderId={task.order_id} version={task.updated_at} />}{mode === "api" && <div className="detail-note"><h3>举报与争议</h3><p>如发现虚假信息、违规物品或骚扰内容，可提交举报工单交由审核员处理。<Link className="text-button danger-text" href={reportHref}>举报这个任务</Link></p>{canDispute && <p>对取送过程或费用结算有异议时，任务参与方可发起争议工单交由管理员处理。<Link className="text-button danger-text" href={disputeHref}>发起任务争议</Link></p>}</div>}</section>
      {participant && task.proof_url && <section className="detail-card"><div className="section-heading"><h2>送达凭证</h2><span className="section-caption">仅任务参与者可见</span></div>{isSafeImageUrl(task.proof_url) ? <Image src={task.proof_url} alt="接单同学提交的送达位置凭证" width={900} height={600} unoptimized className="proof-image" /> : <p className="field-error">凭证地址不可用，请联系接单同学核验。</p>}</section>}
      <TaskReviews task={task} participant={participant} />
    </div><aside className="detail-aside"><section className="reward-panel"><span>约定跑腿费</span><strong><small>¥</small>{money(task.fee)}</strong><p>线下当面结算</p><span className="reward-note"><Icon name="shield" size={15} />平台不收款、不托管费用</span></section><TaskActions key={`${id}:${user?.user_id}`} task={task} /></aside></div>
  </>;
}
