import assert from "node:assert/strict";
import test from "node:test";
import { allocateOrderPayments, filterOrdersByDate, validateOrderLines } from "../src/orders.js";

test("validates product, quantity, and price independently for each order line", () => {
  assert.deepEqual(validateOrderLines([
    { product: "Product A", quantity: "2", pricePerCase: "125.50" },
    { product: "Product B", quantity: "3", pricePerCase: "80" },
  ]), [
    { product: "Product A", quantity: 2, pricePerCase: 125.5 },
    { product: "Product B", quantity: 3, pricePerCase: 80 },
  ]);
  assert.throws(() => validateOrderLines([{ product: "", quantity: 1, pricePerCase: 10 }]), /Choose a product/);
  assert.throws(() => validateOrderLines([{ product: "Product A", quantity: 0, pricePerCase: 10 }]), /greater than zero/);
});

test("filters orders inclusively by selected order or delivery date", () => {
  const orders = [
    { id: "before", deliveryDate: "2026-12-27", orderDate: "2026-12-20" },
    { id: "start", deliveryDate: "2026-12-28", orderDate: "2026-12-21" },
    { id: "end", deliveryDate: "2026-12-29", orderDate: "2026-12-22" },
    { id: "no-date", orderDate: "2026-12-23" },
  ];

  assert.deepEqual(
    filterOrdersByDate(orders, "deliveryDate", "2026-12-28", "2026-12-29").map((order) => order.id),
    ["start", "end"],
  );
  assert.deepEqual(
    filterOrdersByDate(orders, "orderDate", "", "2026-12-21").map((order) => order.id),
    ["before", "start"],
  );
  assert.throws(() => filterOrdersByDate(orders, "deliveryDate", "2026-12-30", "2026-12-28"), /From date must/);
});

test("allocates order-level Cash and Online totals to each Sales product line without losing cents", () => {
  const allocations = allocateOrderPayments([
    { product: "Product A", quantity: 2, pricePerCase: 100 },
    { product: "Product B", quantity: 1, pricePerCase: 200 },
  ], "100", "50");

  assert.deepEqual(allocations, [
    { product: "Product A", quantity: 2, pricePerCase: 100, cash: 50, online: 25 },
    { product: "Product B", quantity: 1, pricePerCase: 200, cash: 50, online: 25 },
  ]);
  assert.equal(allocations.reduce((sum, line) => sum + line.cash, 0), 100);
  assert.equal(allocations.reduce((sum, line) => sum + line.online, 0), 50);
});
