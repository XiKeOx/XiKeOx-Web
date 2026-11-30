import { ApiError } from "@/lib/server/api";

/* 工单接口的可选请求体读取: 无请求体时视为空对象, 供只带动作参数的接口复用。作者: XiKeOx */

export async function readOptionalJson<T>(request: Request): Promise<T> {
  const raw = await request.text();
  if (!raw.trim()) return {} as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new ApiError(400, "请求体不是有效的 JSON");
  }
}
