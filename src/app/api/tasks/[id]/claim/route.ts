import { ok, serve } from "@/lib/server/api";
import { requireActiveUser } from "@/lib/server/authz";
import { claimTaskById } from "@/lib/server/tasks/claim";

/* 接单: 服务端原子接单, 不依赖客户端状态。作者: XiKeOx */

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const user = await requireActiveUser();
    return ok(await claimTaskById(id, user));
  });
}
