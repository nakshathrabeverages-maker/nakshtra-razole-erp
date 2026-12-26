import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDailyStatusReport,
  calculateDailyLiquidity,
  LIQUIDITY_BASELINE,
  previousDateString,
} from "../src/daily-status.js";

const source = {
  asOfDate: "2025-01-10",
  productHeaders: ["Name", "Unit", "Current Stock", "Closing Stock"],
  productRows: [
    { id: "product-1", cells: ["500 ml", "cases", "10", "9"] },
    { id: "product-total", cells: ["Total Finished Goods", "", "", "9"] },
  ],
  salesHeaders: ["Sale Date", "Product", "Quantity", "Customer", "Remaining Amount", "Paid Amount"],
  salesRows: [
    { id: "sale-before", cells: ["2025-01-09", "500 ml", "1", "Acme", "75", "25"] },
    { id: "sale-after", cells: ["2025-01-11", "500 ml", "2", "Acme", "50", "10"] },
  ],
  productionHeaders: ["Production Date", "Product Name", "Quantity"],
  productionRows: [
    { id: "production-after", cells: ["2025-01-11", "500 ml", "1"] },
  ],
  stockHeaders: ["Material", "Category", "Unit", "Opening Stock", "Closing Stock"],
  stockRows: [
    { id: "material-1", cells: ["Resin", "Bottle", "kg", "100", "115"] },
  ],
  purchaseHeaders: ["Date", "Material", "Category", "Quantity", "Delivery Status"],
  purchaseRows: [
    { id: "purchase-before", cells: ["2025-01-09", "Resin", "Bottle", "10", "Delivered"] },
    { id: "purchase-after", cells: ["2025-01-11", "Resin", "Bottle", "20", "Delivered"] },
  ],
  usageHeaders: ["Usage Date", "Material", "Category", "Quantity"],
  usageRows: [
    { id: "usage-before", cells: ["2025-01-10", "Resin", "Bottle", "5"] },
    { id: "usage-after", cells: ["2025-01-11", "Resin", "Bottle", "5"] },
  ],
  customerHeaders: ["Name"],
  customerRows: [{ id: "customer-1", cells: ["Acme"] }],
  oldCreditHeaders: ["Customer", "Received Amount", "Remaining Credit"],
  oldCreditRows: [{ id: "old-credit-1", cells: ["Acme", "5", "20"] }],
  expenseHeaders: ["Expense Date", "Amount"],
  expenseRows: [],
  creditUpdates: [
    {
      id: "payment-after",
      action: "payment",
      createdAt: "2025-01-11T10:00:00",
      allocations: [{ sheetId: "sales", rowId: "sale-before", amount: 25 }],
    },
  ],
};

test("builds prior-day stocks and live credits from all current records", () => {
  const report = buildDailyStatusReport(source);
  assert.equal(report.asOfDate, "2025-01-10");
  assert.deepEqual(report.products, [{ name: "500 ml", stock: 10, unit: "cases" }]);
  assert.deepEqual(report.rawMaterials, [{
    material: "Resin",
    category: "Bottle",
    stock: 105,
    unit: "kg",
  }]);
  assert.deepEqual(report.credits, [{
    customer: "Acme",
    oldCredit: 20,
    salesCredit: 125,
    totalCredit: 145,
  }]);
  assert.equal(report.totalCredits, 145);
  assert.equal(report.liquidity, LIQUIDITY_BASELINE + 5 + 35);
});

test("returns the previous local calendar date across a month boundary", () => {
  assert.equal(previousDateString(new Date(2025, 0, 1, 12)), "2024-12-31");
});

test("calculates live liquidity from its November baseline and all available receipts, sales, and expenses", () => {
  const liquidity = calculateDailyLiquidity({
    oldCreditHeaders: ["Customer", "Received Amount"],
    oldCreditRows: [
      { cells: ["Acme", "30"] },
      { cells: ["Northwind", "20"] },
    ],
    salesHeaders: ["Sale Date", "Paid Amount"],
    salesRows: [
      { cells: ["2026-11-30", "500"] },
      { cells: ["2026-12-01", "100"] },
      { cells: ["2026-12-03", "40"] },
      { cells: ["2026-12-04", "200"] },
    ],
    expenseHeaders: ["Expense Date", "Amount"],
    expenseRows: [
      { cells: ["2026-11-30", "900"] },
      { cells: ["2026-12-01", "25"] },
      { cells: ["2026-12-03", "50"] },
      { cells: ["2026-12-04", "300"] },
    ],
  });
  assert.equal(liquidity, LIQUIDITY_BASELINE + 50 + 840 - 1275);
});
