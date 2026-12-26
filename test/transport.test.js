import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateTransportStatus,
  sequentialTransportSerials,
  transportExpenseAmount,
  transportIsLinkedToSale,
  transportLoadingExpenseAmount,
} from "../src/transport.js";

test("marks transport pending until the paid amount covers the transport amount", () => {
  assert.equal(calculateTransportStatus("1,250", "1,249"), "Pending");
  assert.equal(calculateTransportStatus("1,250", "1,250"), "Done");
  assert.equal(calculateTransportStatus("1,250", "1,300"), "Done");
});

test("keeps an empty transport amount pending", () => {
  assert.equal(calculateTransportStatus("", ""), "Pending");
});

test("records positive partial and full transport payments as expense amounts", () => {
  assert.equal(transportExpenseAmount("1,000"), 1000);
  assert.equal(transportExpenseAmount("2,000"), 2000);
  assert.equal(transportExpenseAmount("0"), 0);
});

test("creates loading expenses only when Loading Charge is positive and uses the paid amount", () => {
  assert.equal(transportLoadingExpenseAmount("5,000", "2,500"), 2500);
  assert.equal(transportLoadingExpenseAmount("5,000", ""), 0);
  assert.equal(transportLoadingExpenseAmount("0", "2,500"), null);
});

test("matches only transport rows linked to a sale", () => {
  assert.equal(transportIsLinkedToSale("SALE-1", "", "SALE-1"), true);
  assert.equal(transportIsLinkedToSale("", " SALE-1 ", "SALE-1"), true);
  assert.equal(transportIsLinkedToSale("", "", "SALE-1"), false);
  assert.equal(transportIsLinkedToSale("", "SALE-2", "SALE-1"), false);
});

test("assigns integer transport serials in row order", () => {
  assert.deepEqual(
    sequentialTransportSerials([
      { id: "third", order: 30 },
      { id: "first", order: 10 },
      { id: "second", order: 20 },
    ]),
    [
      { id: "first", serial: 1 },
      { id: "second", serial: 2 },
      { id: "third", serial: 3 },
    ],
  );
});
