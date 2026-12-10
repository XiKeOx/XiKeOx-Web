import type { QueryResultRow } from "pg";
import { getPool, withClient } from "./db";
import { ApiError } from "./api";
import { writeAudit } from "./audit";
import type { SessionUser } from "./authz";
import { STAFF_ROLES } from "../roles";
import type { TaskStatus, TaskType } from "../tasks";
import { validateTaskId } from "./tasks/validation";
import { safeNotifyEvent } from "./notify-events";
import { recordTaskEvent } from "./tasks/events";

/* 审核服务: 审核队列, 审核判定与违规求助下架。判定与下架都在事务内锁定求助行, 并同事务写审计。作者: XiKeOx */

export const REVIEW_FILTERS = ["待审核", "已驳回", "全部"] as const;
export type ReviewFilter = (typeof REVIEW_FILTERS)[number];

/* 审核视图: 求助字段之外附带发布者认证状态与上次审核结论, 供审核员完整核对内容 */
export type ReviewTask = {
  order_id: string;
  title: string;
  order_type: TaskType;
  publisher_id: string;
  publisher_name: string;
  publisher_verified: boolean;
  taker_id: string | null;
  taker_name: string | null;
  pickup_location: string;
  delivery_location: string;
  expect_time: string;
  fee: number;
  item_note: string | null;
  /* 发布者信用: 无评价时评分为 null, 审核端据此判断账号历史 */
  publisher_rating: number | null;
  publisher_review_count: number;
  status: TaskStatus;
  reviewed_by: string | null;
  reviewed_by_name: string | null;
  review_note: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
};

type ReviewRow = QueryResultRow & {
  order_id: string;
  title: string;
  order_type: TaskType;
  publisher_id: string;
  publisher_name: string;
  publisher_verified: boolean;
  taker_id: string | null;
  taker_name: string | null;
  pickup_location: string;
  delivery_location: string;
  expect_time: Date;
  fee: string;
  item_note: string | null;
  publisher_rating: number | null;
  publisher_review_count: number;
  status: TaskStatus;
  reviewed_by: string | null;
  reviewed_by_name: string | null;
  review_note: string | null;
  reviewed_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

const REVIEW_COLUMNS =
  "t.order_id, t.title, t.order_type, t.publisher_id, p.display_name AS publisher_name, p.verified AS publisher_verified, t.taker_id, k.display_name AS taker_name, t.pickup_location, t.delivery_location, t.expect_time, t.fee, t.item_note, t.status, t.reviewed_by, r.display_name AS reviewed_by_name, t.review_note, t.reviewed_at, t.created_at, t.updated_at,"
  + " (SELECT avg(rating)::float FROM task_reviews WHERE reviewee_id = t.publisher_id) AS publisher_rating,"
  + " (SELECT count(*)::int FROM task_reviews WHERE reviewee_id = t.publisher_id) AS publisher_review_count";

const REVIEW_SOURCE =
  " FROM tasks t JOIN users p ON p.user_id = t.publisher_id LEFT JOIN users k ON k.user_id = t.taker_id LEFT JOIN users r ON r.user_id = t.reviewed_by";

const SELECT_REVIEW = "SELECT " + REVIEW_COLUMNS + REVIEW_SOURCE;

const QUEUE_LIMIT = 100;

function toReviewTask(row: ReviewRow): ReviewTask {
  return {
    order_id: row.order_id,
    title: row.title,
    order_type: row.order_type,
    publisher_id: row.publisher_id,
    publisher_name: row.publisher_name,
    publisher_verified: row.publisher_verified === true,
    taker_id: row.taker_id ?? null,
    taker_name: row.taker_name ?? null,
    pickup_location: row.pickup_location,
    delivery_location: row.delivery_location,
    expect_time: row.expect_time.toISOString(),
    fee: Number(row.fee),
    item_note: row.item_note ?? null,
    publisher_rating: row.publisher_rating === null || row.publisher_rating === undefined ? null : Number(row.publisher_rating),
    publisher_review_count: Number(row.publisher_review_count ?? 0),
    status: row.status,
    reviewed_by: row.reviewed_by ?? null,
    reviewed_by_name: row.reviewed_by_name ?? null,
    review_note: row.review_note ?? null,
    reviewed_at: row.reviewed_at ? row.reviewed_at.toISOString() : null,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
  };
}

/* 审核接口的最低角色: 审核员, 管理员与开发者可审, 管理员代审按同一入口完成 */
function assertReviewer(actor: SessionUser): void {
  if (!STAFF_ROLES.includes(actor.role)) throw new ApiError(403, "无权执行审核操作");
}

function parseFilter(value: unknown): ReviewFilter {
  if (value === null || value === undefined || value === "") return "待审核";
  if (typeof value === "string" && (REVIEW_FILTERS as readonly string[]).includes(value)) return value as ReviewFilter;
  throw new ApiError(400, "审核队列筛选值无效");
}

/* 全部队列覆盖所有未结束状态, 便于审核员在大厅外复核与下架; 已完成与已取消只进求助治理 */
const ALL_SCOPE_STATUSES: TaskStatus[] = ["待审核", "待接单", "已接单", "进行中", "待确认", "已驳回"];

/* 队列读取: 待审核按提交时间升序保证先进先出, 历史结论倒序便于回看 */
export async function listReviewQueue(actor: SessionUser, filter: unknown): Promise<ReviewTask[]> {
  assertReviewer(actor);
  const scope = parseFilter(filter);
  const statuses: TaskStatus[] = scope === "全部" ? ALL_SCOPE_STATUSES : [scope];
  const order = scope === "待审核" ? " ORDER BY t.created_at ASC"
    : scope === "已驳回" ? " ORDER BY COALESCE(t.reviewed_at, t.updated_at) DESC"
    : " ORDER BY (t.status = '待审核') DESC, t.created_at ASC";
  /* 状态值直接以枚举字面量入参, 避免枚举数组转换带来的隐式类型问题 */
  const placeholders = statuses.map((_, index) => "$" + (index + 1) + "::task_status_enum").join(", ");
  const result = await getPool().query(
    SELECT_REVIEW + " WHERE t.status IN (" + placeholders + ")" + order + " LIMIT " + QUEUE_LIMIT,
    statuses,
  );
  return (result.rows as ReviewRow[]).map(toReviewTask);
}

export const REVIEW_DECISIONS = ["approve", "reject"] as const;
export type ReviewDecision = (typeof REVIEW_DECISIONS)[number];

export type ReviewDecisionInput = { decision?: unknown; note?: unknown; expected_updated_at?: unknown };

/* 结论与意见: 通过与驳回都必须写明审核意见, 意见长度与求助表列宽一致 */
function parseDecision(input: ReviewDecisionInput): { decision: ReviewDecision; note: string; expectedUpdatedAt: string } {
  const decision = input?.decision;
  if (decision !== "approve" && decision !== "reject") throw new ApiError(400, "审核结论只能是 approve 或 reject");
  const note = typeof input.note === "string" ? input.note.trim() : "";
  if (!note) throw new ApiError(400, "请填写审核意见");
  if (note.length > 200) throw new ApiError(400, "审核意见不能超过200字");
  const expectedUpdatedAt = typeof input.expected_updated_at === "string" ? input.expected_updated_at.trim() : "";
  /* 版本必填: 判定必须基于审核员看到的那一版内容, 缺省即拒绝, 避免协议层留后门 */
  if (!expectedUpdatedAt) throw new ApiError(400, "审核请求缺少求助版本, 请刷新审核队列后重试");
  return { decision, note, expectedUpdatedAt };
}

/* 审核判定: 只有待审核求助可判定, 通过进入待接单, 驳回进入已驳回并保留意见供发布者修改后重新提交 */
export async function decideReviewTask(actor: SessionUser, rawId: string, input: ReviewDecisionInput): Promise<ReviewTask> {
  assertReviewer(actor);
  const id = validateTaskId(rawId);
  const { decision, note, expectedUpdatedAt } = parseDecision(input ?? {});
  const targetStatus: TaskStatus = decision === "approve" ? "待接单" : "已驳回";
  const task = await withClient(async client => {
    await client.query("BEGIN");
    try {
      const locked = await client.query<{ order_id: string; title: string; status: TaskStatus; publisher_id: string; expect_time: Date; updated_at: Date }>(
        "SELECT order_id, title, status, publisher_id, expect_time, updated_at FROM tasks WHERE order_id = $1 FOR UPDATE",
        [id],
      );
      const row = locked.rows[0];
      if (!row) throw new ApiError(404, "求助不存在或已经移除，请刷新后重试");
      if (row.status !== "待审核") throw new ApiError(409, "求助已不在待审核队列，请刷新后重试");
      /* 队列里看到的内容与当前内容一致才能判定, 防止发布者在待审核期间修改后批准了没看过的版本 */
      if (expectedUpdatedAt && row.updated_at.toISOString() !== expectedUpdatedAt) {
        throw new ApiError(409, "求助内容已更新, 请刷新审核队列后重新审核");
      }
      /* 期望送达时间已过的求助通过后会立即被超时治理下架, 这里直接要求驳回 */
      if (decision === "approve" && row.expect_time.getTime() <= Date.now()) {
        throw new ApiError(409, "求助期望送达时间已过, 请驳回并让发布者修改后重新提交");
      }
      /* 状态条件写进同一条 UPDATE: 行锁之外再以当前状态兜底, 防止并发下重复判定 */
      const updatedRow = await client.query(
        "UPDATE tasks SET status = $1, reviewed_by = $2, reviewed_at = now(), review_note = $3, updated_at = now() WHERE order_id = $4 AND status = '待审核'",
        [targetStatus, actor.user_id, note, id],
      );
      if (!updatedRow.rowCount) throw new ApiError(409, "求助已不在待审核队列，请刷新后重试");
      await recordTaskEvent({ orderId: id, actorId: actor.user_id, action: decision === "approve" ? "review.approve" : "review.reject", fromStatus: "待审核", toStatus: targetStatus, detail: { note } }, client);
      await writeAudit(
        {
          actorId: actor.user_id,
          actorRole: actor.role,
          action: decision === "approve" ? "task.review.approve" : "task.review.reject",
          targetType: "task",
          targetId: id,
          detail: { decision, fromStatus: "待审核", toStatus: targetStatus, note, title: row.title, publisher_id: row.publisher_id },
        },
        client,
      );
      const updated = await client.query<ReviewRow>(SELECT_REVIEW + " WHERE t.order_id = $1", [id]);
      await client.query("COMMIT");
      return toReviewTask(updated.rows[0]);
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch { /* 回滚失败时仅保留原异常 */ }
      throw error;
    }
  });
  await safeNotifyEvent("task.reviewed", { title: "求助审核有结果", body: "求助「" + task.title + "」审核结果: " + task.status, refType: "task", refId: task.order_id, dedupeKey: String(Date.now()) }, { publisherId: task.publisher_id, operatorId: actor.user_id });
  return task;
}

export const TAKEDOWN_STATUSES: TaskStatus[] = ["待审核", "待接单", "已接单", "进行中"];

export type TakedownInput = { reason?: unknown };

/* 违规求助下架: 从审核队列与工单关联求助发起, 进入已取消并保留原因;
   不使用已驳回, 避免发布者修改后重新提交同一违规内容 */
export async function takeDownTask(actor: SessionUser, rawId: string, input: TakedownInput): Promise<ReviewTask> {
  assertReviewer(actor);
  const id = validateTaskId(rawId);
  const reason = typeof input?.reason === "string" ? input.reason.trim() : "";
  if (!reason) throw new ApiError(400, "请填写下架原因");
  if (reason.length > 200) throw new ApiError(400, "下架原因不能超过200字");
  const task = await withClient(async client => {
    await client.query("BEGIN");
    try {
      const locked = await client.query<{ order_id: string; title: string; status: TaskStatus; publisher_id: string }>(
        "SELECT order_id, title, status, publisher_id FROM tasks WHERE order_id = $1 FOR UPDATE",
        [id],
      );
      const row = locked.rows[0];
      if (!row) throw new ApiError(404, "求助不存在或已经移除，请刷新后重试");
      if (!TAKEDOWN_STATUSES.includes(row.status)) throw new ApiError(409, "求助当前状态为" + row.status + "，不能下架");
      const updatedRow = await client.query(
        "UPDATE tasks SET status = '已取消', cancel_reason = $1, cancel_by = $2, updated_at = now() WHERE order_id = $3 AND status = $4",
        [reason, actor.user_id, id, row.status],
      );
      if (!updatedRow.rowCount) throw new ApiError(409, "求助状态已变更，请刷新后重试");
      await recordTaskEvent({ orderId: id, actorId: actor.user_id, action: "review.takedown", fromStatus: row.status, toStatus: "已取消", detail: { reason } }, client);
      await writeAudit(
        {
          actorId: actor.user_id,
          actorRole: actor.role,
          action: "task.review.takedown",
          targetType: "task",
          targetId: id,
          detail: { reason, fromStatus: row.status, toStatus: "已取消", title: row.title, publisher_id: row.publisher_id },
        },
        client,
      );
      const updated = await client.query<ReviewRow>(SELECT_REVIEW + " WHERE t.order_id = $1", [id]);
      await client.query("COMMIT");
      return toReviewTask(updated.rows[0]);
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch { /* 回滚失败时仅保留原异常 */ }
      throw error;
    }
  });
  await safeNotifyEvent("task.cancelled", { title: "求助已被下架", body: "求助「" + task.title + "」因违规已被下架", refType: "task", refId: task.order_id }, { publisherId: task.publisher_id, operatorId: actor.user_id });
  return task;
}
