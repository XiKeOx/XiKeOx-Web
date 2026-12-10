import { ApiError } from "../api";
import { TASK_STATUSES, type TaskDraft, type TaskStatus, type TaskType } from "../../tasks";

/* 求助入口公共参数校验: 查询, 接单, 发布, 修改与管理端筛选共用。作者: XiKeOx */

export const TASK_ID_MAX_LENGTH = 64;
const TASK_ID_PATTERN = /^[A-Za-z0-9_-]+$/;

/* 求助编号来自 order_id 生成规则,只允许字母数字、下划线和连字符。
   数据库仍使用参数化查询,这一层用于把明显非法输入挡在业务层之前。 */
export function validateTaskId(raw: string, label = "求助编号"): string {
  const id = typeof raw === "string" ? raw.trim() : "";
  if (!id || id.length > TASK_ID_MAX_LENGTH || !TASK_ID_PATTERN.test(id)) {
    throw new ApiError(400, `${label}格式不正确`);
  }
  return id;
}

/* 列表 scope 只接受契约约定的两个取值,避免把未知值透传到服务层。 */
export function parseListScope(raw: unknown): "market" | "mine" {
  if (raw !== "market" && raw !== "mine") {
    throw new ApiError(400, "scope 仅支持 market 或 mine");
  }
  return raw;
}

function readText(source: Record<string, unknown>, key: string, label: string): string {
  const value = source[key];
  if (typeof value !== "string") throw new ApiError(400, `${label}格式不正确`);
  return value;
}

/* 发布与修改共用的载荷校验: 先把字段收窄成 TaskDraft, 再交给 validateDraft 做业务校验,
   避免非字符串字段在 trim 处抛出未捕获异常而变成 500 */
export function parseTaskDraft(raw: unknown): TaskDraft {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new ApiError(400, "请求体缺少求助字段");
  const body = raw as Record<string, unknown>;
  const fee = body.fee;
  const itemNote = body.item_note;
  if (itemNote !== undefined && itemNote !== null && typeof itemNote !== "string") throw new ApiError(400, "物品说明格式不正确");
  return {
    title: readText(body, "title", "求助标题"),
    order_type: readText(body, "order_type", "求助类型") as TaskType,
    pickup_location: readText(body, "pickup_location", "取件地点"),
    delivery_location: readText(body, "delivery_location", "送达地点"),
    expect_time: readText(body, "expect_time", "期望送达时间"),
    /* 非数字跑腿费交给 validateDraft 报出统一的错误文案 */
    fee: typeof fee === "number" ? fee : Number.NaN,
    item_note: typeof itemNote === "string" ? itemNote : undefined,
  };
}

/* 管理端状态筛选: 空值表示不限, 其余必须是状态枚举的取值 */
export function parseStatusFilter(raw: string | null): TaskStatus | null {
  const value = (raw || "").trim();
  if (!value) return null;
  if (!TASK_STATUSES.includes(value as TaskStatus)) throw new ApiError(400, "status 不是有效的求助状态");
  return value as TaskStatus;
}

export function parseKeyword(raw: string | null): string | null {
  const value = (raw || "").trim();
  if (!value) return null;
  if (value.length > 60) throw new ApiError(400, "关键字不能超过60字");
  return value;
}

export function parsePage(raw: string | null): number {
  const value = (raw || "").trim();
  if (!value) return 1;
  const page = Number(value);
  if (!Number.isInteger(page) || page < 1) throw new ApiError(400, "page 必须是大于0的整数");
  return page;
}

export function parsePageSize(raw: string | null): number {
  const value = (raw || "").trim();
  if (!value) return 20;
  const size = Number(value);
  if (!Number.isInteger(size) || size < 1 || size > 100) throw new ApiError(400, "pageSize 必须是1到100之间的整数");
  return size;
}

/* 取消与强制取消的原因: 必填, 与数据库 varchar(200) 对齐 */
export function normalizeReason(raw: unknown, label = "取消原因"): string {
  const reason = typeof raw === "string" ? raw.trim() : "";
  if (!reason) throw new ApiError(400, `请填写${label}`);
  if (reason.length > 200) throw new ApiError(400, `${label}不能超过200字`);
  return reason;
}

/* 软删除原因允许省略, 省略时使用固定文案, 保证审计记录始终带原因 */
export function optionalReason(raw: unknown, fallback: string, label = "删除原因"): string {
  const reason = typeof raw === "string" ? raw.trim() : "";
  if (!reason) return fallback;
  if (reason.length > 200) throw new ApiError(400, `${label}不能超过200字`);
  return reason;
}
