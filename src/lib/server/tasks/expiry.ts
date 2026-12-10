import { getPool } from "../db";
import { safeNotifyEvent } from "../notify-events";

/* 求助超时治理: 待接单求助超过期望送达时间后自动下架, 避免大厅长期堆积无法履约的求助。
   以单条 UPDATE 完成状态迁移, 自动下架只发生一次; 发布者收到一次站内通知。作者: XiKeOx */

const REASON = "超过期望送达时间仍未接单，系统已自动取消";
/* 到期前提醒窗口: 接单与进行中的求助在期望送达前 30 分钟内提醒接单者一次 */
const DUE_SOON_WINDOW_MINUTES = 30;
/* 待确认超时提醒: 接单者提交凭证后 24 小时仍未确认, 提醒发布者一次 */
const CONFIRM_REMINDER_HOURS = 24;
const SWEEP_INTERVAL_MS = 60_000;
const TIMER_KEY = "__xikeoxExpirySweeper";

type SweepRow = { order_id: string; title: string; publisher_id: string };
type DueRow = { order_id: string; title: string; taker_id: string; expect_time: Date };
type ConfirmRow = { order_id: string; title: string; publisher_id: string };

/* 服务端通知文案使用与页面一致的时区, 避免出现 UTC 时间 */
function deadlineText(value: Date): string {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(value);
}

export async function expireOverdueTasks(): Promise<number> {
  const result = await getPool().query(
    "WITH expired AS ("
    + " UPDATE tasks SET status = '已取消', cancel_reason = $1, cancel_by = NULL, updated_at = now()"
    + " WHERE order_id IN (SELECT order_id FROM tasks WHERE status = '待接单' AND expect_time <= now() LIMIT 200)"
    + " RETURNING order_id, title, publisher_id"
    + "), logged AS ("
    + " INSERT INTO task_events (order_id, actor_id, action, from_status, to_status, detail)"
    + " SELECT order_id, NULL, 'expire', '待接单', '已取消', jsonb_build_object('reason', $1) FROM expired"
    + " )"
    + " SELECT order_id, title, publisher_id FROM expired",
    [REASON],
  );
  for (const row of result.rows as SweepRow[]) {
    await safeNotifyEvent(
      "task.expired",
      { title: "求助已自动下架", body: "求助「" + row.title + "」超过期望送达时间仍未接单, 已自动取消, 可调整时间后重新发布", refType: "task", refId: row.order_id },
      { publisherId: row.publisher_id },
    );
  }
  return result.rowCount ?? 0;
}

/* 即将到期提醒: 通知事件与引用对象固定, 同一求助只会提醒一次 */
export async function remindDueTasks(): Promise<number> {
  const result = await getPool().query(
    "SELECT t.order_id, t.title, t.taker_id, t.expect_time FROM tasks t"
    + " WHERE t.status IN ('已接单', '进行中') AND t.taker_id IS NOT NULL"
    + " AND t.expect_time > now() AND t.expect_time <= now() + ($1::int * interval '1 minute')"
    + " AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.event_key = 'task.due_soon' AND n.ref_type = 'task' AND n.ref_id = t.order_id)"
    + " LIMIT 100",
    [DUE_SOON_WINDOW_MINUTES],
  );
  for (const row of result.rows as DueRow[]) {
    await safeNotifyEvent(
      "task.due_soon",
      { title: "求助即将到期", body: "求助「" + row.title + "」的期望送达时间是 " + deadlineText(new Date(row.expect_time)) + ", 请及时完成交接", refType: "task", refId: row.order_id },
      { takerId: row.taker_id },
    );
  }
  return result.rowCount ?? 0;
}

/* 待确认提醒: 求助处于待确认超过 24 小时时提醒发布者确认, 同一求助只提醒一次 */
export async function remindAwaitingConfirm(): Promise<number> {
  const result = await getPool().query(
    "SELECT t.order_id, t.title, t.publisher_id FROM tasks t"
    + " WHERE t.status = '待确认' AND t.updated_at <= now() - ($1::int * interval '1 hour')"
    + " AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.event_key = 'task.confirm_reminder' AND n.ref_type = 'task' AND n.ref_id = t.order_id)"
    + " LIMIT 100",
    [CONFIRM_REMINDER_HOURS],
  );
  for (const row of result.rows as ConfirmRow[]) {
    await safeNotifyEvent(
      "task.confirm_reminder",
      { title: "求助等待你确认", body: "求助「" + row.title + "」已提交送达凭证, 请核对后确认完成", refType: "task", refId: row.order_id },
      { publisherId: row.publisher_id },
    );
  }
  return result.rowCount ?? 0;
}

/* 定时清理只在服务进程内注册一次, 热重载不会重复设置定时器 */
export function startExpirySweeper(): void {
  const store = globalThis as typeof globalThis & { [TIMER_KEY]?: ReturnType<typeof setInterval> };
  if (store[TIMER_KEY]) return;
  const run = () => {
    void expireOverdueTasks().catch(error => console.error("[expiry] 自动下架失败", error));
    void remindDueTasks().catch(error => console.error("[expiry] 到期提醒失败", error));
    void remindAwaitingConfirm().catch(error => console.error("[expiry] 确认提醒失败", error));
  };
  run();
  const timer = setInterval(run, SWEEP_INTERVAL_MS);
  if (typeof timer.unref === "function") timer.unref();
  store[TIMER_KEY] = timer;
}
