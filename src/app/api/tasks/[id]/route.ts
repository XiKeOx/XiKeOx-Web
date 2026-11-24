import { ok, serve } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";
import { queryTaskById } from "@/lib/server/tasks/query";

/* 任务详情: 参与者可见全部字段,非参与者隐藏物品说明,送达凭证与取消信息。作者: 蒋云龙(jyl) */

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const user = await requireUser();
    return ok(await queryTaskById(id, user));
  });
}
