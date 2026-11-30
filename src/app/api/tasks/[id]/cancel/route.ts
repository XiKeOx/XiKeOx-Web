import { ok, readJson, serve } from "@/lib/server/api";
import { requireActiveUser } from "@/lib/server/authz";
import { cancelTask } from "@/lib/server/tasks-service";
import { validateTaskId } from "@/lib/server/tasks/validation";

/* 取消任务: 发布者在待审核与待接单可取消, 已接单阶段发布者与接单者均可取消; 必须填写原因。作者: XiKeOx */

type CancelBody = { reason?: unknown };

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const user = await requireActiveUser();
    const body = await readJson<CancelBody>(request);
    return ok(await cancelTask(validateTaskId(id), user, typeof body?.reason === "string" ? body.reason : ""));
  });
}
