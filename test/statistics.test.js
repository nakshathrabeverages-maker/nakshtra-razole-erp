import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDailyStatistics,
  buildDailyStatisticsTotal,
  DAILY_STATISTICS_HEADERS,
} from "../src/statistics.js";

const source = {
  productionHeaders: ["Production Date", "Product Name", "Quantity"],
  productionRows: [
    { cells: ["2025-01-10", "500 ml", "2"] },
    { cells: ["2025-01-10", "20 L Tin", "1"] },
  ],
  salesHeaders: ["Sale Date", "Product", "Quantity", "Total"],
  salesRows: [
    { cells: ["2025-01-10", "500 ml", "1", "90"] },
    { cells: ["2025-01-10", "20 L Tin", "1", "200"] },
    { cells: ["2025-01-11", "500 ml", "2", "100"] },
  ],
  usageHeaders: ["Usage Date", "Material", "Category", "Quantity", "Unit"],
  usageRows: [
    { cells: ["2025-01-10", "Resin", "Bottle", "2", "kg"] },
    { cells: ["2025-01-10", "Caps", "500 ml", "5", "pcs"] },
    { cells: ["2025-01-11", "Resin", "Bottle", "0.5", ""] },
  ],
  stockHeaders: ["Material", "Category", "Unit", "Price per Unit"],
  stockRows: [
    { cells: ["Resin", "Bottle", "kg", "5"] },
    { cells: ["Caps", "500 ml", "piece", "0.2"] },
  ],
  productHeaders: ["Name", "Price per case"],
  productRows: [
    { cells: ["500 ml", "100"] },
    { cells: ["20 L Tin", "200"] },
  ],
  transportHeaders: ["Sale Date", "Transport Amount", "Loading Charge"],
  transportRows: [
    { cells: ["2025-01-10", "10", "5"] },
  ],
};

test("aggregates daily production, usage, sales, transport, and revenue values", () => {
  const rows = buildDailyStatistics(source);
  assert.deepEqual(DAILY_STATISTICS_HEADERS, [
    "Date",
    "Cases Produced",
    "Production Value",
    "Raw Material Value",
    "Production Revenue",
    "Cases Sold",
    "Sale Value",
    "Production Value of Cases Sold",
    "Transport Charge",
    "Projected Loading Charge",
    "Loading Charge",
    "Sales Revenue Generated",
    "Valuation Issues",
  ]);
  assert.deepEqual(rows.map((row) => row.cells), [
    ["2025-01-11", 0, 0, 2.5, -2.5, 2, 100, 200, 0, 3, 0, -100, ""],
    ["2025-01-10", 3, 400, 11, 389, 1, 290, 300, 10, 1.5, 5, -25, ""],
  ]);
});

test("totals the selected daily statistics and flags totals affected by missing values", () => {
  const rows = buildDailyStatistics(source);
  const total = buildDailyStatisticsTotal(DAILY_STATISTICS_HEADERS, rows);
  assert.deepEqual(total.cells, [
    "Total",
    3,
    400,
    13.5,
    386.5,
    3,
    390,
    500,
    10,
    4.5,
    5,
    -125,
    "",
  ]);

  const incompleteRows = buildDailyStatistics({
    ...source,
    stockRows: source.stockRows.slice(1),
  });
  const incompleteTotal = buildDailyStatisticsTotal(DAILY_STATISTICS_HEADERS, incompleteRows);
  assert.equal(incompleteTotal.cells[3], "Incomplete");
  assert.equal(incompleteTotal.cells[4], "Incomplete");
  assert.equal(incompleteTotal.cells[12], "Review daily issues");
});

test("shows incomplete raw material valuation and its reason without hiding other daily totals", () => {
  const [row] = buildDailyStatistics({
    ...source,
    stockRows: source.stockRows.slice(1),
  }).filter((item) => item.cells[0] === "2025-01-10");
  assert.equal(row.cells[2], 400);
  assert.equal(row.cells[3], "");
  assert.equal(row.cells[4], "");
  assert.match(row.cells[12], /Raw Material Stock price missing for Resin \(Bottle\)/);
});

test("uses the Raw Material Stock unit without requiring a Material Usage unit column", () => {
  const row = buildDailyStatistics({
    ...source,
    usageHeaders: ["Usage Date", "Material", "Category", "Quantity"],
    usageRows: [{ cells: ["2025-01-10", "Resin", "Bottle", "2"] }],
  }).find((item) => item.cells[0] === "2025-01-10");
  assert.equal(row.cells[3], 10);
  assert.equal(row.cells[12], "");
});

test("surfaces rows with activity but invalid dates", () => {
  assert.throws(
    () => buildDailyStatistics({
      ...source,
      productionRows: [{ cells: ["not a date", "500 ml", "1"] }],
    }),
    /Production row 1 has activity but no valid date/,
  );
});
