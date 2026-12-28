import assert from "node:assert/strict";
import test from "node:test";
import { buildCrossLinkedReport, sortReportRows } from "../src/reports.js";

test("sorts report rows by a selected text or numeric column without mutating the report", () => {
  const report = {
    headers: ["Customer", "Balance"],
    numericColumns: [1],
    rows: [["Customer 10", 50], ["Customer 2", 150], ["Customer 1", 50]],
  };

  assert.deepEqual(sortReportRows(report, 1, "desc"), [
    ["Customer 2", 150],
    ["Customer 10", 50],
    ["Customer 1", 50],
  ]);
  assert.deepEqual(sortReportRows(report, 0, "asc").map(([customer]) => customer), [
    "Customer 1",
    "Customer 2",
    "Customer 10",
  ]);
  assert.deepEqual(report.rows, [["Customer 10", 50], ["Customer 2", 150], ["Customer 1", 50]]);
});

test("reports monthly preform use, expected cases, production, efficiency, and wastage by selected dates", () => {
  const report = buildCrossLinkedReport({
    page: "material_usage",
    reportType: "Preform efficiency by month",
    dateFrom: "2026-12-01",
    dateTo: "2026-12-31",
    usageHeaders: ["Usage Date", "Material", "Category", "Quantity", "Unit"],
    usageRows: [
      { cells: ["2026-12-01", "Preform 13.5 g", "Preform", 13.5, "kg"] },
      { cells: ["2026-12-02", "Preform 9.5 g", "Preform", 6650, "grams"] },
      { cells: ["2026-12-03", "Preform 12.5 g", "Preform", 6, "kg"] },
      { cells: ["2026-12-04", "Preform 21.5 g", "Preform", 24, "pieces"] },
      { cells: ["2026-12-05", "Preform 19.5 g", "Preform", 19.5, "kg"] },
      { cells: ["2026-11-30", "Preform 13.5 g", "Preform", 100, "kg"] },
    ],
    productionHeaders: ["Production Date", "Product Name", "Quantity"],
    productionRows: [
      { cells: ["2026-12-01", "BERLIAN 500ml", 40] },
      { cells: ["2026-12-02", "Product 250 ML", 18] },
      { cells: ["2026-12-03", "Other 500ml", 21] },
      { cells: ["2026-12-04", "Golden Drop 1000ml", 2] },
      { cells: ["2026-12-05", "Other 1000 ml", 80] },
      { cells: ["2026-11-30", "BERLIAN 500ml", 100] },
    ],
  });

  assert.deepEqual(report.headers, [
    "Month",
    "Preform type",
    "Cases expected from usage",
    "Cases created from production",
    "Preform used (kg)",
    "Efficiency (%)",
    "Wastage (%)",
  ]);
  assert.deepEqual(report.rows, [
    ["2026-12", "Berlian 500 ml (13.5 g)", 41.667, 40, 13.5, 96, 4],
    ["2026-12", "All 250 ml (9.5 g)", 20, 18, 6.65, 90, 10],
    ["2026-12", "Other 500 ml (12.5 g)", 20, 21, 6, 105, -5],
    ["2026-12", "Golden Drop 1000 ml (21.5 g)", 2, 2, 0.516, 100, 0],
    ["2026-12", "Other 1000 ml (19.5 g)", 83.333, 80, 19.5, 96, 4],
  ]);
});

test("shows unmapped preform usage instead of silently assigning it to a product type", () => {
  const report = buildCrossLinkedReport({
    page: "material_usage",
    reportType: "Preform efficiency by month",
    dateFrom: "2026-12-01",
    dateTo: "2026-12-31",
    usageHeaders: ["Usage Date", "Material", "Category", "Quantity", "Unit"],
    usageRows: [
      { cells: ["2026-12-01", "Preform 18.5 g", "Preform", 18.5, "kg"] },
    ],
  });

  assert.deepEqual(report.rows, [
    ["2026-12", "Unmapped preform (18.5 g)", "N/A", "N/A", 18.5, "N/A", "N/A"],
  ]);
});

test("groups sales cases and value by date in chronological order", () => {
  const report = buildCrossLinkedReport({
    page: "sales",
    reportType: "Sales by date",
    dateFrom: "2026-12-01",
    dateTo: "2026-12-02",
    salesHeaders: ["Sale Date *", "Customer *", "Quantity *", "Total *"],
    salesRows: [
      { cells: ["2026-12-02", "A", 4, 800] },
      { cells: ["2026-12-01", "A", 3, 300] },
      { cells: ["1/12/2026", "B", 2, 250] },
      { cells: ["2026-12-03", "A", 10, 2000] },
    ],
  });
  assert.deepEqual(report.headers, ["Date", "Cases", "Sales value"]);
  assert.deepEqual(report.rows, [
    ["2026-12-01", 5, 550],
    ["2026-12-02", 4, 800],
  ]);
});

test("groups sales by product with quantity and value", () => {
  const report = buildCrossLinkedReport({
    page: "sales",
    reportType: "Sales by product",
    dateFrom: "2026-12-20",
    dateTo: "2026-12-20",
    salesHeaders: ["Sale Date *", "Product *", "Quantity *", "Total *"],
    salesRows: [
      { cells: ["2026-12-20", "LAVIN ORANGE 500 ML", 15, 1950] },
      { cells: ["2026-12-20", "LAVIN ORANGE 500 ML", 113, 13503.5] },
      { cells: ["2026-12-20", "GOLDEN DROP 1000 ML", 400, 13600] },
    ],
  });
  assert.deepEqual(report.headers, ["Product", "Cases", "Sales value"]);
  assert.equal(report.rows[0][0], "GOLDEN DROP 1000 ML");
  assert.equal(report.rows[0][1], 400);
  assert.equal(report.rows[0][2], 13600);
});

test("builds top 5 sales by customer value", () => {
  const report = buildCrossLinkedReport({
    page: "sales",
    reportType: "Top 5 sales",
    salesHeaders: ["Sale Date *", "Customer *", "Quantity *", "Total *"],
    salesRows: [
      { cells: ["2026-12-20", "A", 10, 1000] },
      { cells: ["2026-12-20", "B", 20, 3000] },
      { cells: ["2026-12-20", "C", 5, 500] },
    ],
  });
  assert.equal(report.rows[0][1], "B");
  assert.equal(report.rows[0][3], 3000);
});

test("ranks the top 5 credit customers by positive total balance", () => {
  const report = buildCrossLinkedReport({
    page: "credits",
    reportType: "Top 5 credits",
    creditHeaders: ["Customer", "Old Credit", "New Credit", "Total Credit", "Credit Status"],
    creditRows: [
      { cells: ["A", 800, 100, 900, "Active"] },
      { cells: ["B", 50, 800, 850, "Active"] },
      { cells: ["C", 700, 80, 780, "Active"] },
      { cells: ["D", 600, 100, 700, "Active"] },
      { cells: ["E", 500, 100, 600, "Active"] },
      { cells: ["F", 400, 100, 500, "Active"] },
      { cells: ["Inactive", 0, 0, 0, "Inactive"] },
    ],
  });
  assert.deepEqual(report.rows, [
    [1, "A", 900],
    [2, "B", 850],
    [3, "C", 780],
    [4, "D", 700],
    [5, "E", 600],
  ]);
});

test("lists positive-credit customers without a sale in the rolling 10-day window", () => {
  const report = buildCrossLinkedReport({
    page: "credits",
    reportType: "Credit, no sale in 10 days",
    asOfDate: "2026-12-28",
    creditHeaders: ["Customer", "Total Credit"],
    creditRows: [
      { cells: ["Never", 500] },
      { cells: ["Old", 800] },
      { cells: ["Cutoff", 700] },
      { cells: ["Recent", 1000] },
      { cells: ["Zero", 0] },
    ],
    salesHeaders: ["Customer", "Sale Date"],
    salesRows: [
      { cells: ["Old", "2026-12-18"] },
      { cells: ["Cutoff", "2026-12-19"] },
      { cells: ["Recent", "2026-12-20"] },
    ],
  });
  assert.deepEqual(report.rows, [
    ["Old", 800, "2026-12-18"],
    ["Never", 500, "No dated sale"],
  ]);
});

test("compares customer credit with their average all-time sale total grouped by Sale ID", () => {
  const report = buildCrossLinkedReport({
    page: "credits",
    reportType: "Credit above average sale value",
    creditHeaders: ["Customer", "Total Credit"],
    creditRows: [
      { cells: ["A", 700] },
      { cells: ["B", 1000] },
      { cells: ["No sales", 1000] },
    ],
    salesHeaders: ["Sale ID", "Customer", "Total"],
    salesRows: [
      { cells: ["A-1", "A", 200] },
      { cells: ["A-1", "A", 300] },
      { cells: ["A-2", "A", 500] },
      { cells: ["B-1", "B", 2000] },
    ],
  });
  assert.deepEqual(report.rows, [["A", 700, 500, 200]]);
});

test("red-flags positive credit with no sale in the rolling 30-day window", () => {
  const report = buildCrossLinkedReport({
    page: "credits",
    reportType: "Red-flagged: no sale in 30 days",
    asOfDate: "2026-12-28",
    creditHeaders: ["Customer", "Total Credit"],
    creditRows: [
      { cells: ["Old", 1000] },
      { cells: ["Boundary", 900] },
      { cells: ["Never", 800] },
      { cells: ["Recent", 700] },
      { cells: ["Zero", 0] },
    ],
    salesHeaders: ["Customer", "Sale Date"],
    salesRows: [
      { cells: ["Old", "2026-11-28"] },
      { cells: ["Boundary", "2026-11-29"] },
      { cells: ["Recent", "2026-11-30"] },
    ],
  });
  assert.deepEqual(report.rows, [
    ["Old", 1000, "2026-11-28", "RED FLAG"],
    ["Never", 800, "No dated sale", "RED FLAG"],
  ]);
});

test("groups production by product and filters date range", () => {
  const report = buildCrossLinkedReport({
    page: "production",
    reportType: "Production by product",
    dateFrom: "2026-12-24",
    dateTo: "2026-12-24",
    productionHeaders: ["Product Name *", "Quantity *", "Production Date *"],
    productionRows: [
      { cells: ["TAARA 500ml", 317, "2026-12-24"] },
      { cells: ["ICEBERG GREEN 500 ML", 400, "2026-12-24"] },
      { cells: ["Berlian 500ml", 200, "2026-12-25"] },
    ],
  });
  assert.equal(report.rows.length, 2);
  assert.equal(report.rows[0][1], 400);
});
