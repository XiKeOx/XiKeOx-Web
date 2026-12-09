-- 007 口令摘要时间精度
-- 新口令摘要使用注册时间的秒级 ISO 字符串, 统一用户表创建时间精度
-- 作者: XiKeOx

ALTER TABLE users ALTER COLUMN created_at TYPE TIMESTAMPTZ(0);
