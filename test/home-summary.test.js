import assert from "node:assert/strict";
import test from "node:test";
import {
  buildHomeSummary,
  buildLowStockSummary,
  homeInventoryPermissions,
  homeSummaryPermissions,
  localBusinessDate,
} from "../src/home-summary.js";

const inputs = {
  sales: {
    headers: ["Sale Date", "Product", "Quantity", "Remaining Amount"],
    rows: [
      { cells: ["2026-12-01", "500 ml", "12", "100"] },
      { cells: ["2026-12-25", "20 L Can", "4", "250"] },
      { cells: ["2026-11-30", "500 ml", "90", "50"] },
      { cells: ["2026-12-26", "500 ml", "30", "75"] },
    ],
  },
  production: {
    headers: ["Production Date", "Product Name", "Quantity"],
    rows: [
      { cells: ["2026-12-02", "500 ml", "20"] },
      { cells: ["25/12/2026", "20 L Can", "3"] },
      { cells: ["2026-11-30", "500 ml", "40"] },
    ],
  },
  oldCredits: {
    headers: ["Customer", "Remaining Credit"],
    rows: [
      { cells: ["Acme", "500"] },
      { cells: ["Northwind", "250"] },
    ],
  },
  currentDate: "2026-12-25",
};

test("summarizes current-month cases and all-time outstanding credits", () => {
  assert.deepEqual(buildHomeSummary(inputs), {
    currentDate: "2026-12-25",
    casesSold: 12,
    casesProduced: 23,
    outstandingCredits: 1225,
  });
});

test("returns zero case totals when a register has no rows yet", () => {
  const summary = buildHomeSummary({
    ...inputs,
    sales: { headers: [], rows: [] },
    production: { headers: [], rows: [] },
  });
  assert.equal(summary.casesSold, 0);
  assert.equal(summary.casesProduced, 0);
});

test("uses the Asia/Kolkata calendar date for the home summary", () => {
  assert.equal(localBusinessDate(new Date("2026-12-25T19:00:00.000Z")), "2026-12-26");
});

test("shows home metrics only when their source registers are readable", () => {
  assert.deepEqual(homeSummaryPermissions({
    isOwner: false,
    allowedPages: ["sales", "production"],
  }), {
    casesSold: true,
    casesProduced: true,
    outstandingCredits: false,
  });
  assert.deepEqual(homeSummaryPermissions({
    isOwner: false,
    allowedPages: ["credits"],
  }), {
    casesSold: true,
    casesProduced: false,
    outstandingCredits: true,
  });
  assert.deepEqual(homeSummaryPermissions({
    isOwner: false,
    allowedPages: ["business_dashboard"],
  }), {
    casesSold: true,
    casesProduced: false,
    outstandingCredits: true,
  });
  assert.deepEqual(homeSummaryPermissions({
    isOwner: false,
    allowedPages: ["dashboard"],
  }), {
    casesSold: false,
    casesProduced: false,
    outstandingCredits: false,
  });
});

test("gives the owner every home metric", () => {
  assert.deepEqual(homeSummaryPermissions({
    isOwner: true,
    allowedPages: [],
  }), {
    casesSold: true,
    casesProduced: true,
    outstandingCredits: true,
  });
});

test("shows inventory alerts only for registers the user can read", () => {
  assert.deepEqual(homeInventoryPermissions({
    isOwner: false,
    allowedPages: ["sales", "material_purchase"],
  }), {
    product: true,
    rawMaterial: true,
  });
  assert.deepEqual(homeInventoryPermissions({
    isOwner: false,
    allowedPages: [],
  }), {
    product: false,
    rawMaterial: false,
  });
  assert.deepEqual(homeInventoryPermissions({
    isOwner: false,
    allowedPages: ["business_dashboard"],
  }), {
    product: true,
    rawMaterial: true,
  });
  assert.deepEqual(homeInventoryPermissions({
    isOwner: false,
    allowedPages: ["dashboard"],
  }), {
    product: false,
    rawMaterial: false,
  });
});

test("flags stock at or below its configured minimum and ignores unconfigured or total rows", () => {
  const summary = buildLowStockSummary({
    product: {
      headers: ["Name", "Closing Stock", "Minimum Stock Level", "Unit"],
      rows: [
        { cells: ["At minimum", "10", "10", "cases"] },
        { cells: ["Below minimum", "2", "10", "cases"] },
        { cells: ["Above minimum", "11", "10", "cases"] },
        { cells: ["No minimum", "0", "", "cases"] },
        { cells: ["Zero minimum", "0", "0", "cases"] },
        { cells: ["Total Finished Goods", "12", "10", "cases"] },
      ],
    },
    rawMaterial: {
      headers: ["Material", "Closing Stock", "Minimum Stock Level", "Unit"],
      rows: [{ cells: ["Caps", "100", "200", "pieces"] }],
    },
  });
  assert.deepEqual(summary.products, [
    { name: "Below minimum", closing: 2, minimum: 10, unit: "cases" },
    { name: "At minimum", closing: 10, minimum: 10, unit: "cases" },
  ]);
  assert.deepEqual(summary.rawMaterials, [
    { name: "Caps", closing: 100, minimum: 200, unit: "pieces" },
  ]);
  assert.equal(summary.productsConfigured, true);
  assert.equal(summary.rawMaterialsConfigured, true);
});

test("reports when a stock register has no configured minimum column", () => {
  const summary = buildLowStockSummary({
    product: {
      headers: ["Name", "Current Stock"],
      rows: [{ cells: ["Water 500 ml", "20"] }],
    },
    rawMaterial: {
      headers: ["Material", "Closing Stock", "Minimum Stock Level"],
      rows: [{ cells: ["Caps", "0", "0"] }],
    },
  });
  assert.deepEqual(summary.products, []);
  assert.equal(summary.productsConfigured, false);
  assert.equal(summary.rawMaterialsConfigured, false);
});
