import { isTask, isUser, type Task, type TaskAction, type TaskDraft, type User } from "../tasks";

/* 审核结论字段由求助服务扩展; 用交叉类型读取, 避免页面依赖可选字段声明是否已合入 */
export type TaskReview = Task & { review_note?: string; reviewed_at?: string; reviewed_by?: string };

/* 被驳回求助的驳回原因, 无结论时返回空串 */
export function reviewNote(task: Task): string {
  return (((task as TaskReview).review_note) || "").trim();
}

export class ApiError extends Error {
  constructor(message: string, public status = 0) { super(message); this.name = "ApiError"; }
}

async function request(path: string, init: RequestInit = {}): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(path, { ...init, credentials: "same-origin", cache: "no-store", signal: controller.signal, headers: init.body instanceof FormData ? init.headers : { "Content-Type": "application/json", ...init.headers } });
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      const fallback = response.status === 401 ? "登录状态已失效，请重新登录" : response.status === 403 ? "当前账号无权执行此操作" : response.status === 404 ? "接口或求助尚不存在，请确认后端对接状态" : response.status === 409 ? "求助状态已变化，请刷新后重试" : "请求未完成，请稍后重试";
      const message = typeof body?.message === "string" ? body.message.slice(0, 160) : fallback;
      throw new ApiError(message || fallback, response.status);
    }
    if (!body || typeof body !== "object" || !("data" in body)) throw new ApiError("接口返回格式不符合约定，请核对接口对接说明");
    return body.data;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(controller.signal.aborted ? "请求超时，请检查网络后重试" : "无法连接服务，请检查网络或稍后重试");
  } finally { clearTimeout(timeout); }
}

function parseTask(data: unknown): Task {
  if (!isTask(data)) throw new ApiError("求助字段不完整或无效，请核对接口对接说明");
  return data;
}

/* 当前登录账号: 401 表示未登录或会话失效, 由 TaskProvider 清空本地状态并引导登录 */
export async function getCurrentUser(): Promise<User> {
  const user = await request("/api/auth/me");
  if (!isUser(user)) throw new ApiError("身份接口返回格式不符合约定");
  return user;
}

export async function loadTaskList(scope: "market" | "mine"): Promise<Task[]> {
  const list = await request("/api/tasks?scope=" + scope);
  if (!Array.isArray(list) || !list.every(isTask)) throw new ApiError("求助列表返回格式不符合约定");
  return list;
}

/* 大厅与本人求助合并去重; 大厅只含待接单, 本人求助含发布与接取的待审核与已驳回求助 */
export async function loadTaskLists(): Promise<Task[]> {
  const lists = await Promise.all([loadTaskList("market"), loadTaskList("mine")]);
  const tasks = new Map<string, Task>();
  for (const list of lists) for (const task of list) tasks.set(task.order_id, task);
  return [...tasks.values()];
}

export async function loadApiSnapshot(): Promise<{ user: User; tasks: Task[] }> {
  const user = await getCurrentUser();
  return { user, tasks: await loadTaskLists() };
}

export async function getApiTask(id: string) { return parseTask(await request(`/api/tasks/${encodeURIComponent(id)}`)); }
export async function createApiTask(draft: TaskDraft) { return parseTask(await request("/api/tasks", { method: "POST", body: JSON.stringify(draft) })); }

/* 被驳回求助修改后重新提交: 请求体与发布一致, 成功后状态回到待审核 */
export async function resubmitApiTask(id: string, draft: TaskDraft) {
  return parseTask(await request(`/api/tasks/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(draft) }));
}

export async function updateApiTask(id: string, action: TaskAction, payload?: string | File) {
  const root = `/api/tasks/${encodeURIComponent(id)}`;
  let path: string = action;
  let body: string | FormData = "{}";
  if (action === "start") { path = "progress"; body = JSON.stringify({ status: "进行中" }); }
  if (action === "deliver") {
    if (!(payload instanceof File)) throw new ApiError("请选择送达凭证图片");
    path = "progress";
    const form = new FormData(); form.set("status", "待确认"); form.set("proof", payload); body = form;
  }
  if (action === "cancel") body = JSON.stringify({ reason: payload });
  return parseTask(await request(`${root}/${path}`, { method: "POST", body }));
}
