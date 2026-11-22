import { ok, serve } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";
import { claimTask } from "@/lib/server/tasks-service";

/* 接单: 服务端原子接单,不依赖客户端状态。作者: XiKeOx */

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const user = await requireUser();
    return ok(await claimTask(id, user));
  });
}
