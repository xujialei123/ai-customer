/**
 * 边端平台注册表。
 * 只有 capability=active 的平台会打开标签、读列表、入库和发送。
 * fingerprint_only 仅出现在 detected_platforms，绝不能自学 DOM 后自动收发。
 */
import type { ActivePlatformCode, KnownPlatformCode, PageTarget } from "@aic/contracts";
import {
  listDetectedPlatforms,
  listUnknownTabHosts,
  matchKnownFingerprint,
} from "@aic/contracts";
import {
  DOUYIN_HOME_URL,
  isDouyinEntryUrl,
  isMeituanEntryUrl,
  MEITUAN_WORKBENCH_URL,
  readDouyinWorkbenchUrl,
} from "./browser/launch-chrome";

export type PlatformCapability = "active" | "fingerprint_only";

export interface PlatformDefinition {
  code: KnownPlatformCode;
  name: string;
  capability: PlatformCapability;
  /** 该平台入口/工作台 URL，用于去重关标签。 */
  isEntryUrl: (url: string) => boolean;
  /** 仅 active：缺标签时打开的默认地址。 */
  resolveOpenUrl?: (profileDir: string) => string;
}

const MEITUAN: PlatformDefinition = {
  code: "meituan",
  name: "美团经营宝",
  capability: "active",
  isEntryUrl: isMeituanEntryUrl,
  resolveOpenUrl: () => MEITUAN_WORKBENCH_URL,
};

const DOUYIN: PlatformDefinition = {
  code: "douyin",
  name: "抖音来客",
  capability: "active",
  isEntryUrl: isDouyinEntryUrl,
  resolveOpenUrl: (profileDir) => readDouyinWorkbenchUrl(profileDir) ?? DOUYIN_HOME_URL,
};

/** 指纹占位。真实收发要等 adapters/kuaishou 与夹具验收后再改为 active。 */
const KUAISHOU: PlatformDefinition = {
  code: "kuaishou",
  name: "快手（占位）",
  capability: "fingerprint_only",
  isEntryUrl: (url) => matchKnownFingerprint({ url, title: "" }) === "kuaishou",
};

/** 登记顺序即巡检与心跳展示顺序。新平台只往这里加定义，不要散落硬编码。 */
export const PLATFORM_REGISTRY: readonly PlatformDefinition[] = [MEITUAN, DOUYIN, KUAISHOU];

export function platformDefinition(code: string): PlatformDefinition | undefined {
  return PLATFORM_REGISTRY.find((item) => item.code === code);
}

export function activePlatforms(): PlatformDefinition[] {
  return PLATFORM_REGISTRY.filter((item) => item.capability === "active");
}

export function isActivePlatformCode(code: string): code is ActivePlatformCode {
  return activePlatforms().some((item) => item.code === code);
}

export function detectFromTargets(targets: PageTarget[]): {
  detected_platforms: KnownPlatformCode[];
  unknown_tab_hosts: string[];
} {
  return {
    detected_platforms: listDetectedPlatforms(targets),
    unknown_tab_hosts: listUnknownTabHosts(targets),
  };
}
