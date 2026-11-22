import { isTask, isUser, type Task, type TaskAction, type TaskDraft, type User } from "../tasks";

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
      const fallback = response.status === 401 ? "登录状态已失效，请待后端登录接入后重新登录" : response.status === 403 ? "你没有执行此操作的权限" : response.status === 404 ? "接口或任务尚不存在，请确认后端对接状态" : response.status === 409 ? "任务状态已变化，请刷新后重试" : "请求未完成，请稍后重试";
      throw new ApiError(response.status === 401 ? fallback : typeof body?.message === "string" ? body.message.slice(0, 160) : fallback, response.status);
    }
    if (!body || typeof body !== "object" || !("data" in body)) throw new ApiError("接口返回格式不符合约定，请核对接口对接说明");
    return body.data;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(controller.signal.aborted ? "请求超时，请检查网络后重试" : "无法连接服务，请检查网络或稍后重试");
  } finally { clearTimeout(timeout); }
}

function parseTask(data: unknown): Task {
  if (!isTask(data)) throw new ApiError("任务字段不完整或无效，请核对接口对接说明");
  return data;
}

export async function loadApiSnapshot(): Promise<{ user: User; tasks: Task[] }> {
  const user = await request("/api/auth/me");
  if (!isUser(user)) throw new ApiError("身份接口返回格式不符合约定");
  const lists = await Promise.all([request("/api/tasks?scope=market"), request("/api/tasks?scope=mine")]);
  if (lists.some(list => !Array.isArray(list) || !list.every(isTask))) throw new ApiError("任务列表返回格式不符合约定");
  const tasks = new Map<string, Task>();
  for (const list of lists as Task[][]) for (const task of list) tasks.set(task.order_id, task);
  return { user, tasks: [...tasks.values()] };
}

export async function getApiTask(id: string) { return parseTask(await request(`/api/tasks/${encodeURIComponent(id)}`)); }
export async function createApiTask(draft: TaskDraft) { return parseTask(await request("/api/tasks", { method: "POST", body: JSON.stringify(draft) })); }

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
