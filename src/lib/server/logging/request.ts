import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import { isRole } from "@/lib/roles";
import { ROLE_WRITE_SCOPE, type LogLevel, type LogScope } from "@/lib/logs/scopes";
import { LOG_ACCESS } from "./config";
import { getLogContext, runWithLogContext, updateLogContext, writeLog } from "./logger";

/* 请求日志: 生成请求编号, 记录访问日志, 提供路由补充操作者与层级的入口。
   访问日志层级取操作者身份, 无法获取操作者时记为 user 级; 4xx 为 warn, 5xx 为 error。作者: XiKeOx */

export type RequestTracker = {
  requestId: string;
  method?: string;
  path?: string;
  startedAt: number;
  run: <T>(handler: () => Promise<T>) => Promise<T>;
  finish: (status: number, message?: string) => void;
};

type AmbientStore = { type?: string; url?: { pathname?: string; search?: string } };
type AmbientAccessor = { getStore?: () => AmbientStore | undefined };

let ambientModule: { workUnitAsyncStorageInstance?: AmbientAccessor } | null | undefined;

export function newRequestId(): string {
  return "req_" + randomBytes(4).toString("hex");
}

/* 框架在路由处理器执行期间维护请求上下文; 路由未显式传入 request 时尽力取出 pathname, 失败不影响请求 */
function ambientAccessor(): AmbientAccessor | null {
  if (ambientModule !== undefined) return ambientModule?.workUnitAsyncStorageInstance ?? null;
  ambientModule = null;
  try {
    const require = createRequire(path.join(process.cwd(), "package.json"));
    ambientModule = require("next/dist/server/app-render/work-unit-async-storage-instance") as { workUnitAsyncStorageInstance?: AmbientAccessor };
  } catch {
    /* 框架内部模块不可用时只缺少路径信息 */
  }
  return ambientModule?.workUnitAsyncStorageInstance ?? null;
}

function ambientRequestPath(): string | undefined {
  try {
    const store = ambientAccessor()?.getStore?.();
    if (store && (store.type === undefined || store.type === "request") && store.url?.pathname) return store.url.pathname;
  } catch {
    /* 框架内部结构变化时忽略 */
  }
  return undefined;
}

function requestInfo(request?: Request | null): { method?: string; path?: string } {
  if (!request) return { path: ambientRequestPath() };
  let pathname: string | undefined;
  try {
    pathname = new URL(request.url).pathname;
  } catch {
    pathname = request.url?.split("?")[0];
  }
  return { method: request.method, path: pathname };
}

function accessLevel(status: number): LogLevel {
  if (status >= 500) return "error";
  if (status >= 400) return "warn";
  return "info";
}

function accessEvent(status: number): string {
  if (status >= 500) return "api.request.failed";
  if (status >= 400) return "api.request.rejected";
  return "api.request";
}

/* 路由鉴权后调用: 补充操作者与层级, 供访问日志与业务日志使用 */
export function setLogContext(patch: { actorId?: string | null; actorRole?: string | null; scope?: LogScope }): void {
  try {
    updateLogContext(patch);
  } catch {
    /* 上下文缺失时忽略 */
  }
}

export function currentRequestId(): string | undefined {
  return getLogContext().requestId;
}

export function beginApiRequest(request?: Request | null, scope?: LogScope): RequestTracker {
  const info = requestInfo(request);
  const requestId = newRequestId();
  const startedAt = Date.now();
  let finished = false;
  return {
    requestId,
    method: info.method,
    path: info.path,
    startedAt,
    run<T>(handler: () => Promise<T>): Promise<T> {
      return runWithLogContext({ requestId, scope }, handler);
    },
    finish(status: number, message?: string): void {
      if (finished) return;
      finished = true;
      if (!LOG_ACCESS) return;
      try {
        const context = getLogContext();
        const actorRole = isRole(context.actorRole) ? context.actorRole : null;
        /* 无法获取操作者身份时按 user 级记录 */
        const logScope: LogScope = context.scope ?? (actorRole ? ROLE_WRITE_SCOPE[actorRole] : "user");
        writeLog({
          scope: logScope,
          level: accessLevel(status),
          event: accessEvent(status),
          msg: message,
          requestId,
          method: info.method,
          path: info.path,
          status,
          durationMs: Date.now() - startedAt,
          actorId: context.actorId ?? null,
          actorRole,
        });
      } catch {
        /* 日志失败不影响响应 */
      }
    },
  };
}
