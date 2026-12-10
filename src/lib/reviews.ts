/* 求助互评模型: 评分与标签取值前后端共用, 不引入服务端依赖。作者: XiKeOx */

import type { Role } from "./roles";

export const REVIEW_TAG_OPTIONS = ["准时", "沟通顺畅", "态度友好", "物品完好", "描述准确", "费用爽快"] as const;
export type ReviewTag = (typeof REVIEW_TAG_OPTIONS)[number];

/* 单次评价最多选择的标签数, 与输入长度上限一并由服务端再次校验 */
export const REVIEW_TAG_MAX = 3;
export const REVIEW_COMMENT_MAX = 200;
export const REVIEW_RATINGS = [1, 2, 3, 4, 5] as const;

export type ReviewerRole = "publisher" | "taker";

export type Review = {
  review_id: string;
  order_id: string;
  reviewer_id: string;
  reviewer_name: string;
  reviewer_role: ReviewerRole;
  reviewee_id: string;
  rating: number;
  tags: ReviewTag[];
  comment: string | null;
  created_at: string;
};

/* 评分汇总: 无评价时 average 为 0, 页面据此显示“暂无评价” */
export type RatingSummary = { average: number; count: number };

export const EMPTY_RATING: RatingSummary = { average: 0, count: 0 };

/* 求助详情返回的评价视图: 双方评价, 本人评价状态与两方信用汇总 */
export type TaskReviewView = {
  items: Review[];
  mine: Review | null;
  can_review: boolean;
  summary: { publisher: RatingSummary; taker: RatingSummary };
};

/* 个人主页展示结构: 只包含昵称与信用信息, 不包含学号与联系方式 */
export type ProfileStats = {
  published: number;
  published_done: number;
  taken: number;
  taken_done: number;
  /* 本人取消: 由账号主动取消, 不包含超时自动下架 */
  cancelled: number;
  /* 超时下架: 待接单超过期望送达时间, 由系统自动取消 */
  expired: number;
};

export type ProfileRating = {
  average: number;
  count: number;
  /* 作为发布者收到的评分: 来自接单者的评价 */
  as_publisher: RatingSummary;
  /* 作为接单者收到的评分: 来自发布者的评价 */
  as_taker: RatingSummary;
  distribution: { rating: number; count: number }[];
  tags: { tag: ReviewTag; count: number }[];
};

export type ProfileRelation = "self" | "participant" | "staff" | "visitor";

export type PublicProfile = {
  display_name: string;
  role: Role;
  status: "active" | "disabled";
  created_at: string;
  stats: ProfileStats;
  rating: ProfileRating;
  recent_reviews: Review[];
  relation: ProfileRelation;
};

export function isReviewTag(value: unknown): value is ReviewTag {
  return typeof value === "string" && (REVIEW_TAG_OPTIONS as readonly string[]).includes(value);
}

export function isValidRating(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 5;
}

export function ratingLabel(rating: number): string {
  if (rating >= 5) return "非常满意";
  if (rating >= 4) return "满意";
  if (rating >= 3) return "一般";
  if (rating >= 2) return "不满意";
  return "很差";
}

export function formatRating(average: number): string {
  return average > 0 ? average.toFixed(1) : "—";
}

export function isReview(value: unknown): value is Review {
  if (!value || typeof value !== "object") return false;
  const review = value as Record<string, unknown>;
  return typeof review.review_id === "string"
    && typeof review.order_id === "string"
    && typeof review.reviewer_id === "string"
    && typeof review.reviewer_name === "string"
    && (review.reviewer_role === "publisher" || review.reviewer_role === "taker")
    && typeof review.reviewee_id === "string"
    && isValidRating(review.rating)
    && Array.isArray(review.tags) && review.tags.every(isReviewTag)
    && (review.comment === null || typeof review.comment === "string")
    && typeof review.created_at === "string" && Number.isFinite(Date.parse(review.created_at));
}
