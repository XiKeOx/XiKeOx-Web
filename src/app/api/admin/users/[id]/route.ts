import { ok, readJson, serve } from "@/lib/server/api";
import { requireAdmin } from "@/lib/server/authz";
import { updateUserAccount, type UpdateUserInput } from "@/lib/server/users-service";

/* 管理员调整账号角色或状态: 目标范围与本人保护由服务层判定。作者: XiKeOx */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const actor = await requireAdmin();
    const { id } = await params;
    const body = await readJson<UpdateUserInput>(request);
    return ok(await updateUserAccount(actor, id, body));
  });
}
