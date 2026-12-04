import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { maskPhone } from "@aic/contracts";

export interface StoredPhone {
  cipher: string;
  hmac: string;
  mask: string;
}

/** 手机号只存密文、HMAC 和脱敏展示。明文不进数据库，也不进日志。 */
export function sealPhone(plain: string, masterKeyHex: string): StoredPhone {
  const key = decodeMasterKey(masterKeyHex);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const blob = Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64");
  return {
    cipher: `v1:${blob}`,
    hmac: createHmac("sha256", key).update(normalize(plain)).digest("hex"),
    mask: maskPhone(plain),
  };
}

export function openPhone(cipherText: string, masterKeyHex: string): string {
  const key = decodeMasterKey(masterKeyHex);
  if (!cipherText.startsWith("v1:")) throw new Error("无法识别的手机号密文");
  const raw = Buffer.from(cipherText.slice(3), "base64");
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const data = raw.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

function decodeMasterKey(masterKeyHex: string): Buffer {
  const key = Buffer.from(masterKeyHex, "hex");
  if (key.length !== 32) {
    throw new Error("APP_MASTER_KEY 必须是 64 位十六进制，对应 32 字节");
  }
  return key;
}

function normalize(plain: string): string {
  const digits = plain.replace(/\D/g, "");
  return digits.startsWith("86") && digits.length === 13 ? digits.slice(2) : digits;
}
