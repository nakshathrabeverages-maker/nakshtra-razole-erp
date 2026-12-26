import assert from "node:assert/strict";
import test from "node:test";
import {
  buildRegisterSummary,
  registerRowsToCsv,
} from "../src/register-summary.js";

test("summarizes sales cases without 20 L cans and retains all sale amounts", () => {
  const summary = buildRegisterSummary("sales", ["Product", "Quantity", "Total"], [
    { cells: ["LAVIN 500ML", "4", "400"] },
    { cells: ["LAVIN 20 LT CAN", "2", "1000"] },
  ]);

  assert.deepEqual(summary.map(({ label, value }) => ({ label, value })), [
    { label: "Cases sold", value: 4 },
    { label: "Sale amount", value: 1400 },
  ]);
});

test("summarizes expenses and classifies ROX YELLOW as 500 ml production", () => {
  assert.equal(
    buildRegisterSummary("expenses", ["Amount"], [{ cells: ["1,250.50"] }])[0].value,
    1250.5,
  );

  const production = buildRegisterSummary("production", ["Product Name", "Quantity"], [
    { cells: ["ROX YELLOW", "10"] },
    { cells: ["BOTTLE 1000ML", "3"] },
    { cells: ["Unclassified item", "7"] },
  ]);
  assert.deepEqual(production.map(({ label, value }) => [label, value]), [
    ["250 ml produced", 0],
    ["500 ml produced", 10],
    ["1000 ml produced", 3],
    ["Total cases produced", 20],
  ]);
});

test("summarizes material quantities by category and unit, skipping blank units", () => {
  const stockHeaders = ["Material", "Category", "Unit"];
  const stockRows = [
    { cells: ["Preform 12.5 gm", "Preforms", "kg"] },
    { cells: ["Shrink roll 1", "Shrink Rolls", "kg"] },
    { cells: ["Calcium", "Minerals", "kg"] },
  ];
  const summary = buildRegisterSummary(
    "material_usage",
    ["Material", "Category", "Quantity", "Unit"],
    [
      { cells: ["Preform 12.5 gm", "Preforms", "10", "kg"] },
      { cells: ["Preform 12.5 gm", "Preforms", "50", ""] },
      { cells: ["Shrink roll 1", "Shrink Rolls", "7", "kg"] },
      { cells: ["Calcium", "Minerals", "1500", "grams"] },
      { cells: ["Magnesium", "Minerals", "100", ""] },
      { cells: ["Sticker 500ml", "Stickers", "20", "numbers"] },
      { cells: ["Sticker 1000ml", "Stickers", "3", "kg"] },
    ],
    stockHeaders,
    stockRows,
  );

  assert.deepEqual(summary.map(({ value }) => value), [10, 0, 0, 0, 7, 0, 20, 3, 1.5]);

  const purchases = buildRegisterSummary(
    "material_purchase",
    ["Material", "Category", "Quantity"],
    [{ cells: ["Preform 12.5 gm", "Preforms", "25"] }],
    stockHeaders,
    stockRows,
  );
  assert.equal(purchases[0].value, 25);
});

test("escapes CSV cells and neutralizes spreadsheet formulas", () => {
  const csv = registerRowsToCsv(
    ["Name", "Note", "Formula", "Negative"],
    [{ cells: ["Raza, Ltd", 'said "yes"', "=1+1", "-125.50"] }],
  );

  assert.equal(
    csv,
    '\uFEFF"Name","Note","Formula","Negative"\r\n"Raza, Ltd","said ""yes""","\'=1+1","-125.50"',
  );
});
