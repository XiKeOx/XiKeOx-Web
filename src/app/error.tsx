"use client";
import Link from "next/link";
import { FRONTEND_AUTHOR, PROJECT_AUTHOR } from "@/lib/tasks";
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <div className="standalone-state" role="alert"><h1>页面暂时没有加载成功</h1><p>可以重新加载，或回到任务大厅。</p><button className="button primary" onClick={reset}>重新加载</button><Link href="/tasks" className="button secondary">返回任务大厅</Link><footer>{PROJECT_AUTHOR} · 前端实现：{FRONTEND_AUTHOR}</footer></div>;
}
