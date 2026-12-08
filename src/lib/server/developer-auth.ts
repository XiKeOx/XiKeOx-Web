import { createHash, timingSafeEqual } from "node:crypto";
import { DEVELOPER_ACCOUNT } from "./developer.config";

/* 开发者凭证校验: 只比对配置文件中的用户名与 SHA-512 密文, 不读取数据库口令。作者: XiKeOx */

export function isDeveloperUsername(value: string): boolean {
  return value === DEVELOPER_ACCOUNT.username;
}

export function verifyDeveloperPassword(password: string): boolean {
  const digest = createHash("sha512")
    .update(DEVELOPER_ACCOUNT.systemSalt + DEVELOPER_ACCOUNT.createdAt + password, "utf8")
    .digest("hex");
  const expected = Buffer.from(DEVELOPER_ACCOUNT.passwordHash, "hex");
  const actual = Buffer.from(digest, "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
