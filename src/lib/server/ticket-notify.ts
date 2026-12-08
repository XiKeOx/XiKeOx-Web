import { safeNotifyEvent, safeNotifyUsers } from "./notify-events";
import type { TicketDetail } from "./ticket-service";
import type { User } from "../tasks";

/* 工单通知: 在接口层于业务成功后调用, 按职责路由投递, 失败不影响业务结果。作者: XiKeOx */

function context(detail: TicketDetail, actor: User) {
  return {
    ticketType: detail.type,
    requesterId: detail.requester_id,
    assigneeId: detail.assignee_id,
    operatorId: actor.user_id,
  };
}

/* 同一次流转可能被重复提交, 以毫秒时间戳区分每次发生, 保证每次处理结果都能提醒到人 */
function occurrence(): string { return String(Date.now()); }

function label(detail: TicketDetail): string {
  return "工单「" + detail.title + "」(" + detail.ticket_id + ")";
}

export async function notifyTicketCreated(detail: TicketDetail, actor: User): Promise<void> {
  await safeNotifyEvent("ticket.created", { title: "新工单待处理", body: label(detail) + " 已提交", refType: "ticket", refId: detail.ticket_id }, context(detail, actor));
}

export async function notifyTicketClaimed(detail: TicketDetail, actor: User): Promise<void> {
  await safeNotifyEvent("ticket.claimed", { title: "工单已受理", body: label(detail) + " 已有处理人受理", refType: "ticket", refId: detail.ticket_id, dedupeKey: occurrence() }, context(detail, actor));
}

export async function notifyTicketSupplement(detail: TicketDetail, actor: User): Promise<void> {
  await safeNotifyEvent("ticket.need_info", { title: "工单需要补充材料", body: label(detail) + " 需要你补充说明", refType: "ticket", refId: detail.ticket_id, dedupeKey: occurrence() }, context(detail, actor));
}

export async function notifyTicketResolved(detail: TicketDetail, actor: User): Promise<void> {
  await safeNotifyEvent("ticket.resolved", { title: "工单已处理", body: label(detail) + " 已给出处理结论", refType: "ticket", refId: detail.ticket_id, dedupeKey: occurrence() }, context(detail, actor));
}

export async function notifyTicketReopened(detail: TicketDetail, actor: User): Promise<void> {
  await safeNotifyEvent("ticket.reopened", { title: "工单已重新打开", body: label(detail) + " 已由提交人重新打开", refType: "ticket", refId: detail.ticket_id, dedupeKey: occurrence() }, context(detail, actor));
}

export async function notifyTicketCopied(detail: TicketDetail, actor: User): Promise<void> {
  await safeNotifyEvent("ticket.copied", { title: "工单已复制", body: label(detail) + " 已复制为新的工单", refType: "ticket", refId: detail.ticket_id, dedupeKey: occurrence() }, context(detail, actor));
}

export async function notifyTicketTransferred(detail: TicketDetail, actor: User): Promise<void> {
  await safeNotifyUsers([detail.assignee_id], { category: "ticket", eventKey: "ticket.escalated", title: "工单已转派给你", body: label(detail) + " 已转交给你处理", refType: "ticket", refId: detail.ticket_id, dedupeKey: occurrence() });
}

export async function notifyTicketReplied(detail: TicketDetail, actor: User): Promise<void> {
  const counterpart = actor.user_id === detail.requester_id ? detail.assignee_id : detail.requester_id;
  await safeNotifyUsers([counterpart], { category: "ticket", eventKey: "ticket.replied", title: "工单有新回复", body: label(detail) + " 有一条新的回复", refType: "ticket", refId: detail.ticket_id, dedupeKey: occurrence() });
}

export async function notifyTicketCancelled(detail: TicketDetail, actor: User): Promise<void> {
  const counterpart = actor.user_id === detail.requester_id ? detail.assignee_id : detail.requester_id;
  await safeNotifyUsers([counterpart], { category: "ticket", eventKey: "ticket.cancelled", title: "工单已撤销", body: label(detail) + " 已被撤销", refType: "ticket", refId: detail.ticket_id, dedupeKey: occurrence() });
}
