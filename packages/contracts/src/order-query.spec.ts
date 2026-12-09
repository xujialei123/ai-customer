import assert from "node:assert/strict";
import test from "node:test";
import {
  applyOrderDetail,
  extractOrderLookup,
  gradeLaundryOrders,
  guardOrderCustomerReply,
  orderFactsForModel,
  spokenOrderFallbackText,
  type YlLaundryOrderRow,
} from "./order-query";

const rows: YlLaundryOrderRow[] = [
  {
    id: "1",
    orderNo: "LY20260001",
    orderStatusName: "清洗中",
    payBalance: "88.00",
    orderBalance: "100.00",
    storeId: "s1",
    storeName: "南山店",
    clothingNum: 2,
    contactPhone: "13800001111",
  },
  {
    id: "2",
    orderNo: "LY20260002",
    orderStatusName: "待取衣",
    payBalance: "30.00",
    storeName: "福田店",
    contactPhone: "13800001111",
  },
  {
    id: "3",
    orderNo: "标题里碰巧有 LY20260001",
    orderStatusName: "待支付",
    contactPhone: "13900002222",
    orderBalance: "9.00",
  },
];

test("洗衣单号必须整段相同，标题里的相同文字不算", () => {
  const grade = gradeLaundryOrders(rows, { key: "laundry_order_no", orderNo: "LY20260001" });
  assert.equal(grade.outcome, "full");
  if (grade.outcome === "full") {
    assert.equal(grade.order.id, "1");
    assert.equal(grade.order.amount, "88.00");
    assert.equal(grade.order.amountKind, "paid");
  }
});

test("只给手机号且命中多条时，不返回任何订单", () => {
  const grade = gradeLaundryOrders(rows, { key: "phone", phone: "13800001111" });
  assert.equal(grade.outcome, "need_suffix");
  assert.equal("order" in grade, false);
});

test("手机号加后四位唯一命中才给完整字段", () => {
  const grade = gradeLaundryOrders(rows, {
    key: "phone_and_suffix",
    phone: "138-0000-1111",
    orderNoSuffix: "0001",
  });
  assert.equal(grade.outcome, "full");
  if (grade.outcome === "full") assert.equal(grade.order.orderNo, "LY20260001");
});

test("只有一条手机号命中时不说金额和完整单号", () => {
  const grade = gradeLaundryOrders(rows, { key: "phone", phone: "13900002222" });
  assert.equal(grade.outcome, "progress_only");
  if (grade.outcome === "progress_only") {
    assert.equal(grade.order.orderNo, null);
    assert.equal(grade.order.amount, null);
    assert.equal(grade.order.statusName, "待支付");
    assert.equal(grade.order.storeName, null);
  }
});

test("后四位对不上时不说明库里有没有订单", () => {
  const grade = gradeLaundryOrders(rows, {
    key: "phone_and_suffix",
    phone: "13800001111",
    orderNoSuffix: "9999",
  });
  assert.equal(grade.outcome, "no_match");
});

test("能从查单原文抽出 yl_ 洗衣单号", () => {
  const lookup = extractOrderLookup("查一下yl_20261118uFmK272这个订单");
  assert.deepEqual(lookup, { key: "laundry_order_no", orderNo: "yl_20261118uFmK272" });
});

test("详情只补下单时间，不改列表已定字段", () => {
  const grade = gradeLaundryOrders(rows, { key: "laundry_order_no", orderNo: "LY20260001" });
  assert.equal(grade.outcome, "full");
  if (grade.outcome !== "full") return;
  assert.equal(grade.order.orderedAt, null);
  const enriched = applyOrderDetail(grade.order, {
    id: "1",
    createTime: "2026-12-04 08:57:45",
    orderStatusName: "应被忽略的状态",
    payBalance: "1",
  });
  assert.equal(enriched.orderedAt, "2026-12-04 08:57:45");
  assert.equal(enriched.statusName, "清洗中");
  assert.equal(enriched.amount, "88.00");
});

test("查单对客回复须复述状态名，金额只能对上事实", () => {
  const grade = gradeLaundryOrders(rows, { key: "laundry_order_no", orderNo: "LY20260001" });
  assert.equal(grade.outcome, "full");
  if (grade.outcome !== "full") return;
  const ok = guardOrderCustomerReply(
    "您好，洗衣单 LY20260001 目前是清洗中，实付 88.00 元。",
    grade.order,
  );
  assert.equal(ok.ok, true);
  const badAmount = guardOrderCustomerReply("清洗中，一共 50 元。", grade.order);
  assert.equal(badAmount.ok, false);
  const badStatus = guardOrderCustomerReply("已经洗好了，可以取衣。", grade.order);
  assert.equal(badStatus.ok, false);
  assert.match(orderFactsForModel(grade), /状态名/);
  assert.match(spokenOrderFallbackText(grade), /清洗中/);
});
