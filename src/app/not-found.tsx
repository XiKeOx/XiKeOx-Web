import Link from "next/link";
import { FRONTEND_AUTHOR, PROJECT_AUTHOR } from "@/lib/tasks";
export default function NotFound() {
  return <main className="standalone-state"><span className="eyebrow">404 / CAMPUS TASKS</span><h1>这条路暂时没有任务</h1><p>页面不存在，请回到任务大厅继续看看。</p><Link href="/tasks" className="button primary">返回任务大厅</Link><footer>{PROJECT_AUTHOR} · 前端实现：{FRONTEND_AUTHOR}</footer></main>;
}
