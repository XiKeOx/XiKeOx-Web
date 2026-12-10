import type { QueryResultRow } from "pg";
import { getPool } from "./db";
import { ApiError } from "./api";
import { ratingSummaries } from "./task-review-service";
import type { Role } from "../roles";
import { isReviewTag, type PublicProfile, type Review, type ReviewTag } from "../reviews";

/* 用户公开主页: 汇总参与求助的数量与互评结果, 供求助参与方判断是否接单或交付。
   对外只展示昵称与信用信息, 不展示学号与联系方式; 角色仅用于展示职责。作者: XiKeOx */

const USER_ID_PATTERN = /^[A-Za-z0-9_-]{4,32}$/;


type ProfileRow = QueryResultRow & {
  display_name: string;
  role: Role;
  status: "active" | "disabled";
  created_at: Date;
  published: number;
  published_done: number;
  taken: number;
  taken_done: number;
  cancelled: number;
  expired: number;
};

const PROFILE_SQL =
  "SELECT u.user_id, u.display_name, u.role, u.status, u.created_at,"
  + " (SELECT count(*)::int FROM tasks t WHERE t.publisher_id = u.user_id) AS published,"
  + " (SELECT count(*)::int FROM tasks t WHERE t.publisher_id = u.user_id AND t.status = '已完成') AS published_done,"
  + " (SELECT count(*)::int FROM tasks t WHERE t.taker_id = u.user_id) AS taken,"
  + " (SELECT count(*)::int FROM tasks t WHERE t.taker_id = u.user_id AND t.status = '已完成') AS taken_done,"
  + " (SELECT count(*)::int FROM tasks t WHERE t.status = '已取消' AND t.cancel_by = u.user_id"
  + " AND NOT EXISTS (SELECT 1 FROM task_events e WHERE e.order_id = t.order_id"
  + " AND (e.action = 'review.takedown' OR (e.action = 'cancel' AND COALESCE(e.detail->>'admin', 'false') = 'true')))) AS cancelled,"
  + " (SELECT count(*)::int FROM tasks t WHERE t.status = '已取消' AND (t.publisher_id = u.user_id OR t.taker_id = u.user_id)"
  + " AND EXISTS (SELECT 1 FROM task_events e WHERE e.order_id = t.order_id AND e.action = 'expire')) AS expired"
  + " FROM users u WHERE u.user_id = $1";

async function relationWith(viewerId: string, viewerRole: Role, targetId: string): Promise<PublicProfile["relation"]> {
  if (viewerId === targetId) return "self";
  if (viewerRole === "reviewer" || viewerRole === "admin" || viewerRole === "developer") return "staff";
  const result = await getPool().query(
    "SELECT 1 FROM tasks WHERE (publisher_id = $1 AND taker_id = $2) OR (publisher_id = $2 AND taker_id = $1) LIMIT 1",
    [viewerId, targetId],
  );
  return result.rowCount ? "participant" : "visitor";
}

async function ratingDetail(targetId: string): Promise<PublicProfile["rating"]> {
  const [summary, byRole, distribution, tags] = await Promise.all([
    ratingSummaries([targetId]),
    getPool().query("SELECT reviewer_role, avg(rating)::float AS average, count(*)::int AS count FROM task_reviews WHERE reviewee_id = $1 GROUP BY reviewer_role", [targetId]),
    getPool().query("SELECT rating, count(*)::int AS count FROM task_reviews WHERE reviewee_id = $1 GROUP BY rating", [targetId]),
    getPool().query("SELECT tag, count(*)::int AS count FROM task_reviews, unnest(tags) AS tag WHERE reviewee_id = $1 GROUP BY tag ORDER BY count(*) DESC, tag ASC LIMIT 5", [targetId]),
  ]);
  const counts = new Map<number, number>();
  for (const row of distribution.rows as { rating: number; count: number }[]) counts.set(Number(row.rating), Number(row.count));
  const rating = summary[targetId];
  const roles = new Map((byRole.rows as { reviewer_role: "publisher" | "taker"; average: number; count: number }[]).map(row => [row.reviewer_role, row]));
  /* 接单者评价的是发布者, 发布者评价的是接单者 */
  const asPublisher = roles.get("taker");
  const asTaker = roles.get("publisher");
  return {
    average: rating?.average ?? 0,
    count: rating?.count ?? 0,
    as_publisher: { average: Number(asPublisher?.average ?? 0) || 0, count: Number(asPublisher?.count ?? 0) || 0 },
    as_taker: { average: Number(asTaker?.average ?? 0) || 0, count: Number(asTaker?.count ?? 0) || 0 },
    distribution: [5, 4, 3, 2, 1].map(value => ({ rating: value, count: counts.get(value) ?? 0 })),
    tags: (tags.rows as { tag: ReviewTag; count: number }[]).map(row => ({ tag: row.tag, count: Number(row.count) })),
  };
}

async function recentReviews(targetId: string): Promise<Review[]> {
  const result = await getPool().query(
    "SELECT r.review_id, r.order_id, r.reviewer_id, u.display_name AS reviewer_name, r.reviewer_role, r.reviewee_id, r.rating, r.tags, r.comment, r.created_at"
    + " FROM task_reviews r JOIN users u ON u.user_id = r.reviewer_id"
    + " WHERE r.reviewee_id = $1 ORDER BY r.created_at DESC LIMIT 5",
    [targetId],
  );
  return (result.rows as { review_id: string; order_id: string; reviewer_id: string; reviewer_name: string; reviewer_role: "publisher" | "taker"; reviewee_id: string; rating: number; tags: string[] | null; comment: string | null; created_at: Date }[]).map(row => ({
    review_id: String(row.review_id),
    order_id: row.order_id,
    reviewer_id: row.reviewer_id,
    reviewer_name: row.reviewer_name,
    reviewer_role: row.reviewer_role,
    reviewee_id: row.reviewee_id,
    rating: Number(row.rating),
    tags: (row.tags ?? []).filter(isReviewTag),
    comment: row.comment ?? null,
    created_at: new Date(row.created_at).toISOString(),
  }));
}

export async function getPublicProfile(targetId: string, viewer: { user_id: string; role: Role }): Promise<PublicProfile> {
  const id = (targetId || "").trim();
  if (!USER_ID_PATTERN.test(id)) throw new ApiError(400, "账号编号格式不正确");
  const result = await getPool().query(PROFILE_SQL, [id]);
  const row = result.rows[0] as ProfileRow | undefined;
  if (!row) throw new ApiError(404, "账号不存在或已被移除");
  const [rating, recent, relation] = await Promise.all([ratingDetail(id), recentReviews(id), relationWith(viewer.user_id, viewer.role, id)]);
  return {
    display_name: row.display_name,
    role: row.role,
    status: row.status === "disabled" ? "disabled" : "active",
    created_at: new Date(row.created_at).toISOString(),
    stats: {
      published: Number(row.published) || 0,
      published_done: Number(row.published_done) || 0,
      taken: Number(row.taken) || 0,
      taken_done: Number(row.taken_done) || 0,
      cancelled: Number(row.cancelled) || 0,
      expired: Number(row.expired) || 0,
    },
    rating,
    recent_reviews: recent,
    relation,
  };
}
