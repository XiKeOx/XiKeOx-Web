import { ApiError } from "../api";
import { forceCancelTask, listAdminTasks, softDeleteTask, type AdminTaskPage } from "../tasks-service";
import type { Task, User } from "../../tasks";
import { normalizeReason, optionalReason, parseKeyword, parsePage, parsePageSize, parseStatusFilter, validateTaskId } from "./validation";

/* 管理端求助入口: 只做参数归一与契约对齐, 角色校验, 行锁与审计都在服务层事务内完成。作者: XiKeOx */

/* 软删除省略原因时写入的固定文案, 保证取消原因与审计记录始终可读 */
export const SOFT_DELETE_REASON = "管理员在求助管理页删除求助";

export async function adminTasks(params: URLSearchParams, actor: User): Promise<AdminTaskPage> {
  return listAdminTasks({
    status: parseStatusFilter(params.get("status")),
    keyword: parseKeyword(params.get("keyword")),
    page: parsePage(params.get("page")),
    pageSize: parsePageSize(params.get("pageSize")),
  }, actor);
}

export async function adminForceCancel(id: string, reason: unknown, actor: User): Promise<Task> {
  return forceCancelTask(validateTaskId(id), normalizeReason(reason, "强制取消原因"), actor);
}

export async function adminSoftDelete(id: string, reason: unknown, actor: User): Promise<Task> {
  return softDeleteTask(validateTaskId(id), optionalReason(reason, SOFT_DELETE_REASON), actor);
}

/* DELETE 允许不带请求体: 读空请求体时返回空对象, 非法 JSON 仍按 400 处理 */
export async function readOptionalJsonBody(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (!text.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    throw new ApiError(400, "请求体不是有效的 JSON");
  }
}
