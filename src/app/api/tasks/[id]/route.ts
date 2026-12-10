import { ok, readJson, serve } from "@/lib/server/api";
import { requireActiveUser } from "@/lib/server/authz";
import { queryTaskById } from "@/lib/server/tasks/query";
import { resubmitTaskById } from "@/lib/server/tasks/update";
import type { TaskDraft } from "@/lib/tasks";

/* 求助详情与修改: 详情按可见性返回字段, PATCH 供发布者修改被驳回的求助并重新提交。作者: XiKeOx */

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const user = await requireActiveUser();
    return ok(await queryTaskById(id, user));
  });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const user = await requireActiveUser();
    const draft = await readJson<TaskDraft>(request);
    return ok(await resubmitTaskById(id, draft, user));
  });
}
