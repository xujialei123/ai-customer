/** 展示用脱敏。完整号码只在持有 reveal 权限的接口里短暂出现。 */
export function maskPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length >= 11) {
    return `${digits.slice(0, 3)}****${digits.slice(-4)}`;
  }
  if (digits.length >= 7) {
    return `${digits.slice(0, 2)}****${digits.slice(-2)}`;
  }
  return "****";
}

/** 只留数字，用来比对手机号。展示仍然走 maskPhone，不把完整号码送出接口。 */
export function digitsOnly(raw: string): string {
  return raw.replace(/\D/g, "");
}
