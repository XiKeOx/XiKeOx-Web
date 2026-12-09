import { isUser, type User } from "../tasks";

/* 认证接口的浏览器端封装: 只负责请求与字段校验, 权限判定全部在服务端完成。作者: XiKeOx */

export class AuthApiError extends Error {
  constructor(message: string, public status = 0) {
    super(message);
    this.name = "AuthApiError";
  }
}

/* 与服务层 src/lib/server/config.ts 的口令策略保持一致, 仅用于提交前的提示 */
export const PASSWORD_MIN_LENGTH = 6;
export const PASSWORD_MAX_LENGTH = 64;

export const USER_ID_PATTERN = /^[A-Za-z0-9_-]{4,32}$/;
export const DISPLAY_NAME_MAX_LENGTH = 20;

export type LoginResult = { user: User; restricted: boolean };
export type PasswordResult = { user: User; redirect: string };

type Envelope = { data?: unknown; message?: unknown };

const STATUS_MESSAGES: Record<number, string> = {
  401: "登录状态已失效，请重新登录",
  403: "当前账号无权执行此操作",
  404: "接口尚不存在，请确认后端对接状态",
  409: "提交冲突，请刷新后重试",
  429: "操作过于频繁，请稍后再试",
};

async function request(path: string, payload: unknown, method: "POST" | "PATCH" = "POST"): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(path, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const body = await response.json().catch(() => null) as Envelope | null;
    if (!response.ok) {
      const message = typeof body?.message === "string" && body.message ? body.message.slice(0, 160) : STATUS_MESSAGES[response.status] || "请求未完成，请稍后重试";
      throw new AuthApiError(message, response.status);
    }
    if (!body || typeof body !== "object" || !("data" in body)) throw new AuthApiError("接口返回格式不符合约定");
    return body.data;
  } catch (error) {
    if (error instanceof AuthApiError) throw error;
    throw new AuthApiError(controller.signal.aborted ? "请求超时，请稍后重试" : "无法连接服务，请检查网络后重试");
  } finally {
    clearTimeout(timeout);
  }
}

/* 学号与口令登录, 失败时不区分账号不存在与口令错误 */
export async function login(userId: string, password: string): Promise<LoginResult> {
  const data = await request("/api/auth/login", { user_id: userId, password });
  if (!isUser(data)) throw new AuthApiError("登录接口返回格式不符合约定");
  const restricted = (data as User & { restricted?: unknown }).restricted === true;
  return { user: data, restricted: restricted || data.status !== "active" };
}

/* 注册验证码: 先向邮箱发送一次性验证码, 注册时一并提交 */
export async function sendRegisterCode(email: string): Promise<void> {
  await request("/api/auth/register/code", { email });
}

export async function register(input: { user_id: string; display_name: string; password: string; email?: string; code?: string }): Promise<User> {
  const data = await request("/api/auth/register", input);
  if (!isUser(data)) throw new AuthApiError("注册接口返回格式不符合约定");
  return data;
}

/* 邮箱变更: 发送新邮箱验证码, 再凭验证码与当前口令提交 */
export async function sendEmailChangeCode(email: string): Promise<void> {
  await request("/api/account/email/code", { email });
}

export async function changeEmail(email: string, code: string, password: string): Promise<string> {
  const data = await request("/api/account/email", { email, code, password }, "PATCH");
  const value = data && typeof data === "object" ? (data as { email?: unknown }).email : undefined;
  if (typeof value !== "string") throw new AuthApiError("邮箱变更接口返回格式不符合约定");
  return value;
}

export async function getAccountEmail(): Promise<string | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch("/api/account/email", { credentials: "same-origin", cache: "no-store", signal: controller.signal });
    const body = await response.json().catch(() => null) as { data?: unknown; message?: unknown } | null;
    if (!response.ok) {
      const message = body && typeof body.message === "string" ? body.message : "无法读取邮箱";
      throw new AuthApiError(message, response.status);
    }
    const email = body && body.data && typeof body.data === "object" ? (body.data as { email?: unknown }).email : null;
    return typeof email === "string" ? email : null;
  } catch (error) {
    if (error instanceof AuthApiError) throw error;
    throw new AuthApiError(controller.signal.aborted ? "请求超时，请稍后重试" : "无法连接服务，请检查网络后重试");
  } finally {
    clearTimeout(timeout);
  }
}

/* next 为改密后希望回到的站内路径, 由服务端判定是否可用并回传 redirect */
export async function changePassword(currentPassword: string, newPassword: string, nextPath: string): Promise<PasswordResult> {
  const data = await request("/api/auth/password", { current_password: currentPassword, new_password: newPassword, next: nextPath });
  if (!data || typeof data !== "object") throw new AuthApiError("口令修改接口返回格式不符合约定");
  const payload = data as { user?: unknown; redirect?: unknown };
  if (!isUser(payload.user)) throw new AuthApiError("口令修改接口返回格式不符合约定");
  const redirect = typeof payload.redirect === "string" && payload.redirect.startsWith("/") && !payload.redirect.startsWith("//") ? payload.redirect : "/tasks";
  return { user: payload.user, redirect };
}

/* 申诉工单由工单模块实现, 这里只提交标题与说明并跳转, 不依赖响应字段 */
export async function submitAppeal(title: string, body: string): Promise<void> {
  await request("/api/appeals", { title, body });
}
