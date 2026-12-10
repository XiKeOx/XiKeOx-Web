import Link from "next/link";
import { PROJECT_AUTHOR } from "@/lib/tasks";
export default function NotFound() {
  return <main className="standalone-state"><span className="eyebrow">404</span><h1>这条路暂时没有求助</h1><p>页面不存在，请回到求助大厅继续看看。</p><Link href="/tasks" className="button primary">返回求助大厅</Link><footer>{PROJECT_AUTHOR}</footer></main>;
}
