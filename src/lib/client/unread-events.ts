/* 未读计数变更广播: 通知/会话已读后, 让所有导航红点立即重新取数。作者: XiKeOx */

export const UNREAD_CHANGED_EVENT = "xikeox:unread-changed";

export function announceUnreadChange(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(UNREAD_CHANGED_EVENT));
}
