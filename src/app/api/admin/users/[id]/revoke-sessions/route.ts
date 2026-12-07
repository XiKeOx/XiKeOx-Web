import { ok, serve } from "@/lib/server/api";
import { requireAdmin } from "@/lib/server/authz";
import { revokeUserSessions } from "@/lib/server/users-service";

/* 强制目标账号下线: 删除该账号全部会话并写审计。作者: XiKeOx */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const actor = await requireAdmin();
    const { id } = await params;
    return ok(await revokeUserSessions(actor, id));
  });
}
