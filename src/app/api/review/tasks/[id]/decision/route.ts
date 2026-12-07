import { ok, readJson, serve } from "@/lib/server/api";
import { requireStaff } from "@/lib/server/authz";
import { decideReviewTask } from "@/lib/server/review-service";

/* 审核判定接口: 通过进入待接单, 驳回进入已驳回; 判定与审计同事务完成。作者: XiKeOx */

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const user = await requireStaff();
    const body = await readJson<{ decision?: unknown; note?: unknown }>(request);
    return ok(await decideReviewTask(user, id, body ?? {}));
  });
}
