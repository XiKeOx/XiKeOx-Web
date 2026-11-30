import { ok, serve } from "@/lib/server/api";
import { requireUser } from "@/lib/server/authz";
import { closeTicket, type TicketNoteInput } from "@/lib/server/ticket-service";
import { readOptionalJson } from "../../_body";

/* 关闭工单: 已解决转为已关闭, 提交人或处理人确认。作者: XiKeOx */

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const user = await requireUser();
    const input = await readOptionalJson<TicketNoteInput>(request);
    return ok(await closeTicket(id, user, input));
  });
}
