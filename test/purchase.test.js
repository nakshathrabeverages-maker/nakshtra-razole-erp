import assert from "node:assert/strict";
import test from "node:test";
import {
  dateGroupAlternations,
  defaultRegisterDateRange,
  filterRowsByDateRange,
  generatePurchaseOrderNumber,
  PURCHASE_DELIVERY_STATUSES,
  purchaseColumnIndex,
  purchaseExpenseAmount,
  rawMaterialStockOptions,
  rawMaterialUnit,
  normalizeRawMaterialName,
  sortRowsByDateDescending,
} from "../src/purchase.js";

test("normalizes the legacy TATA COPPER name to Copper caps", () => {
  assert.equal(normalizeRawMaterialName("TATA COPPER"), "Copper caps");
  assert.equal(normalizeRawMaterialName("  Copper   caps "), "Copper caps");
  assert.equal(normalizeRawMaterialName("orange cap"), "orange cap");
});

test("builds material and matching category choices from current raw material stock rows", () => {
  const options = rawMaterialStockOptions(
    ["Material", "Category", "Unit", "Closing Stock"],
    [
      ["Resin", "Raw material", "kg", "10"],
      [" resin ", "Raw Material", "Kg", "5"],
      ["Blue Color", "Additive", "litre", "2"],
      ["", "Ignored", "unit", "1"],
    ],
  );

  assert.deepEqual(options.materials, ["Blue Color", "Resin"]);
  assert.deepEqual(options.categories, ["Additive", "Raw material"]);
  assert.deepEqual(options.categoriesByMaterial.get("resin"), ["Raw material"]);
  assert.equal(rawMaterialUnit(options, " RESIN ", "raw MATERIAL"), "kg");
  assert.equal(rawMaterialUnit(rawMaterialStockOptions(
    ["Material", "Category", "Unit"],
    [["Caps", "", "piece"]],
  ), "Caps", ""), "piece");

  const updatedOptions = rawMaterialStockOptions(
    ["Material", "Category", "Unit"],
    [["Resin", "Raw Material", "kg"], ["New Cap", "Packaging", "piece"]],
  );
  assert.deepEqual(updatedOptions.materials, ["New Cap", "Resin"]);
  assert.deepEqual(updatedOptions.categories, ["Packaging", "Raw Material"]);
  assert.equal(updatedOptions.categoriesByMaterial.has("blue color"), false);
  assert.equal(rawMaterialUnit(updatedOptions, "New Cap", "Packaging"), "piece");
});

test("generates unique PO numbers from purchase details and date", () => {
  const input = {
    supplier: "Acme Traders",
    material: "Blue Color",
    category: "Additive",
    date: "2026-12-23",
  };

  assert.equal(
    generatePurchaseOrderNumber({ ...input, usedIds: new Set() }),
    "PO_Acm_Blue Color_Additive_23122026",
  );
  assert.equal(
    generatePurchaseOrderNumber({
      ...input,
      usedIds: new Set(["PO_Acm_Blue Color_Additive_23122026"]),
    }),
    "PO_Acm_Blue Color_Additive_23122026-2",
  );
  assert.equal(generatePurchaseOrderNumber({ ...input, date: "", usedIds: new Set() }), "");
});

test("matches purchase and expense columns with underscore-style headers", () => {
  const purchaseHeaders = [
    "Date ↓", "Material", "Category", "Quantity", "Supplier",
    "PO_VALUE", "PAID_AMOUNT", "Delivery Status", "PO_NUMBER",
  ];
  assert.equal(purchaseColumnIndex(purchaseHeaders, ["date"]), 0);
  assert.equal(purchaseColumnIndex(purchaseHeaders, ["po_value", "purchase value"]), 5);
  assert.equal(purchaseColumnIndex(purchaseHeaders, ["paid_amount", "paid amount"]), 6);
  assert.equal(purchaseColumnIndex(purchaseHeaders, ["po_number", "purchase order"]), 8);
  assert.equal(purchaseColumnIndex(["Update_date"], ["update_date", "update date"]), 0);
});

test("keeps a zero-valued expense until a positive purchase payment is entered", () => {
  assert.equal(purchaseExpenseAmount(""), 0);
  assert.equal(purchaseExpenseAmount("0"), 0);
  assert.equal(purchaseExpenseAmount("1,250.50"), 1250.5);
  assert.equal(purchaseExpenseAmount("-5"), 0);
});

test("offers the supported purchase delivery statuses", () => {
  assert.deepEqual(PURCHASE_DELIVERY_STATUSES, ["Ordered", "Delivered", "Closed"]);
});

test("sorts purchase and usage rows newest-first with undated rows last", () => {
  const rows = [
    { id: "older", cells: ["2026-01-05"] },
    { id: "newest", cells: ["23/12/2026"] },
    { id: "same-day", cells: ["2026-12-23"] },
    { id: "undated", cells: [""] },
  ];

  assert.deepEqual(
    sortRowsByDateDescending(rows, 0).map((row) => row.id),
    ["newest", "same-day", "older", "undated"],
  );
  assert.equal(sortRowsByDateDescending(rows, -1), rows);
});

test("defaults register date filters to the first of this month through today", () => {
  assert.deepEqual(defaultRegisterDateRange(new Date(2026, 11, 25, 12)), {
    from: "2026-12-01",
    to: "2026-12-25",
  });
});

test("filters dates inclusively and excludes unparseable dates when a range is active", () => {
  const rows = [
    { id: "before", cells: ["2026-11-30"] },
    { id: "from", cells: ["2026-12-01"] },
    { id: "inside", cells: ["12/12/2026"] },
    { id: "to", cells: ["2026-12-25"] },
    { id: "after", cells: ["2026-12-26"] },
    { id: "undated", cells: [""] },
  ];
  assert.deepEqual(
    filterRowsByDateRange(rows, 0, "2026-12-01", "2026-12-25").map((row) => row.id),
    ["from", "inside", "to"],
  );
  assert.deepEqual(filterRowsByDateRange(rows, -1, "2026-12-01", "2026-12-25"), rows);
  assert.deepEqual(filterRowsByDateRange(rows, 0, "2026-12-26", "2026-12-01"), []);
});

test("alternates row colors only when the date group changes", () => {
  const rows = [
    { cells: ["2026-12-25"] },
    { cells: ["25/12/2026"] },
    { cells: ["2026-12-24"] },
    { cells: ["2026-12-23"] },
    { cells: [""] },
    { cells: ["invalid"] },
  ];
  assert.deepEqual(dateGroupAlternations(rows, 0), [0, 0, 1, 0, 1, 1]);
  assert.deepEqual(dateGroupAlternations(rows, -1), [0, 1, 0, 1, 0, 1]);
});
