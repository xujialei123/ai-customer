import assert from "node:assert/strict";
import test from "node:test";
import { nextRecordingSlot, requiredSlotsComplete } from "./platform-recording";

test("录制槽位按顺序推进，可选可跳过", () => {
  assert.equal(nextRecordingSlot({})?.key, "session_list");
  const afterList = nextRecordingSlot({
    session_list: { css: ".list", recorded_at: "t" },
  });
  assert.equal(afterList?.key, "session_item");
  const skipOpt = nextRecordingSlot(
    {
      session_list: { css: ".list", recorded_at: "t" },
      session_item: { css: ".item", recorded_at: "t" },
      message_list: { css: ".msgs", recorded_at: "t" },
      composer: { css: "textarea", recorded_at: "t" },
      send_button: { css: "button.send", recorded_at: "t" },
    },
    true,
  );
  assert.equal(skipOpt, null);
  assert.equal(
    requiredSlotsComplete({
      session_list: { css: ".list", recorded_at: "t" },
      session_item: { css: ".item", recorded_at: "t" },
      message_list: { css: ".msgs", recorded_at: "t" },
      composer: { css: "textarea", recorded_at: "t" },
      send_button: { css: "button.send", recorded_at: "t" },
    }),
    true,
  );
});
