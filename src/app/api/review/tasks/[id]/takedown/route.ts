import { ok, readJson, serve } from "@/lib/server/api";
import { requireStaff } from "@/lib/server/authz";
import { takeDownTask } from "@/lib/server/review-service";

/* 违规求助下架: 审核员, 管理员与开发者可用, 必须填写原因, 状态改为已取消并写审计。作者: XiKeOx */

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const user = await requireStaff();
    const body = await readJson<{ reason?: unknown }>(request);
    return ok(await takeDownTask(user, id, body ?? {}));
  });
}
