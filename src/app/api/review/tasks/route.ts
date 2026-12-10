import { ok, serve } from "@/lib/server/api";
import { requireStaff } from "@/lib/server/authz";
import { listReviewQueue } from "@/lib/server/review-service";

/* 审核队列接口: 审核员, 管理员与开发者可读, 默认返回待审核求助, 支持 status 筛选。作者: XiKeOx */

export async function GET(request: Request) {
  return serve(async () => {
    const user = await requireStaff();
    const status = new URL(request.url).searchParams.get("status");
    return ok(await listReviewQueue(user, status));
  });
}
