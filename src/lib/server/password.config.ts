/* 口令摘要配置: 系统固定盐只在代码中维护, 不通过环境变量注入。
   修改该盐会导致所有 s2 口令无法验证, 只能在明确迁移时变更。作者: XiKeOx */

export const PASSWORD_SYSTEM_SALT = "8c32a2ff727a5343c08e0d0d6568951fd23b644a180ed492db435362e35102b2";
