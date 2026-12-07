import { notifyEvent, notifyUsers, type NotificationPayload } from "./notification-service";
import type { EventKey, NotifyContext } from "../notify-routing";

/* 通知出口: 业务动作完成后调用, 通知失败只记录不阻断主流程。作者: XiKeOx */

export async function safeNotifyEvent(
  eventKey: EventKey,
  payload: Omit<NotificationPayload, "eventKey" | "category">,
  context: NotifyContext,
): Promise<void> {
  try {
    await notifyEvent(eventKey, payload, context);
  } catch (error) {
    console.error("[notify] 事件通知失败 " + eventKey, error);
  }
}

export async function safeNotifyUsers(recipientIds: readonly (string | null | undefined)[], payload: NotificationPayload): Promise<void> {
  const ids = recipientIds.filter((id): id is string => typeof id === "string" && id.length > 0);
  if (!ids.length) return;
  try {
    await notifyUsers(ids, payload);
  } catch (error) {
    console.error("[notify] 定向通知失败 " + payload.eventKey, error);
  }
}
