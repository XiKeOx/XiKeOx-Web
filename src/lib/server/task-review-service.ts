import type { QueryResultRow } from "pg";
import { getPool, withClient } from "./db";
import { ApiError } from "./api";
import { writeAudit } from "./audit";
import { safeNotifyEvent } from "./notify-events";
import { validateTaskId } from "./tasks/validation";
import type { Role } from "../roles";
import type { User } from "../tasks";
import {
  EMPTY_RATING,
  REVIEW_COMMENT_MAX,
  REVIEW_TAG_MAX,
  isValidRating,
  isReviewTag,
  type RatingSummary,
  type Review,
  type ReviewTag,
  type ReviewerRole,
  type TaskReviewView,
} from "../reviews";

/* 互评服务: 已完成求助由发布者与接单者各评价一次, 评价不可修改。
   读取范围限定为求助参与方与处理角色, 评分汇总用于用户主页与求助详情的信用展示。作者: XiKeOx */

const STAFF_ROLES: Role[] = ["reviewer", "admin", "developer"];

type ReviewRow = QueryResultRow & {
  review_id: string;
  order_id: string;
  reviewer_id: string;
  reviewer_name: string;
  reviewer_role: ReviewerRole;
  reviewee_id: string;
  rating: number;
  tags: string[] | null;
  comment: string | null;
  created_at: Date;
};

type TaskParties = { order_id: string; title: string; status: string; publisher_id: string; taker_id: string | null };

const REVIEW_COLUMNS = "SELECT r.review_id, r.order_id, r.reviewer_id, u.display_name AS reviewer_name, r.reviewer_role, r.reviewee_id, r.rating, r.tags, r.comment, r.created_at";
const REVIEW_SOURCE = " FROM task_reviews r JOIN users u ON u.user_id = r.reviewer_id";

function toReview(row: ReviewRow): Review {
  return {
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
  };
}

async function loadParties(orderId: string): Promise<TaskParties> {
  const result = await getPool().query("SELECT order_id, title, status, publisher_id, taker_id FROM tasks WHERE order_id = $1", [orderId]);
  const row = result.rows[0] as TaskParties | undefined;
  if (!row) throw new ApiError(404, "求助不存在或已经移除，请刷新后重试");
  return row;
}

/* 评分汇总: 只统计确有评价的账号, 无评价时返回零值而不是空对象 */
export async function ratingSummaries(userIds: readonly string[]): Promise<Record<string, RatingSummary>> {
  const output: Record<string, RatingSummary> = {};
  const ids = [...new Set(userIds.filter(id => typeof id === "string" && id.length > 0))];
  if (!ids.length) return output;
  const result = await getPool().query(
    "SELECT reviewee_id, avg(rating)::float AS average, count(*)::int AS count FROM task_reviews WHERE reviewee_id = ANY($1::text[]) GROUP BY reviewee_id",
    [ids],
  );
  for (const row of result.rows as { reviewee_id: string; average: number; count: number }[]) {
    output[row.reviewee_id] = { average: Number(row.average) || 0, count: Number(row.count) || 0 };
  }
  return output;
}

export async function listTaskReviews(orderId: string, actor: User): Promise<TaskReviewView> {
  const id = validateTaskId(orderId);
  const task = await loadParties(id);
  const participant = actor.user_id === task.publisher_id || (task.taker_id !== null && actor.user_id === task.taker_id);
  if (!participant && !STAFF_ROLES.includes(actor.role)) throw new ApiError(403, "无权查看该求助的评价");
  const result = await getPool().query(REVIEW_COLUMNS + REVIEW_SOURCE + " WHERE r.order_id = $1 ORDER BY r.created_at ASC", [id]);
  const items = (result.rows as unknown as ReviewRow[]).map(toReview);
  const mine = items.find(item => item.reviewer_id === actor.user_id) ?? null;
  const summaries = await ratingSummaries([task.publisher_id, task.taker_id ?? ""]);
  return {
    items,
    mine,
    can_review: participant && task.status === "已完成" && !!task.taker_id && mine === null,
    summary: {
      publisher: summaries[task.publisher_id] ?? EMPTY_RATING,
      taker: task.taker_id ? summaries[task.taker_id] ?? EMPTY_RATING : EMPTY_RATING,
    },
  };
}

export type ReviewInput = { rating?: unknown; tags?: unknown; comment?: unknown };

function normalizeTags(raw: unknown): ReviewTag[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new ApiError(400, "评价标签格式不正确");
  const tags: ReviewTag[] = [];
  for (const item of raw) {
    if (!isReviewTag(item)) throw new ApiError(400, "含无效的评价标签");
    if (!tags.includes(item)) tags.push(item);
  }
  if (tags.length > REVIEW_TAG_MAX) throw new ApiError(400, "最多选择" + REVIEW_TAG_MAX + "个评价标签");
  return tags;
}

export type CreateReviewResult = { review: Review; summary: RatingSummary };

export async function createTaskReview(orderId: string, input: ReviewInput, actor: User): Promise<CreateReviewResult> {
  if (actor.status !== "active") throw new ApiError(403, "账号已停用，仅可提交申诉与查看本人信息");
  const id = validateTaskId(orderId);
  if (!isValidRating(input.rating)) throw new ApiError(400, "请选择1到5星的评分");
  const rating = input.rating;
  const tags = normalizeTags(input.tags);
  const comment = typeof input.comment === "string" ? input.comment.trim() : "";
  if (comment.length > REVIEW_COMMENT_MAX) throw new ApiError(400, "评价说明不能超过" + REVIEW_COMMENT_MAX + "字");
  const outcome = await withClient(async client => {
    await client.query("BEGIN");
    try {
      /* 锁住求助行, 保证评价与状态判定基于同一时刻; 唯一约束兜底并发的重复提交 */
      const locked = await client.query("SELECT order_id, title, status, publisher_id, taker_id FROM tasks WHERE order_id = $1 FOR UPDATE", [id]);
      const task = locked.rows[0] as TaskParties | undefined;
      if (!task) throw new ApiError(404, "求助不存在或已经移除，请刷新后重试");
      if (!task.taker_id) throw new ApiError(409, "求助尚无接单者，暂时不能评价");
      const isPublisher = task.publisher_id === actor.user_id;
      const isTaker = task.taker_id === actor.user_id;
      if (!isPublisher && !isTaker) throw new ApiError(403, "只有求助参与方可以评价");
      if (task.status !== "已完成") throw new ApiError(409, "求助完成后才能评价，请刷新后检查求助状态");
      const revieweeId = isPublisher ? task.taker_id : task.publisher_id;
      const reviewerRole: ReviewerRole = isPublisher ? "publisher" : "taker";
      const inserted = await client.query(
        "INSERT INTO task_reviews (order_id, reviewer_id, reviewee_id, reviewer_role, rating, tags, comment) VALUES ($1, $2, $3, $4, $5, $6::text[], $7) ON CONFLICT (order_id, reviewer_id) DO NOTHING RETURNING review_id, order_id, reviewer_id, reviewer_role, reviewee_id, rating, tags, comment, created_at",
        [id, actor.user_id, revieweeId, reviewerRole, rating, tags, comment || null],
      );
      if (!inserted.rowCount) throw new ApiError(409, "你已经评价过该求助，评价提交后不可修改");
      const created = inserted.rows[0] as Omit<ReviewRow, "reviewer_name">;
      await writeAudit({
        actorId: actor.user_id,
        actorRole: actor.role,
        action: "task.review.create",
        targetType: "task",
        targetId: id,
        detail: { rating, tags, revieweeId, reviewerRole },
      }, client);
      await client.query("COMMIT");
      return { created, revieweeId, title: task.title };
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch { /* 回滚失败时仅保留原异常 */ }
      throw error;
    }
  });
  const review: Review = {
    review_id: String(outcome.created.review_id),
    order_id: outcome.created.order_id,
    reviewer_id: outcome.created.reviewer_id,
    reviewer_name: actor.display_name,
    reviewer_role: outcome.created.reviewer_role,
    reviewee_id: outcome.created.reviewee_id,
    rating: Number(outcome.created.rating),
    tags: (outcome.created.tags ?? []).filter(isReviewTag),
    comment: outcome.created.comment ?? null,
    created_at: new Date(outcome.created.created_at).toISOString(),
  };
  const summaries = await ratingSummaries([outcome.revieweeId]);
  await safeNotifyEvent(
    "task.feedback",
    { title: "收到新的互评", body: "求助「" + outcome.title + "」已收到对方的评价, 可在求助详情中查看", refType: "task", refId: id },
    { counterpartId: outcome.revieweeId },
  );
  return { review, summary: summaries[outcome.revieweeId] ?? EMPTY_RATING };
}
