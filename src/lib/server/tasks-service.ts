import { randomBytes } from "node:crypto";
import type { QueryResultRow } from "pg";
import { getPool, withClient } from "./db";
import { ApiError } from "./api";
import { ORDER_ID_PREFIX, ORDER_ID_RANDOM_BYTES } from "./config";
import { validateDraft, type Task, type TaskDraft, type TaskStatus, type TaskType, type User } from "../tasks";

/* 服务层任务业务: 授权,参数校验,原子接单与状态迁移全部在服务端强制执行,不信任客户端判断。作者: XiKeOx */

const STATUS = {
  pending: "待接单",
  claimed: "已接单",
  running: "进行中",
  review: "待确认",
  done: "已完成",
  cancelled: "已取消",
} as const;

type TaskRow = QueryResultRow & {
  order_id: string;
  title: string;
  order_type: TaskType;
  publisher_id: string;
  publisher_name: string;
  taker_id: string | null;
  taker_name: string | null;
  pickup_location: string;
  delivery_location: string;
  expect_time: Date;
  fee: string;
  item_note: string | null;
  status: TaskStatus;
  /* 列表查询不选取该列,因此允许为空缺 */
  proof_url?: string | null;
  cancel_reason: string | null;
  cancel_by: string | null;
  created_at: Date;
  updated_at: Date;
};

const TASK_COLUMNS =
  "t.order_id, t.title, t.order_type, t.publisher_id, p.display_name AS publisher_name, t.taker_id, k.display_name AS taker_name, t.pickup_location, t.delivery_location, t.expect_time, t.fee, t.item_note, t.status, t.proof_url, t.cancel_reason, t.cancel_by, t.created_at, t.updated_at";

/* 列表按契约不需要送达凭证,且凭证为最大 5MB 的 data URL,选取会让列表响应随凭证数量线性膨胀 */
const TASK_COLUMNS_LIST = TASK_COLUMNS.replace(", t.proof_url", "");

const TASK_SOURCE = " FROM tasks t JOIN users p ON p.user_id = t.publisher_id LEFT JOIN users k ON k.user_id = t.taker_id";

const SELECT_TASK = "SELECT " + TASK_COLUMNS + TASK_SOURCE;

const SELECT_TASK_LIST = "SELECT " + TASK_COLUMNS_LIST + TASK_SOURCE;

function toTask(row: TaskRow): Task {
  return {
    order_id: row.order_id,
    title: row.title,
    order_type: row.order_type,
    publisher_id: row.publisher_id,
    publisher_name: row.publisher_name,
    taker_id: row.taker_id,
    taker_name: row.taker_name,
    pickup_location: row.pickup_location,
    delivery_location: row.delivery_location,
    expect_time: row.expect_time.toISOString(),
    fee: Number(row.fee),
    item_note: row.item_note ?? undefined,
    status: row.status,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
    proof_url: row.proof_url ?? undefined,
    cancel_reason: row.cancel_reason ?? undefined,
    cancel_by: row.cancel_by ?? undefined,
  };
}

/* 非任务参与者不返回物品说明,送达凭证与取消信息,与前端演示的隐私约定一致 */
function toPublicTask(task: Task): Task {
  const { item_note, proof_url, cancel_reason, cancel_by, ...summary } = task;
  void item_note;
  void proof_url;
  void cancel_reason;
  void cancel_by;
  return summary;
}

function viewTask(row: TaskRow, user: User): Task {
  const task = toTask(row);
  const participant = task.publisher_id === user.user_id || task.taker_id === user.user_id;
  return participant ? task : toPublicTask(task);
}

function requireVerified(user: User): void {
  if (!user.verified) throw new ApiError(403, "账号尚未认证，暂时不能执行此操作");
}

export async function listTasks(scope: "market" | "mine", user: User): Promise<Task[]> {
  const pool = getPool();
  const result = scope === "market"
    ? await pool.query(SELECT_TASK_LIST + " WHERE t.status = $1 ORDER BY t.created_at DESC LIMIT 200", [STATUS.pending])
    : await pool.query(SELECT_TASK_LIST + " WHERE t.publisher_id = $1 OR t.taker_id = $2 ORDER BY t.updated_at DESC LIMIT 200", [user.user_id, user.user_id]);
  return (result.rows as unknown as TaskRow[]).map(row => viewTask(row, user));
}

export async function getTaskView(id: string, user: User): Promise<Task> {
  const result = await getPool().query(SELECT_TASK + " WHERE t.order_id = $1", [id]);
  const row = result.rows[0] as TaskRow | undefined;
  if (!row) throw new ApiError(404, "任务不存在或已经移除，请刷新后重试");
  return viewTask(row, user);
}

export async function createTask(draft: TaskDraft, user: User): Promise<Task> {
  requireVerified(user);
  if (user.role !== "publisher") throw new ApiError(403, "仅发布者可以发布任务");
  if (!draft || typeof draft !== "object") throw new ApiError(400, "请求体缺少任务字段");
  const errors = validateDraft(draft);
  const first = Object.values(errors)[0];
  if (first) throw new ApiError(400, first);
  const title = draft.title.trim();
  const itemNote = (draft.item_note || "").trim() || null;
  const expectTime = new Date(Date.parse(draft.expect_time));
  const orderId = ORDER_ID_PREFIX + randomBytes(ORDER_ID_RANDOM_BYTES).toString("hex").toUpperCase();
  try {
    await getPool().query(
      "INSERT INTO tasks (order_id, title, order_type, publisher_id, pickup_location, delivery_location, expect_time, fee, item_note, status) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
      [orderId, title, draft.order_type, user.user_id, draft.pickup_location, draft.delivery_location, expectTime, draft.fee, itemNote, STATUS.pending],
    );
  } catch (error) {
    if ((error as { code?: string }).code === "23505") throw new ApiError(409, "任务编号生成冲突，请重试");
    throw error;
  }
  return getTaskView(orderId, user);
}

export async function claimTask(id: string, user: User): Promise<Task> {
  requireVerified(user);
  if (user.role !== "runner") throw new ApiError(403, "仅跑腿员可以接单");
  /* 原子接单: 单条 UPDATE 的 WHERE 条件保证同一任务不会被重复接取,
     同时把状态从「待接单」迁移到「已接单」,否则后续开始配送会因状态不符被拒绝,
     任务也会继续留在市场列表中。修复人: 蒋云龙(jyl),缺陷编号见实验四缺陷日志增量。 */
  const result = await getPool().query(
    "UPDATE tasks SET taker_id = $1, status = $2, updated_at = now() WHERE order_id = $3 AND status = $4 AND taker_id IS NULL AND publisher_id <> $5",
    [user.user_id, STATUS.claimed, id, STATUS.pending, user.user_id],
  );
  if (result.rowCount === 0) {
    const detail = await getPool().query(SELECT_TASK + " WHERE t.order_id = $1", [id]);
    const row = detail.rows[0] as TaskRow | undefined;
    if (!row) throw new ApiError(404, "任务不存在或已经移除，请刷新后重试");
    if (row.publisher_id === user.user_id) throw new ApiError(403, "不能接取自己发布的任务");
    throw new ApiError(409, "任务状态已变化，请刷新后重试");
  }
  return getTaskView(id, user);
}

/* 通用状态迁移: 事务内锁定任务行,由 guard 校验当前身份与状态,再执行更新; updated_at 由服务层统一刷新 */
async function transitionTask(
  id: string,
  user: User,
  guard: (row: TaskRow) => void,
  setClause: string,
  params: unknown[],
): Promise<Task> {
  requireVerified(user);
  return withClient(async client => {
    await client.query("BEGIN");
    try {
      /* SELECT_TASK 含 LEFT JOIN users k,直接 FOR UPDATE 会锁到可空侧而被 PostgreSQL 拒绝(0A000)。
         这里只锁 tasks 表自身,已接单任务 k 有值也仍只锁主表。发现人: 蒋云龙(jyl),交接李慎重。 */
      const locked = await client.query(SELECT_TASK + " WHERE t.order_id = $1 FOR UPDATE OF t", [id]);
      const row = locked.rows[0] as TaskRow | undefined;
      if (!row) throw new ApiError(404, "任务不存在或已经移除，请刷新后重试");
      guard(row);
      await client.query("UPDATE tasks SET " + setClause + ", updated_at = now() WHERE order_id = $" + (params.length + 1), [...params, id]);
      /* 在释放行锁前读取本次变更结果,避免把另一请求的新状态作为本次响应返回。 */
      const updated = await client.query<TaskRow>(SELECT_TASK + " WHERE t.order_id = $1", [id]);
      const task = viewTask(updated.rows[0], user);
      await client.query("COMMIT");
      return task;
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch { /* 回滚失败时仅保留原异常 */ }
      throw error;
    }
  });
}

export async function startTask(id: string, user: User): Promise<Task> {
  return transitionTask(id, user, row => {
    if (row.taker_id !== user.user_id) throw new ApiError(403, "只有接单者可以开始配送");
    if (row.status !== STATUS.claimed) throw new ApiError(409, "任务状态已变化，请刷新后重试");
  }, "status = $1", [STATUS.running]);
}

export async function deliverTask(id: string, user: User, proofDataUrl: string): Promise<Task> {
  return transitionTask(id, user, row => {
    if (row.taker_id !== user.user_id) throw new ApiError(403, "只有接单者可以提交送达凭证");
    if (row.status !== STATUS.running) throw new ApiError(409, "任务状态已变化，请刷新后重试");
  }, "status = $1, proof_url = $2", [STATUS.review, proofDataUrl]);
}

export async function confirmTask(id: string, user: User): Promise<Task> {
  return transitionTask(id, user, row => {
    if (row.publisher_id !== user.user_id) throw new ApiError(403, "只有发布者可以确认完成");
    if (row.status !== STATUS.review) throw new ApiError(409, "任务状态已变化，请刷新后重试");
    if (!row.proof_url) throw new ApiError(409, "缺少送达凭证，暂时无法确认完成");
  }, "status = $1", [STATUS.done]);
}

export async function cancelTask(id: string, user: User, reason: string): Promise<Task> {
  const trimmed = (reason || "").trim();
  if (!trimmed || trimmed.length > 200) throw new ApiError(400, "请填写1到200字的取消原因");
  return transitionTask(id, user, row => {
    const ownerCancel = row.publisher_id === user.user_id && row.status === STATUS.pending;
    const participantCancel = (row.publisher_id === user.user_id || row.taker_id === user.user_id) && row.status === STATUS.claimed;
    if (!ownerCancel && !participantCancel) throw new ApiError(409, "当前身份或任务状态不允许取消，请刷新后检查任务状态");
  }, "status = $1, cancel_reason = $2, cancel_by = $3", [STATUS.cancelled, trimmed, user.user_id]);
}
