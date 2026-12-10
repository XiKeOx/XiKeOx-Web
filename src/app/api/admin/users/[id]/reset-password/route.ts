import { ok, readJson, serve } from "@/lib/server/api";
import { requireAdmin } from "@/lib/server/authz";
import { resetUserPassword } from "@/lib/server/users-service";

/* 重置账号密码: 支持指定或随机密码, 强制改密并清除该账号全部会话。作者: XiKeOx */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const actor = await requireAdmin();
    const { id } = await params;
    const body = await readJson<{ password?: unknown }>(request).catch(() => ({ password: undefined }));
    const response = ok(await resetUserPassword(actor, id, body.password));
    response.headers.set("Cache-Control", "no-store");
    return response;
  });
}
