-- 西科牛平台数据库结构定义
-- 目标环境: MySQL 8.x,字符集 utf8mb4,监听 127.0.0.1:25010
-- 连接参数一律由应用侧环境变量提供,本文件不含任何口令
-- 应用侧与数据库统一按 UTC 存取时间,读取时由服务层转换为 ISO 字符串
-- 作者: XiKeOx

CREATE DATABASE IF NOT EXISTS xikeox_web
  DEFAULT CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE xikeox_web;

CREATE TABLE IF NOT EXISTS users (
  user_id       VARCHAR(32)  NOT NULL COMMENT '学号,登录账号',
  display_name  VARCHAR(40)  NOT NULL COMMENT '展示昵称',
  password_hash VARCHAR(255) NOT NULL COMMENT '口令摘要,格式 s1$盐hex$摘要hex,scrypt 派生',
  role          ENUM('publisher', 'runner') NOT NULL DEFAULT 'publisher' COMMENT '业务身份: 发布者或跑腿员',
  verified      TINYINT(1)   NOT NULL DEFAULT 1 COMMENT '是否已认证,未认证用户不能发起任何操作',
  is_admin      TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '系统角色: 管理员,供管理端校验使用',
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '注册时间,UTC',
  PRIMARY KEY (user_id)
) ENGINE = InnoDB COMMENT = '平台用户表';

CREATE TABLE IF NOT EXISTS sessions (
  token      CHAR(64)    NOT NULL COMMENT '会话令牌,64 位十六进制随机数',
  user_id    VARCHAR(32) NOT NULL COMMENT '所属用户',
  created_at DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间,UTC',
  expires_at DATETIME    NOT NULL COMMENT '过期时间,UTC,过期即失效,不保留宽限期',
  PRIMARY KEY (token),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE
) ENGINE = InnoDB COMMENT = '登录会话表';

CREATE TABLE IF NOT EXISTS tasks (
  order_id          VARCHAR(64)   NOT NULL COMMENT '任务编号,服务层生成',
  title             VARCHAR(40)   NOT NULL COMMENT '任务标题,1到40字',
  order_type        ENUM('代取', '代送', '代买') NOT NULL COMMENT '任务类型',
  publisher_id      VARCHAR(32)   NOT NULL COMMENT '发布者',
  taker_id          VARCHAR(32)   NULL COMMENT '接单者,接单前为空',
  pickup_location   VARCHAR(60)   NOT NULL COMMENT '取件地点,校内白名单地点',
  delivery_location VARCHAR(60)   NOT NULL COMMENT '送达地点,校内白名单地点',
  expect_time       DATETIME      NOT NULL COMMENT '期望送达时间,UTC,必须晚于发布时刻',
  fee               DECIMAL(10,2) NOT NULL COMMENT '跑腿费,单位元,最多两位小数',
  item_note         VARCHAR(200)  NULL COMMENT '物品说明,仅任务参与者可见',
  status            ENUM('待接单', '已接单', '进行中', '待确认', '已完成', '已取消') NOT NULL DEFAULT '待接单' COMMENT '任务状态',
  proof_url         MEDIUMTEXT    NULL COMMENT '送达凭证图片 data URL,仅任务参与者可见',
  cancel_reason     VARCHAR(200)  NULL COMMENT '取消原因,仅任务参与者可见',
  cancel_by         VARCHAR(32)   NULL COMMENT '取消发起人,仅任务参与者可见',
  created_at        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '发布时间,UTC',
  updated_at        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '最近变更时间,UTC',
  PRIMARY KEY (order_id),
  KEY idx_tasks_market (status, created_at),
  KEY idx_tasks_publisher (publisher_id, updated_at),
  KEY idx_tasks_taker (taker_id, updated_at),
  CONSTRAINT fk_tasks_publisher FOREIGN KEY (publisher_id) REFERENCES users (user_id),
  CONSTRAINT fk_tasks_taker FOREIGN KEY (taker_id) REFERENCES users (user_id)
) ENGINE = InnoDB COMMENT = '跑腿任务表';
