import assert from "node:assert/strict";
import test from "node:test";
import { buildDashboardSummary, defaultDashboardConfig } from "../src/dashboard.js";

const source = {
  config: {
    capitalEntries: [{ date: "2025-01-01", type: "Investment", subtype: "Equipment", amount: 10 }],
    manualValues: {
      companyMoneyWithVikas: { value: 120, adjustment: 3 },
      purchaseAdvanceAdjustment: 5,
      bhagvanSirPayment: { value: -2000, adjustment: 0 },
      purchaseCreditAdjustment: -5,
      rent: { monthlyBudget: 31000, adjustment: 500 },
      salaries: { monthlyBudget: 62000, adjustment: 0 },
      power: { monthlyBudget: 31000, adjustment: -1000 },
      investmentBase: 600000,
    },
  },
  salesHeaders: ["Paid Amount", "Remaining Amount"],
  salesRows: [
    { id: "sale-1", cells: ["50", "20"] },
    { id: "sale-2", cells: ["30", "20"] },
  ],
  expenseHeaders: ["Amount"],
  expenseRows: [{ id: "expense-1", cells: ["20"] }],
  productHeaders: ["Name", "Value"],
  productRows: [
    { id: "product-1", cells: ["500 ml", "100"] },
    { id: "product-total", cells: ["Total Finished Goods", "105"] },
  ],
  pinnedProductRowId: "product-total",
  stockHeaders: ["Material", "Value"],
  stockRows: [{ id: "stock-1", cells: ["Resin", "250"] }],
  purchaseHeaders: ["Delivery Status", "Paid Amount", "PO Value"],
  purchaseRows: [
    { id: "ordered", cells: ["Ordered", "10", "40"] },
    { id: "delivered", cells: ["Delivered", "70", "100"] },
  ],
  oldCreditHeaders: ["Received Amount", "Remaining Credit"],
  oldCreditRows: [{ id: "credit-1", cells: ["30", "45"] }],
  now: new Date(2025, 0, 10, 12),
};

test("builds the live dashboard totals from registers and keeps workbook adjustments", () => {
  const summary = buildDashboardSummary(source);

  assert.equal(summary.capitalInvestment, 10);
  assert.equal(summary.rows.find((row) => row.key === "finishedGoods").value, 100);
  assert.equal(summary.rows.find((row) => row.key === "rawMaterial").value, 250);
  assert.equal(summary.rows.find((row) => row.key === "liquidity").value, 659603);
  assert.equal(summary.rows.find((row) => row.key === "credits").value, 85);
  assert.deepEqual(
    summary.rows.find((row) => row.key === "purchaseAdvance"),
    {
      key: "purchaseAdvance",
      label: "Purchase Advance",
      value: 10,
      adjustment: 5,
      actual: 15,
      formula: "Paid Amount for purchases with Ordered status.",
    },
  );
  assert.equal(summary.grandTotal, 617651);
  assert.equal(summary.pnl, 17651);
});

test("carries over the workbook's editable capital entries and investment base", () => {
  const config = defaultDashboardConfig();
  assert.equal(config.capitalEntries.reduce((total, entry) => total + entry.amount, 0), 3973700);
  assert.equal(config.manualValues.investmentBase, 6320000);
});

test("uses Raw Material Stock Value and excludes the pinned finished-goods total row", () => {
  const summary = buildDashboardSummary({
    ...source,
    productRows: [{ id: "product-total", cells: ["Total Finished Goods", "500"] }],
    stockRows: [{ id: "stock-1", cells: ["Resin", "850"] }],
  });
  assert.equal(summary.rows.find((row) => row.key === "finishedGoods").value, 0);
  assert.equal(summary.rows.find((row) => row.key === "rawMaterial").value, 850);
});
