import type { PoolClient, QueryResultRow } from "pg";
import { getPool } from "../db";
import { ApiError } from "../api";
import type { Role } from "../../roles";
import type { User } from "../../tasks";

/* 任务事件: 每次状态迁移在同一事务内追加一条记录, 供参与方与处理角色核对处理过程。
   事件表只追加, 不提供修改与删除; 查询范围与任务详情一致。作者: XiKeOx */

export type TaskEventAction = "create" | "update" | "review.approve" | "review.reject" | "review.takedown" | "claim" | "start" | "deliver" | "confirm" | "cancel" | "expire";

export type TaskEvent = {
  event_id: string;
  action: TaskEventAction;
  actor_id: string | null;
  actor_name: string | null;
  actor_role: Role | null;
  from_status: string | null;
  to_status: string | null;
  detail: Record<string, unknown> | null;
  created_at: string;
};

type Executor = Pick<PoolClient, "query"> | ReturnType<typeof getPool>;

export type TaskEventInput = {
  orderId: string;
  actorId?: string | null;
  action: TaskEventAction;
  fromStatus?: string | null;
  toStatus?: string | null;
  detail?: Record<string, unknown> | null;
};

/* 与业务写入共用连接或连接池: 事务内传入 client, 保证状态与事件同时生效 */
export async function recordTaskEvent(input: TaskEventInput, executor: Executor = getPool()): Promise<void> {
  await executor.query(
    "INSERT INTO task_events (order_id, actor_id, action, from_status, to_status, detail) VALUES ($1, $2, $3, $4, $5, $6::jsonb)",
    [input.orderId, input.actorId ?? null, input.action, input.fromStatus ?? null, input.toStatus ?? null, input.detail ? JSON.stringify(input.detail) : null],
  );
}

type EventRow = QueryResultRow & {
  event_id: string;
  action: TaskEventAction;
  actor_id: string | null;
  actor_name: string | null;
  actor_role: Role | null;
  from_status: string | null;
  to_status: string | null;
  detail: Record<string, unknown> | null;
  created_at: Date;
};

const STAFF_ROLES: Role[] = ["reviewer", "admin", "developer"];

/* 读取事件: 调用方已完成权限判定, 事务内可直接传入 client */
export async function readTaskEvents(executor: Executor, orderId: string, limit = 100): Promise<TaskEvent[]> {
  const result = await executor.query(
    "SELECT e.event_id, e.action, e.actor_id, u.display_name AS actor_name, u.role AS actor_role, e.from_status, e.to_status, e.detail, e.created_at"
    + " FROM task_events e LEFT JOIN users u ON u.user_id = e.actor_id"
    + " WHERE e.order_id = $1 ORDER BY e.created_at DESC, e.event_id DESC LIMIT $2",
    [orderId, limit],
  );
  /* 取最近若干条后恢复为时间升序, 长历史任务不会丢掉最新动作 */
  return (result.rows as EventRow[]).reverse().map(item => ({
    event_id: String(item.event_id),
    action: item.action,
    actor_id: item.actor_id,
    actor_name: item.actor_name,
    actor_role: item.actor_role,
    from_status: item.from_status,
    to_status: item.to_status,
    detail: item.detail,
    created_at: new Date(item.created_at).toISOString(),
  }));
}

export async function listTaskEvents(orderId: string, actor: User): Promise<TaskEvent[]> {
  const task = await getPool().query("SELECT publisher_id, taker_id FROM tasks WHERE order_id = $1", [orderId]);
  const row = task.rows[0] as { publisher_id: string; taker_id: string | null } | undefined;
  if (!row) throw new ApiError(404, "任务不存在或已经移除，请刷新后重试");
  const participant = actor.user_id === row.publisher_id || (row.taker_id !== null && actor.user_id === row.taker_id);
  if (!participant && !STAFF_ROLES.includes(actor.role)) throw new ApiError(403, "无权查看该任务的处理记录");
  return readTaskEvents(getPool(), orderId);
}
