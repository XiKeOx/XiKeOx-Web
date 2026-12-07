import { ok, serve } from "@/lib/server/api";
import { requireUser } from "@/lib/server/authz";
import { getTicketFor } from "@/lib/server/ticket-service";

/* 工单详情: 消息按可见性裁剪, 内部备注不会出现在提交人的响应中。作者: XiKeOx */

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const user = await requireUser();
    return ok(await getTicketFor(id, user));
  });
}
