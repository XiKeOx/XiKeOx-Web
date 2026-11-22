export const TASK_TYPES = ["代取", "代送", "代买"] as const;
export const TASK_STATUSES = ["待接单", "已接单", "进行中", "待确认", "已完成", "已取消"] as const;
export type TaskType = (typeof TASK_TYPES)[number];
export type TaskStatus = (typeof TASK_STATUSES)[number];
export type User = { user_id: string; display_name: string; role: "publisher" | "runner"; verified: boolean };
export type Task = {
  order_id: string;
  title: string;
  order_type: TaskType;
  publisher_id: string;
  publisher_name: string;
  taker_id: string | null;
  taker_name: string | null;
  pickup_location: string;
  delivery_location: string;
  expect_time: string;
  fee: number;
  item_note?: string;
  status: TaskStatus;
  created_at: string;
  updated_at: string;
  proof_url?: string;
  cancel_reason?: string;
  cancel_by?: string;
};
export type TaskDraft = Pick<Task, "title" | "order_type" | "pickup_location" | "delivery_location" | "expect_time" | "fee" | "item_note">;
export type TaskAction = "claim" | "start" | "deliver" | "confirm" | "cancel";
export type DraftErrors = Partial<Record<keyof TaskDraft, string>>;

/* 演示地点，实际校园地点清单由组内确认后统一替换。 */
export const CAMPUS_LOCATIONS = ["校园快递服务站", "第一教学楼", "第二教学楼", "图书馆", "第一食堂", "第二食堂", "学生公寓1栋", "学生公寓2栋", "学生公寓3栋", "大学生活动中心"];
export const FRONTEND_AUTHOR = "韩萱宁";
export const PROJECT_AUTHOR = "XiKeOx";
export const API_MODE = process.env.NEXT_PUBLIC_API_MODE === "api" ? "api" : "demo";

export function isParticipant(task: Task, user: User | null) {
  return !!user && (task.publisher_id === user.user_id || task.taker_id === user.user_id);
}

export function canAct(task: Task, user: User | null, action: TaskAction) {
  if (!user?.verified) return false;
  const owner = user.user_id === task.publisher_id;
  const taker = user.user_id === task.taker_id;
  switch (action) {
    case "claim": return user.role === "runner" && !owner && task.status === "待接单" && !task.taker_id;
    case "start": return user.role === "runner" && taker && task.status === "已接单";
    case "deliver": return user.role === "runner" && taker && task.status === "进行中";
    case "confirm": return user.role === "publisher" && owner && task.status === "待确认";
    case "cancel": return (owner && task.status === "待接单") || ((owner || taker) && task.status === "已接单");
  }
}

export function validateDraft(draft: TaskDraft, now = Date.now()): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.title.trim() || draft.title.trim().length > 40) errors.title = "请填写1—40字的任务标题";
  if (!TASK_TYPES.includes(draft.order_type)) errors.order_type = "请选择有效的任务类型";
  if (!CAMPUS_LOCATIONS.includes(draft.pickup_location)) errors.pickup_location = "请选择校内取件地点";
  if (!CAMPUS_LOCATIONS.includes(draft.delivery_location)) errors.delivery_location = "请选择校内送达地点";
  if (!Number.isFinite(draft.fee) || draft.fee <= 0 || !Number.isSafeInteger(Math.round(draft.fee * 100)) || Math.abs(draft.fee * 100 - Math.round(draft.fee * 100)) > 0.00001) errors.fee = "跑腿费须大于0，且最多保留两位小数";
  if (!Number.isFinite(Date.parse(draft.expect_time)) || Date.parse(draft.expect_time) <= now) errors.expect_time = "期望送达时间须晚于现在";
  if ((draft.item_note || "").length > 200) errors.item_note = "物品说明不能超过200字";
  return errors;
}

export function formatDate(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "时间待确认";
  const parts = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(date);
  return `${parts}+08:00`;
}

export function shortDate(value: string) {
  return new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(value));
}

export function money(value: number) { return value.toFixed(2).replace(/\.00$/, ""); }

export function isSafeImageUrl(value: string) {
  return /^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(value) || /^\/(?!\/)/.test(value) || /^https:\/\//.test(value);
}

export function validateProof(file: File | undefined) {
  if (!file) return "请选择一张能反映交接位置的送达凭证";
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return "仅支持JPG、PNG或WebP图片";
  if (file.size <= 0 || file.size > 5 * 1024 * 1024) return "图片须大于0且不超过5MB";
  return null;
}

export function isTask(value: unknown): value is Task {
  if (!value || typeof value !== "object") return false;
  const task = value as Record<string, unknown>;
  return ["order_id", "title", "publisher_id", "publisher_name", "pickup_location", "delivery_location", "expect_time", "created_at", "updated_at"].every(key => typeof task[key] === "string")
    && TASK_TYPES.includes(task.order_type as TaskType) && TASK_STATUSES.includes(task.status as TaskStatus)
    && typeof task.fee === "number" && Number.isFinite(task.fee) && task.fee > 0
    && ["expect_time", "created_at", "updated_at"].every(key => Number.isFinite(Date.parse(task[key] as string)))
    && (task.taker_id === null || typeof task.taker_id === "string") && (task.taker_name === null || typeof task.taker_name === "string")
    && ["item_note", "proof_url", "cancel_reason", "cancel_by"].every(key => task[key] === undefined || typeof task[key] === "string");
}

export function isUser(value: unknown): value is User {
  if (!value || typeof value !== "object") return false;
  const user = value as Record<string, unknown>;
  return typeof user.user_id === "string" && typeof user.display_name === "string" && ["publisher", "runner"].includes(user.role as string) && typeof user.verified === "boolean";
}
