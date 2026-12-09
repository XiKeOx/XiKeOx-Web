-- 005 通知去重唯一索引
-- 先把历史上可能存在的重复通知收敛到最早一条, 再由唯一索引保证并发下也只保留一条
-- 作者: XiKeOx

DELETE FROM notifications a
USING notifications b
WHERE a.notification_id > b.notification_id
  AND a.recipient_id = b.recipient_id
  AND a.event_key = b.event_key
  AND a.ref_type IS NOT DISTINCT FROM b.ref_type
  AND a.ref_id IS NOT DISTINCT FROM b.ref_id;

CREATE UNIQUE INDEX IF NOT EXISTS ux_notifications_dedupe
  ON notifications (recipient_id, event_key, ref_type, ref_id) NULLS NOT DISTINCT;
