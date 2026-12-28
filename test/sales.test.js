import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateSaleAmounts,
  generateSaleId,
  previousSalesPrerequisiteDate,
  registerHasEntryForDate,
  saleGroupRequiresTransport,
  saleDateInputValue,
  saleStatusForRemainingAmount,
  saleTransportValue,
  salesDateGroupStarts,
  sortSalesByDate,
} from "../src/sales.js";

test("gets the previous calendar date for a sale date", () => {
  assert.equal(previousSalesPrerequisiteDate("2027-01-01"), "2026-12-31");
  assert.equal(previousSalesPrerequisiteDate("01/03/2027"), "2027-02-28");
  assert.equal(previousSalesPrerequisiteDate("invalid"), "");
});

test("checks prerequisite register entries by their date column", () => {
  const headers = ["Quantity", "Production Date *"];
  const rows = [
    { cells: [10, "2026-12-26"] },
    { cells: [0, "27/12/2026"] },
  ];

  assert.equal(registerHasEntryForDate(headers, rows, "2026-12-27", ["production date", "date"]), true);
  assert.equal(registerHasEntryForDate(headers, rows, "2026-12-28", ["production date", "date"]), false);
  assert.equal(registerHasEntryForDate(headers, rows, "2026-12-27", ["usage date", "date"]), false);
});

test("generates the same sale ID for the same date and customer", () => {
  const first = generateSaleId("2026-12-22", "Nakshatra Beverages");
  const second = generateSaleId("22/12/2026", " nakshatra   beverages ");

  assert.equal(first, second);
  assert.match(first, /^SALE-20261222-/);
});

test("generates different sale IDs when date or customer differs", () => {
  const base = generateSaleId("2026-12-22", "Customer A");

  assert.notEqual(base, generateSaleId("2026-12-23", "Customer A"));
  assert.notEqual(base, generateSaleId("2026-12-22", "Customer B"));
});

test("rejects incomplete or invalid sale dates", () => {
  assert.equal(saleDateInputValue("31/02/2026"), "");
  assert.equal(generateSaleId("2026-12-22", ""), "");
});

test("sorts sales newest-first, keeps same-date order, and places invalid dates last", () => {
  const sales = [
    { id: "later", cells: ["2026-12-23"] },
    { id: "first-same-day", cells: ["2026-12-22"] },
    { id: "second-same-day", cells: ["22/12/2026"] },
    { id: "no-date", cells: [""] },
  ];

  assert.deepEqual(
    sortSalesByDate(sales, 0).map((sale) => sale.id),
    ["later", "first-same-day", "second-same-day", "no-date"],
  );
});

test("adds a date divider only at the start of a different date group", () => {
  const sales = [
    { cells: ["2026-12-22"] },
    { cells: ["22/12/2026"] },
    { cells: ["2026-12-23"] },
    { cells: [""] },
  ];

  assert.deepEqual(salesDateGroupStarts(sales, 0), [2, 3]);
  assert.deepEqual(salesDateGroupStarts(sales, -1), []);
});

test("calculates total, paid amount, and remaining amount from sales inputs", () => {
  assert.deepEqual(calculateSaleAmounts("3", "125.50", "200", "50"), {
    total: 376.5,
    paidAmount: 250,
    remainingAmount: 126.5,
  });
  assert.deepEqual(calculateSaleAmounts("", "125", "invalid", "0"), {
    total: 0,
    paidAmount: 0,
    remainingAmount: 0,
  });
});

test("derives payment status from remaining amount", () => {
  assert.equal(saleStatusForRemainingAmount("125"), "Pending");
  assert.equal(saleStatusForRemainingAmount("0"), "Done");
  assert.equal(saleStatusForRemainingAmount("-10"), "Done");
});

test("normalizes the transport choice to Yes or No", () => {
  assert.equal(saleTransportValue("yes"), "Yes");
  assert.equal(saleTransportValue("No"), "No");
  assert.equal(saleTransportValue(""), "No");
});

test("keeps a shared transport while any same-ID sale is marked Yes", () => {
  const rows = [
    { cells: ["SALE-1", "No"] },
    { cells: ["SALE-1", "Yes"] },
    { cells: ["SALE-2", "No"] },
  ];

  assert.equal(saleGroupRequiresTransport(rows, 0, 1, "SALE-1"), true);
  assert.equal(saleGroupRequiresTransport(rows, 0, 1, "SALE-2"), false);
  assert.equal(saleGroupRequiresTransport(rows, 0, 1, "SALE-3"), false);
});
