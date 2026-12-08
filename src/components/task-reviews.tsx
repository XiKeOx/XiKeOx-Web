"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { API_MODE, formatDate, type Task } from "@/lib/tasks";
import {
  REVIEW_COMMENT_MAX,
  REVIEW_RATINGS,
  REVIEW_TAG_MAX,
  REVIEW_TAG_OPTIONS,
  formatRating,
  ratingLabel,
  type RatingSummary,
  type Review,
  type ReviewTag,
  type TaskReviewView,
} from "@/lib/reviews";
import { Icon } from "./icons";
import { ConfirmButton, RatingStars } from "./ui";

/* 任务互评: 已完成任务展示双方评价与信用汇总, 参与方可提交一次评价。
   只有参与方且任务已完成时才请求接口, 避免公开任务页出现无权访问的错误;
   任务状态变化后按 updated_at 重新拉取, 提交评价后立即呈现。作者: XiKeOx */

type State = { loading: boolean; error: string; data: TaskReviewView | null };

function roleLabel(role: Review["reviewer_role"]) { return role === "publisher" ? "发布者" : "接单者"; }

function SummaryBlock({ title, summary, userId }: { title: string; summary: RatingSummary; userId: string | null }) {
  return <div className="review-summary">
    <span className="review-summary-label">{title}</span>
    <strong>{formatRating(summary.average)}</strong>
    <RatingStars rating={summary.average} />
    <span className="review-summary-count">{summary.count > 0 ? summary.count + " 条评价" : "暂无评价"}</span>
    {userId && <Link className="text-button" href={"/profile/" + encodeURIComponent(userId)}>查看主页</Link>}
  </div>;
}

function ReviewItem({ review }: { review: Review }) {
  return <li className="review-item">
    <div className="review-item-head">
      <Link className="review-author" href={"/profile/" + encodeURIComponent(review.reviewer_id)}>{review.reviewer_name}</Link>
      <span className="review-role">{roleLabel(review.reviewer_role)}</span>
      <RatingStars rating={review.rating} />
      <span className="review-score">{review.rating} 分 · {ratingLabel(review.rating)}</span>
      <time className="review-time" dateTime={review.created_at}>{formatDate(review.created_at)}</time>
    </div>
    {review.tags.length > 0 && <div className="review-tags">{review.tags.map(tag => <span key={tag} className="review-tag">{tag}</span>)}</div>}
    {review.comment && <p className="review-comment">{review.comment}</p>}
  </li>;
}

type FormProps = { orderId: string; onSubmitted: (result: { review: Review; summary: RatingSummary }) => void };

function ReviewForm({ orderId, onSubmitted }: FormProps) {
  const [rating, setRating] = useState(0);
  const [tags, setTags] = useState<ReviewTag[]>([]);
  const [comment, setComment] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  function toggleTag(tag: ReviewTag) {
    setTags(previous => previous.includes(tag) ? previous.filter(item => item !== tag) : previous.length >= REVIEW_TAG_MAX ? previous : [...previous, tag]);
  }

  async function submit() {
    if (pending) return;
    if (!rating) { setMessage("请先选择评分"); return; }
    setPending(true);
    setMessage("");
    try {
      const response = await fetch("/api/tasks/" + encodeURIComponent(orderId) + "/reviews", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating, tags, comment }),
      });
      const payload = await response.json().catch(() => null) as { message?: string; data?: { review?: Review; summary?: RatingSummary } } | null;
      if (!response.ok) throw new Error(payload && typeof payload.message === "string" ? payload.message : "评价提交未完成，请稍后重试");
      const result = payload?.data;
      if (!result?.review || !result.summary) throw new Error("评价返回格式不符合约定");
      onSubmitted({ review: result.review, summary: result.summary });
      setRating(0); setTags([]); setComment("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "评价提交未完成，请稍后重试");
    } finally {
      setPending(false);
    }
  }

  return <div className="review-form">
    <h3>给这次互助一个评价</h3>
    <p className="review-form-hint">评分与标签会汇总到对方的主页，用于后续任务的信任参考。评价提交后不可修改。</p>
    <div className="review-rating-input" role="group" aria-label="选择评分">
      {REVIEW_RATINGS.map(value => <button key={value} type="button" className={value <= rating ? "on" : ""} aria-pressed={value === rating} aria-label={value + " 分 " + ratingLabel(value)} onClick={() => setRating(value)}>
        <svg width={26} height={26} viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.9 6.1 21l1.2-6.5L2.5 9.9 9.1 9 12 3z" fill="currentColor" /></svg>
      </button>)}
      <span className="review-rating-text">{rating ? rating + " 分 · " + ratingLabel(rating) : "点击星星评分"}</span>
    </div>
    <div className="review-tag-input" role="group" aria-label="选择评价标签">
      {REVIEW_TAG_OPTIONS.map(tag => <button key={tag} type="button" className={tags.includes(tag) ? "on" : ""} aria-pressed={tags.includes(tag)} disabled={!tags.includes(tag) && tags.length >= REVIEW_TAG_MAX} onClick={() => toggleTag(tag)}>{tag}</button>)}
      <span className="review-tag-hint">最多选择 {REVIEW_TAG_MAX} 个</span>
    </div>
    <label className="review-comment-label" htmlFor="review-comment">补充说明<span className="optional">选填，最多 {REVIEW_COMMENT_MAX} 字</span></label>
    <textarea id="review-comment" rows={3} maxLength={REVIEW_COMMENT_MAX} value={comment} disabled={pending} placeholder="写下这次互助的真实感受，帮助其他同学判断" onChange={event => setComment(event.target.value)} />
    <div className="review-form-actions">
      <ConfirmButton className="button primary compact" disabled={pending || !rating} onConfirm={() => void submit()} confirmText="确认提交评价">提交评价</ConfirmButton>
      {message && <span className="field-error" role="alert">{message}</span>}
    </div>
  </div>;
}

export function TaskReviews({ task, participant }: { task: Task; participant: boolean }) {
  const visible = API_MODE === "api" && participant && task.status === "已完成";
  const [state, setState] = useState<State>({ loading: false, error: "", data: null });
  const inflight = useRef(false);
  const load = useCallback(async () => {
    /* 定时与回到前台可能同时触发, 只允许一个请求在途 */
    if (!visible || inflight.current) return;
    inflight.current = true;
    setState(previous => ({ loading: true, error: "", data: previous.data }));
    try {
      const response = await fetch("/api/tasks/" + encodeURIComponent(task.order_id) + "/reviews", { credentials: "same-origin", cache: "no-store" });
      /* 无权访问按空态处理, 不向页面暴露错误; 网络与服务端异常才提示并允许重试 */
      if (response.status === 403 || response.status === 404) {
        setState({ loading: false, error: "", data: null });
        return;
      }
      const payload = await response.json().catch(() => null) as { message?: string; data?: TaskReviewView } | null;
      if (!response.ok || !payload?.data) throw new Error(payload && typeof payload.message === "string" ? payload.message : "无法载入评价");
      setState({ loading: false, error: "", data: payload.data });
    } catch (error) {
      setState({ loading: false, error: error instanceof Error ? error.message : "无法载入评价", data: null });
    } finally {
      inflight.current = false;
    }
  }, [visible, task.order_id]);

  useEffect(() => { void load(); }, [load, task.updated_at]);

  /* 对方提交评价不会改变任务状态, 已完成页面停留期间定时与回到前台时重新拉取 */
  useEffect(() => {
    if (!visible) return;
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 60000);
    const onVisible = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [visible, load]);

  if (API_MODE !== "api") {
    if (!participant || task.status !== "已完成") return null;
    return <section className="detail-card"><div className="section-heading"><h2>评价与信用</h2><span className="section-caption">演示模式</span></div><p className="review-empty">演示模式不记录评价与信用数据。</p></section>;
  }

  if (!visible) return null;

  const data = state.data;
  if (!state.loading && !state.error && !data) return null;

  return <section className="detail-card" id="task-reviews">
    <div className="section-heading"><h2>评价与信用</h2><span className="section-caption">双方各评一次，提交后不可修改</span></div>
    {state.loading && !data ? <p className="review-empty" aria-busy="true">正在载入评价信息…</p>
      : state.error ? <p className="field-error" role="alert">{state.error} <button type="button" className="text-button" onClick={() => void load()}>重试</button></p>
        : data ? <>
          <div className="review-summary-grid">
            <SummaryBlock title="发布者" summary={data.summary.publisher} userId={task.publisher_id} />
            <SummaryBlock title="接单者" summary={data.summary.taker} userId={task.taker_id} />
          </div>
          {data.items.length ? <ul className="review-list">{data.items.map(item => <ReviewItem key={item.review_id} review={item} />)}</ul> : <p className="review-empty">双方还没有提交评价。任务结束后，互相的评价会成为下次互助的信任参考。</p>}
          {data.can_review && <ReviewForm orderId={task.order_id} onSubmitted={result => setState({ loading: false, error: "", data: {
            ...data,
            items: [...data.items, result.review],
            mine: result.review,
            can_review: false,
            summary: {
              ...data.summary,
              [result.review.reviewer_role === "publisher" ? "taker" : "publisher"]: result.summary,
            },
          } })} />}
          {!data.can_review && data.mine && data.items.length < 2 && <p className="review-done"><Icon name="check" size={15} />你已提交评价，等待对方评价。</p>}
          {!data.can_review && data.mine && data.items.length >= 2 && <p className="review-done"><Icon name="check" size={15} />双方评价已完成，感谢彼此的信任。</p>}
        </> : null}
  </section>;
}
