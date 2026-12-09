/**
 * 自动回复范围。
 * 白名单是试运行开关：只让点名的昵称进入 AI。全部客户才不看名单。
 * 拉黑和不透明附件（无字且无可用图片 URL）仍然不进 AI。
 */

export type AiReplyAudience = "all" | "whitelist";

export function normalizeReplyName(value: string): string {
  return value.normalize("NFKC").replace(/\s+/g, " ").trim();
}

/** 全等优先。短于 2 个字的片段不做包含，避免单个数字命中一串昵称。 */
export function replyNameListed(names: string[], nickname: string | null | undefined): boolean {
  const candidate = normalizeReplyName(nickname ?? "");
  if (!candidate) return false;
  return names.some((raw) => {
    const listed = normalizeReplyName(raw);
    if (!listed) return false;
    if (listed === candidate) return true;
    if (listed.length < 2 || candidate.length < 2) return false;
    if (candidate.includes(listed)) return true;
    if (listed.length >= 4 && candidate.length >= 4 && listed.includes(candidate)) return true;
    return false;
  });
}

export function aiAutoReplyEligible(input: {
  audience: AiReplyAudience;
  names: string[];
  nickname: string | null | undefined;
  customerStatus: string;
  opaque: boolean;
}): boolean {
  if (input.customerStatus === "blocked" || input.opaque) return false;
  if (input.audience === "all") return true;
  return replyNameListed(input.names, input.nickname);
}
