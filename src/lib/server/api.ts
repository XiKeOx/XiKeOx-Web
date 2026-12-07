import { NextResponse } from "next/server";
import type { LogScope } from "@/lib/logs/scopes";
import { logUnhandled } from "./logging/logger";
import { beginApiRequest } from "./logging/request";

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

/* 访问日志参数: 路由传入原始 request 时可记录方法与路径, 层级默认按操作者计算 */
export type ServeOptions = {
  request?: Request;
  scope?: LogScope;
};

/* 路由处理器统一包装: 业务校验抛 ApiError,其余异常按内部错误处理,不向客户端泄露实现细节。
   每次调用记录一条访问日志, 层级与操作者取路由通过 setLogContext 补充的会话身份。 */
export async function serve(handler: () => Promise<Response>, options?: ServeOptions | Request): Promise<Response> {
  const settings: ServeOptions = options instanceof Request ? { request: options } : (options ?? {});
  const tracker = beginApiRequest(settings.request, settings.scope);
  return tracker.run(async () => {
    try {
      const response = await handler();
      tracker.finish(response.status);
      return response;
    } catch (error) {
      if (error instanceof ApiError) {
        tracker.finish(error.status, error.message);
        return fail(error.status, error.message);
      }
      console.error("[api] internal error:", error);
      tracker.finish(500, "服务内部错误");
      logUnhandled(error, { requestId: tracker.requestId, method: tracker.method, path: tracker.path, status: 500 });
      return fail(500, "服务内部错误，请稍后重试");
    }
  });
}

export async function readJson<T>(request: Request): Promise<T> {
  try {
    return await request.json() as T;
  } catch {
    throw new ApiError(400, "请求体不是有效的 JSON");
  }
}
