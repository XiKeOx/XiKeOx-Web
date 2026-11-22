import { NextResponse } from "next/server";

/* 接口统一信封与错误处理: 成功返回 { data },失败返回非 2xx 与 { message }。作者: XiKeOx */

export class ApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = "ApiError";
  }
}

export function ok(data: unknown, status = 200): Response {
  return NextResponse.json({ data }, { status });
}

export function fail(status: number, message: string): Response {
  return NextResponse.json({ message }, { status });
}

/* 路由处理器统一包装: 业务校验抛 ApiError,其余异常按内部错误处理,不向客户端泄露实现细节 */
export async function serve(handler: () => Promise<Response>): Promise<Response> {
  try {
    return await handler();
  } catch (error) {
    if (error instanceof ApiError) return fail(error.status, error.message);
    console.error("[api] internal error:", error);
    return fail(500, "服务内部错误，请稍后重试");
  }
}

export async function readJson<T>(request: Request): Promise<T> {
  try {
    return await request.json() as T;
  } catch {
    throw new ApiError(400, "请求体不是有效的 JSON");
  }
}
