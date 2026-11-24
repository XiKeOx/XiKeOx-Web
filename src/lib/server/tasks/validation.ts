import { ApiError } from "../api";

/* 任务查询与接单入口的公共参数校验。作者: 蒋云龙(jyl) */

export const TASK_ID_MAX_LENGTH = 64;
const TASK_ID_PATTERN = /^[A-Za-z0-9_-]+$/;

/* 任务编号来自 order_id 生成规则,只允许字母数字、下划线和连字符。
   数据库仍使用参数化查询,这一层用于把明显非法输入挡在业务层之前。 */
export function validateTaskId(raw: string, label = "任务编号"): string {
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
