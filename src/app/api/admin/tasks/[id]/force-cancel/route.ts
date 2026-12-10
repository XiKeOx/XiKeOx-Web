import { ok, readJson, serve } from "@/lib/server/api";
import { requireAdmin } from "@/lib/server/authz";
import { adminForceCancel } from "@/lib/server/tasks/admin";

/* 强制取消求助: 仅管理员与开发者, 必须填写原因, 状态改为已取消并写审计。作者: XiKeOx */

type ForceCancelBody = { reason?: unknown };

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const actor = await requireAdmin();
    const body = await readJson<ForceCancelBody>(request);
    return ok(await adminForceCancel(id, body?.reason, actor));
  });
}
