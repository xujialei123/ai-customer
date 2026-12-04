import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/** 通用密钥密文。格式与手机号密封一致：v1:base64(iv|tag|ciphertext)。 */
export function sealSecret(plain: string, masterKeyHex: string): string {
  const key = decodeMasterKey(masterKeyHex);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const blob = Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64");
  return `v1:${blob}`;
}

export function openSecret(cipherText: string, masterKeyHex: string): string {
  const key = decodeMasterKey(masterKeyHex);
  if (!cipherText.startsWith("v1:")) throw new Error("无法识别的密钥密文");
  const raw = Buffer.from(cipherText.slice(3), "base64");
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const data = raw.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

export function maskSecret(value: string | undefined | null): string | null {
  if (!value) return null;
  if (value.length <= 8) return "****";
  return `${value.slice(0, 4)}…${value.slice(-4)}`;
}

function decodeMasterKey(masterKeyHex: string): Buffer {
  const key = Buffer.from(masterKeyHex, "hex");
  if (key.length !== 32) {
    throw new Error("APP_MASTER_KEY 必须是 64 位十六进制，对应 32 字节");
  }
  return key;
}
