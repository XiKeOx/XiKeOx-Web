import { ok, serve } from "@/lib/server/api";
import { requireActiveUser } from "@/lib/server/authz";
import { listTaskEvents } from "@/lib/server/tasks/events";
import { validateTaskId } from "@/lib/server/tasks/validation";

/* 任务处理记录: 参与方与处理角色可读, 只返回事件与操作者昵称, 不返回内部备注。作者: XiKeOx */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const user = await requireActiveUser();
    return ok(await listTaskEvents(validateTaskId(id), user));
  });
}
