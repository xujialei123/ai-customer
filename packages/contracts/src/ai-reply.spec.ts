import assert from "node:assert/strict";
import test from "node:test";
import { aiAutoReplyEligible, replyNameListed } from "./ai-reply";

test("白名单全等或足够长才算命中，全部客户不看名单", () => {
  assert.equal(replyNameListed(["试点"], "试点客户"), true);
  assert.equal(replyNameListed(["1"], "AXw710416874"), false);
  assert.equal(replyNameListed(["试点客户"], "路人"), false);
  assert.equal(aiAutoReplyEligible({
    audience: "all",
    names: [],
    nickname: "路人",
    customerStatus: "active",
    opaque: false,
  }), true);
  assert.equal(aiAutoReplyEligible({
    audience: "whitelist",
    names: ["试点客户"],
    nickname: "路人",
    customerStatus: "active",
    opaque: false,
  }), false);
  assert.equal(aiAutoReplyEligible({
    audience: "all",
    names: [],
    nickname: "试点客户",
    customerStatus: "blocked",
    opaque: false,
  }), false);
});
