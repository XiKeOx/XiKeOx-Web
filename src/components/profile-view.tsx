"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { API_MODE, formatDate } from "@/lib/tasks";
import { ROLE_LABELS } from "@/lib/roles";
import { formatRating, ratingLabel, type PublicProfile } from "@/lib/reviews";
import { currentDemoUser, readDemo } from "@/lib/client/demo";
import { Icon } from "./icons";
import { BackLink, EmptyState, RatingStars } from "./ui";

/* 个人主页: 接口模式读取服务端信用汇总, 演示模式按本地演示任务统计数量。
   页面不展示学号与联系方式, 只保留互助所需的昵称, 角色与评价信息。作者: XiKeOx */

function demoProfile(userId: string): PublicProfile | null {
  const state = readDemo();
  const tasks = state.tasks;
  const known = tasks.some(task => task.publisher_id === userId || task.taker_id === userId);
  if (!known) return null;
  const name = tasks.find(task => task.publisher_id === userId)?.publisher_name || tasks.find(task => task.taker_id === userId)?.taker_name || "演示同学";
  return {
    display_name: name,
    role: "user",
    status: "active",
    created_at: "2026-09-01T00:00:00.000Z",
    stats: {
      published: tasks.filter(task => task.publisher_id === userId).length,
      published_done: tasks.filter(task => task.publisher_id === userId && task.status === "已完成").length,
      taken: tasks.filter(task => task.taker_id === userId).length,
      taken_done: tasks.filter(task => task.taker_id === userId && task.status === "已完成").length,
      cancelled: tasks.filter(task => task.status === "已取消" && task.cancel_by === userId).length,
      expired: 0,
    },
    rating: { average: 0, count: 0, as_publisher: { average: 0, count: 0 }, as_taker: { average: 0, count: 0 }, distribution: [5, 4, 3, 2, 1].map(value => ({ rating: value, count: 0 })), tags: [] },
    recent_reviews: [],
    relation: currentDemoUser().user_id === userId ? "self" : "visitor",
  };
}

function Stat({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return <div className="profile-stat"><span>{label}</span><strong>{value}</strong>{hint && <small>{hint}</small>}</div>;
}

function completionRate(done: number, total: number): string {
  if (!total) return "—";
  return Math.round((done / total) * 100) + "%";
}

export function ProfileView({ userId }: { userId: string }) {
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    if (API_MODE !== "api") {
      try {
        const local = demoProfile(userId);
        if (!local) setError("演示数据中没有这个账号的记录。");
        else setProfile(local);
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : "无法读取演示数据");
      } finally {
        setLoading(false);
      }
      return () => { alive = false; };
    }
    fetch("/api/users/" + encodeURIComponent(userId) + "/profile", { credentials: "same-origin", cache: "no-store" })
      .then(async response => {
        const payload = await response.json().catch(() => null) as { data?: PublicProfile; message?: string } | null;
        if (!response.ok || !payload?.data) throw new Error(payload && typeof payload.message === "string" ? payload.message : "无法载入个人主页");
        if (alive) { setProfile(payload.data); setError(""); }
      })
      .catch(failure => { if (alive) setError(failure instanceof Error ? failure.message : "无法载入个人主页"); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [userId]);

  if (loading) return <><BackLink /><div className="empty-state" aria-busy="true">正在载入个人主页…</div></>;

  if (!profile) return <><BackLink /><EmptyState icon="person" title="没有找到这个账号" description={error || "账号可能已被移除，或链接不完整。"} action={<Link className="button secondary" href="/tasks">返回任务大厅</Link>} /></>;

  const rating = profile.rating;
  const maxCount = Math.max(1, ...rating.distribution.map(item => item.count));
  const relationHint = profile.relation === "self"
    ? "这是你自己主页上的公开信息。"
    : profile.relation === "participant"
      ? "你们完成过共同任务。"
      : profile.relation === "staff"
        ? "你以处理角色查看该主页。"
        : "对方还没有与你共同完成的任务，评价仅供参考。";

  return <>
    <BackLink />
    <div className="profile-head">
      <span className="profile-avatar" aria-hidden="true">{profile.display_name.slice(0, 1)}</span>
      <div className="profile-identity">
        <p className="eyebrow">CAMPUS HELPER</p>
        <h1>{profile.display_name}</h1>
        <div className="profile-tags">
          <span className={`role-chip role-${profile.role}`}>{ROLE_LABELS[profile.role]}</span>
          {profile.status === "disabled" && <span className="role-chip role-disabled">账号已停用</span>}
          <span className="profile-meta">加入于 {formatDate(profile.created_at)}</span>
        </div>
        <p className="profile-relation"><Icon name="shield" size={15} />{relationHint}</p>
      </div>
      <div className="profile-score">
        <span>互助信用</span>
        <strong>{formatRating(rating.average)}</strong>
        <RatingStars rating={rating.average} size={16} />
        <small>{rating.count > 0 ? rating.count + " 条评价" : "暂无评价"}</small>
        {rating.count > 0 && <div className="profile-role-scores">
          <span>发布者 {formatRating(rating.as_publisher.average)}（{rating.as_publisher.count}）</span>
          <span>接单者 {formatRating(rating.as_taker.average)}（{rating.as_taker.count}）</span>
        </div>}
      </div>
    </div>

    <div className="profile-grid">
      <section className="profile-card">
        <div className="section-heading"><h2>互助记录</h2><span className="section-caption">统计截至当前</span></div>
        <div className="profile-stats">
          <Stat label="发布任务" value={profile.stats.published} />
          <Stat label="发布完成" value={profile.stats.published_done} hint={"完成率 " + completionRate(profile.stats.published_done, profile.stats.published)} />
          <Stat label="接取任务" value={profile.stats.taken} />
          <Stat label="接取完成" value={profile.stats.taken_done} hint={"完成率 " + completionRate(profile.stats.taken_done, profile.stats.taken)} />
          <Stat label="本人取消" value={profile.stats.cancelled} hint="不含超时下架" />
          <Stat label="超时下架" value={profile.stats.expired} hint="超过期望送达未接单" />
        </div>
        <p className="profile-note">统计只包含本平台的取送任务，不含工单与其他账号操作。平台不经手资金，费用由双方线下结算。</p>
      </section>

      <section className="profile-card">
        <div className="section-heading"><h2>评分分布</h2><span className="section-caption">{rating.count > 0 ? "共 " + rating.count + " 条评价" : "暂无评价"}</span></div>
        {rating.count > 0 ? <>
          <div className="rating-bars">
            {rating.distribution.map(item => <div className="rating-bar" key={item.rating}>
              <span className="rating-bar-label">{item.rating} 星</span>
              <span className="rating-bar-track"><span style={{ width: Math.round((item.count / maxCount) * 100) + "%" }} /></span>
              <span className="rating-bar-count">{item.count}</span>
            </div>)}
          </div>
          {rating.tags.length > 0 && <div className="profile-tag-cloud" aria-label="高频评价标签">{rating.tags.map(item => <span key={item.tag} className="review-tag">{item.tag}<b>{item.count}</b></span>)}</div>}
        </> : <p className="profile-note">任务完成后，双方互评的评分会汇总在这里，作为后续互助的信任参考。</p>}
      </section>
    </div>

    <section className="profile-card profile-reviews">
      <div className="section-heading"><h2>最近评价</h2><span className="section-caption">最多显示 5 条</span></div>
      {profile.recent_reviews.length ? <ul className="review-list">{profile.recent_reviews.map(review => <li className="review-item" key={review.review_id}>
        <div className="review-item-head">
          <Link className="review-author" href={"/profile/" + encodeURIComponent(review.reviewer_id)}>{review.reviewer_name}</Link>
          <span className="review-role">{review.reviewer_role === "publisher" ? "发布者" : "接单者"}</span>
          <RatingStars rating={review.rating} />
          <span className="review-score">{review.rating} 分 · {ratingLabel(review.rating)}</span>
          <time className="review-time" dateTime={review.created_at}>{formatDate(review.created_at)}</time>
        </div>
        {review.tags.length > 0 && <div className="review-tags">{review.tags.map(tag => <span key={tag} className="review-tag">{tag}</span>)}</div>}
        {review.comment && <p className="review-comment">{review.comment}</p>}
      </li>)}</ul> : <p className="profile-note">还没有收到评价。完成一次任务后，对方的评价会出现在这里。</p>}
    </section>
  </>;
}
