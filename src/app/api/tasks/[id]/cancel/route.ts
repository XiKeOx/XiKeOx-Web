import { ApiError, ok, readJson, serve } from "@/lib/server/api";
import { requireUser } from "@/lib/server/auth";
import { cancelTask } from "@/lib/server/tasks-service";

/* 取消任务: 按规则校验发起人身份与任务状态。作者: XiKeOx */

type CancelBody = { reason?: string };

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const user = await requireUser();
    const body = await readJson<CancelBody>(request);
    return ok(await cancelTask(id, user, body.reason || ""));
  });
}
