import { ok, serve } from "@/lib/server/api";
import { requireAdmin } from "@/lib/server/authz";
import { adminSoftDelete, readOptionalJsonBody } from "@/lib/server/tasks/admin";

/* 软删除任务: 以强制取消的方式下架, 保留任务记录与审计, 不提供物理删除。作者: XiKeOx */

type DeleteBody = { reason?: unknown };

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const actor = await requireAdmin();
    const body = await readOptionalJsonBody(request) as DeleteBody;
    return ok(await adminSoftDelete(id, body.reason, actor));
  });
}
