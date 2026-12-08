/* 开发者账号配置: 开发者凭证只来自本文件, 不写入数据库, 也不通过环境变量注入。
   用户名、专属盐、注册时间与口令密文在此维护; 修改口令请使用同目录 pwd.html 生成新密文。
   密文格式为 SHA-512(系统盐 + 注册时间 + 密码) 的小写十六进制。作者: XiKeOx */

export const DEVELOPER_ACCOUNT = {
  username: "dev",
  displayName: "开发者",
  createdAt: "2026-12-09T00:00:00Z",
  systemSalt: "0643fc043272cb8abf2b5dc7993d4599a87b69e240cc17ee33d722ae389cfc86",
  passwordHash: "88246396100a3e8ba9d1ea5d82b18c0f27a6219f2bb74b9f032d9540f0b1781223842d359e32a624ac1ede0d0039ced68dbad9b4a0fba9430da49e73a9171c78",
} as const;
