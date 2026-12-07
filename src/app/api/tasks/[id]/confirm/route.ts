import { ok, serve } from "@/lib/server/api";
import { requireActiveUser } from "@/lib/server/authz";
import { confirmTask } from "@/lib/server/tasks-service";
import { validateTaskId } from "@/lib/server/tasks/validation";

/* 发布者确认完成: 仅待确认状态且已有送达凭证。作者: XiKeOx */

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const user = await requireActiveUser();
    return ok(await confirmTask(validateTaskId(id), user));
  });
}
