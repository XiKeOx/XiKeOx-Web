import { ok, serve } from "@/lib/server/api";
import { requireUser } from "@/lib/server/authz";
import { copyTicket, type TicketCopyInput } from "@/lib/server/ticket-service";
import { notifyTicketCopied } from "@/lib/server/ticket-notify";
import { readOptionalJson } from "../../_body";

/* 复制工单: 预填类型, 标题, 正文与关联对象, 原工单不受影响, copy_of 记录源编号。作者: XiKeOx */

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return serve(async () => {
    const { id } = await params;
    const user = await requireUser();
    const input = await readOptionalJson<TicketCopyInput>(request);
    const detail = await copyTicket(id, user, input);
    await notifyTicketCopied(detail, user);
    return ok(detail, 201);
  });
}
