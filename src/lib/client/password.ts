/* 前端随机口令: 与后端临时口令使用同一字符集, 只用于自动填入输入框。作者: XiKeOx */

const PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
const PASSWORD_LENGTH = 12;

export function generatePassword(): string {
  const bytes = new Uint8Array(PASSWORD_LENGTH);
  globalThis.crypto.getRandomValues(bytes);
  let password = "";
  for (const byte of bytes) password += PASSWORD_ALPHABET[byte % PASSWORD_ALPHABET.length];
  return password;
}
