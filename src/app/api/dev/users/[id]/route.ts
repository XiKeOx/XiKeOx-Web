import { ok, readJson, serve } from "@/lib/server/api";
import { requireDeveloper } from "@/lib/server/authz";
import { updateUserAccount, type UpdateUserInput } from "@/lib/server/users-service";

/* 开发者调整任意非开发者账号的角色或状态。作者: XiKeOx */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const actor = await requireDeveloper();
    const { id } = await params;
    const body = await readJson<UpdateUserInput>(request);
    return ok(await updateUserAccount(actor, id, body));
  });
}
