import { ok, serve } from "@/lib/server/api";
import { requireAdmin } from "@/lib/server/authz";
import { resetUserPassword } from "@/lib/server/users-service";

/* 重置账号密码: 生成临时密码并强制改密, 同时清除该账号全部会话。作者: XiKeOx */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const actor = await requireAdmin();
    const { id } = await params;
    return ok(await resetUserPassword(actor, id));
  });
}
