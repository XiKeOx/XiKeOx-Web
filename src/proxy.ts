import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE_NAME } from "@/lib/server/config";

/* 页面级乐观登录校验: 只检查会话 Cookie 是否存在, 不查询数据库, 真实鉴权仍由页面布局与接口完成。
   命中即为需要登录的页面, 未登录统一跳转登录入口。演示模式不访问接口, 不做登录拦截。作者: XiKeOx */

/* 与 src/app/(user)/layout.tsx 约定的原始路径请求头, 供强制改密与角色跳转判定 */
const PATH_HEADER = "x-xikeox-path";

/* 演示模式只使用浏览器本地数据, 与 NEXT_PUBLIC_API_MODE 的取值保持一致 */
const API_MODE = process.env.NEXT_PUBLIC_API_MODE === "api" ? "api" : "demo";

/* 回跳参数只接受站内路径, 不携带协议与主机, 避免被重定向到站外 */
function nextParam(value: string): string {
  return value.startsWith("/") && !value.startsWith("//") ? value : "";
}

export function proxy(request: NextRequest) {
  if (API_MODE !== "api") return NextResponse.next();
  if (!request.cookies.has(SESSION_COOKIE_NAME)) {
    const login = request.nextUrl.clone();
    /* 客户端导航会附带 _rsc 缓存参数, 回跳路径不需要保留 */
    const search = new URLSearchParams(request.nextUrl.searchParams);
    search.delete("_rsc");
    const target = nextParam(request.nextUrl.pathname + (search.toString() ? "?" + search.toString() : ""));
    login.pathname = "/login";
    login.search = target ? "?next=" + encodeURIComponent(target) : "";
    return NextResponse.redirect(login);
  }
  /* 客户端导航会附带 _rsc 缓存参数, 回跳路径不需要保留 */
  const url = request.nextUrl.clone();
  url.searchParams.delete("_rsc");
  /* 请求头只携带路径, 用于服务端布局回跳, 不携带任何身份信息 */
  const headers = new Headers(request.headers);
  headers.set(PATH_HEADER, encodeURI(url.pathname + url.search));
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: [
    "/tasks",
    "/tasks/:path*",
    "/my-tasks",
    "/my-tasks/:path*",
    "/tickets",
    "/tickets/:path*",
    "/notifications",
    "/notifications/:path*",
    "/messages",
    "/messages/:path*",
    "/profile",
    "/profile/:path*",
    "/admin",
    "/admin/:path*",
  ],
};
