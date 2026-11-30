-- 002 任务默认状态切换为待审核
-- 新枚举值需在前一迁移提交后才能使用, 单独成篇保证事务安全
-- 作者: XiKeOx

ALTER TABLE tasks ALTER COLUMN status SET DEFAULT '待审核';
