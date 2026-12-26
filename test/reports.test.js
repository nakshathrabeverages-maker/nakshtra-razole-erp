import assert from "node:assert/strict";
import test from "node:test";
import { buildCrossLinkedReport } from "../src/reports.js";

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
