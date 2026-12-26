import assert from "node:assert/strict";
import test from "node:test";
import {
  buildRawMaterialPriceMap,
  calculateRawMaterialClosingStocks,
  calculateProductClosingStock,
  calculateProductValue,
  calculateRawMaterialValue,
  normalizeRawMaterialStockRow,
  renameProductPresentStockHeader,
  rawMaterialStockColumnIndices,
  calculateSecondaryRawMaterialClosingStock,
  sumProductColumn,
} from "../src/inventory.js";

test("keeps the existing Closing Stock and snapshots existing transactions", () => {
  const stock = calculateProductClosingStock({
    productKey: "mh 500 ml",
    currentStock: 28,
    currentSales: 12,
    currentProduction: 5,
    existingClosingStock: 19,
  });

  assert.equal(stock.closingStock, 19);
  assert.equal(stock.currentStock, 19);
  assert.equal(stock.stockFormulaVersion, 2);
  assert.equal(stock.stockSalesBaseline, 12);
  assert.equal(stock.stockProductionBaseline, 5);
});

test("applies only sales and production changes after the saved baseline", () => {
  const stock = calculateProductClosingStock({
    productKey: "mh 500 ml",
    baselineProductKey: "mh 500 ml",
    stockFormulaVersion: 2,
    currentStock: 28,
    currentSales: 15,
    currentProduction: 7,
    stockSalesBaseline: 12,
    stockProductionBaseline: 5,
  });

  assert.equal(stock.closingStock, 27);
  assert.equal(stock.currentStock, 28);
  assert.equal(stock.hasBaseline, true);
});

test("starts a product without Closing Stock at current stock, ignoring earlier transactions", () => {
  const stock = calculateProductClosingStock({
    productKey: "new product",
    currentStock: 40,
    currentSales: 8,
    currentProduction: 3,
    existingClosingStock: null,
  });

  assert.equal(stock.closingStock, 40);
  assert.equal(stock.currentStock, 40);
  assert.equal(stock.stockSalesBaseline, 8);
  assert.equal(stock.stockProductionBaseline, 3);
});

test("renames Product Master Present Stock in place and preserves headers without it", () => {
  const originalHeaders = ["Product Name", "Current Stock", "Present Stock", "Value"];
  const migration = renameProductPresentStockHeader(originalHeaders);

  assert.deepEqual(migration, {
    headers: ["Product Name", "Current Stock", "Closing Stock", "Value"],
    changed: true,
  });
  assert.deepEqual(originalHeaders, ["Product Name", "Current Stock", "Present Stock", "Value"]);
  assert.deepEqual(renameProductPresentStockHeader(migration.headers), {
    headers: migration.headers,
    changed: false,
  });
  assert.throws(
    () => renameProductPresentStockHeader(["Present Stock", "Closing Stock"]),
    /both Present Stock and Closing Stock/,
  );
});

test("calculates Product Master value from Closing Stock and Price per case", () => {
  assert.equal(calculateProductValue("100", "3259"), 325900);
  assert.equal(calculateProductValue("34", "939"), 31926);
  assert.equal(calculateProductValue("0", "251"), 0);
  assert.equal(calculateProductValue("", "251"), "");
});

test("sums product columns without counting the fixed summary row", () => {
  const rows = [
    { id: "product-1", cells: ["Water", 21, "₹1,200"] },
    { id: "product-2", cells: ["Juice", "6", "800"] },
    { id: "summary", cells: ["Total Finished Goods", 2629, 900000] },
    { id: "blank", cells: ["", 500, 300000] },
  ];

  assert.equal(sumProductColumn(rows, 0, 1, "summary"), 27);
  assert.equal(sumProductColumn(rows, 0, 2, "summary"), 2000);
});

test("removes Status and calculates raw material value from the first Closing Stock", () => {
  const { headers, cells } = normalizeRawMaterialStockRow(
    ["Material", "Closing Stock", "Status", "Unit", "Closing Stock"],
    ["Resin", "12", "Available", "Box", "3"],
  );
  const indexes = rawMaterialStockColumnIndices(headers);

  assert.equal(headers.includes("Status"), false);
  assert.equal(cells[indexes.primaryClosingStock], "12");
  assert.equal(cells[indexes.pricePerUnit], "");
  assert.equal(cells[indexes.value], "");
});

test("places Price per Unit and Value after Minimum Stock Level without losing their values", () => {
  const { headers, cells } = normalizeRawMaterialStockRow(
    [
      "Material",
      "Category",
      "Unit",
      "Opening Stock",
      "Closing Stock",
      "Minimum Stock Level",
      "Unit",
      "Opening Stock",
      "Closing Stock",
      "Price per Unit",
      "Value",
    ],
    ["Resin", "Raw", "kg", "20", "12", "5", "Box", "4", "2", "3.5", "0"],
  );
  const indexes = rawMaterialStockColumnIndices(headers);

  assert.deepEqual(headers.slice(5, 8), ["Minimum Stock Level", "Price per Unit", "Value"]);
  assert.equal(cells[indexes.pricePerUnit], "3.5");
  assert.equal(cells[indexes.value], 42);
  assert.equal(cells[indexes.primaryClosingStock], "12");
});

test("calculates Raw Material Stock value from its directly maintained unit price", () => {
  const { headers, cells } = normalizeRawMaterialStockRow(
    ["Material", "Category", "Unit", "Opening Stock", "Closing Stock", "Price per Unit"],
    ["TAARA 500ML", "Stickers", "numbers", "380391", "340323", "0.24"],
  );
  const indexes = rawMaterialStockColumnIndices(headers);

  assert.equal(cells[indexes.pricePerUnit], "0.24");
  assert.equal(cells[indexes.value], 81677.52);
});

test("builds a case-insensitive material price map and rejects conflicting duplicates", () => {
  const prices = buildRawMaterialPriceMap(
    ["Material", "Category", "Price per unit"],
    [["  Resin  ", "Raw", "12.5"], ["Color   Powder", "Raw", "0"]],
  );

  assert.equal(prices.get("resin"), "12.5");
  assert.equal(prices.get("color powder"), "0");
  assert.throws(
    () => buildRawMaterialPriceMap(
      ["Material", "Price per unit"],
      [["Resin", "12"], [" resin ", "13"]],
    ),
    /conflicting prices/,
  );
});

test("converts primary closing stock into bags or boxes dynamically", () => {
  const bagHeaders = ["Material", "Category", "Unit", "Opening Stock", "Closing Stock", "Unit", "Opening Stock", "Closing Stock"];
  assert.equal(calculateSecondaryRawMaterialClosingStock(
    bagHeaders,
    ["preform 12.5 gm", "Preforms", "kg", "4630", "0", "bags", "154.3333333", "0"],
    1150,
  ), 38.333333);
  const boxHeaders = ["Material", "Category", "Unit", "Opening Stock", "Closing Stock", "Unit", "Opening Stock", "Closing Stock"];
  assert.equal(calculateSecondaryRawMaterialClosingStock(
    boxHeaders,
    ["orange cap", "Caps", "number", "512504", "0", "Box", "64.063", "0"],
    174850,
  ), 21.85625);
});

test("calculates raw material value while leaving unknown inputs blank", () => {
  assert.equal(calculateRawMaterialValue("12.5", "4"), 50);
  assert.equal(calculateRawMaterialValue("0", "4"), 0);
  assert.equal(calculateRawMaterialValue("", "4"), "");
  assert.equal(calculateRawMaterialValue("12.5", ""), "");
});

test("calculates primary closing stock from opening stock, delivered purchases, and matching usage", () => {
  const closingStocks = calculateRawMaterialClosingStocks({
    stockHeaders: ["Material", "Category", "Opening Stock", "Closing Stock"],
    stockRows: [
      ["Resin", "Raw", "20", "0"],
      ["Resin", "Packaging", "8", "0"],
    ],
    purchaseHeaders: ["Material", "Category", "Quantity", "Delivery Status"],
    purchaseRows: [
      ["resin", " raw ", "5", "Delivered"],
      ["Resin", "Raw", "3", "Closed"],
      ["Resin", "Raw", "100", "Ordered"],
      ["Resin", "Packaging", "4", "Delivered"],
    ],
    usageHeaders: ["Material", "Category", "Quantity"],
    usageRows: [
      ["RESIN", "Raw", "6"],
      ["Resin", "Packaging", "1"],
      ["Other", "Raw", "50"],
    ],
  });

  assert.deepEqual(closingStocks, [22, 11]);
});

test("rejects invalid quantities that would make inventory calculations unreliable", () => {
  assert.throws(
    () => calculateRawMaterialClosingStocks({
      stockHeaders: ["Material", "Category", "Opening Stock", "Closing Stock"],
      stockRows: [["Resin", "Raw", "20", "0"]],
      purchaseHeaders: ["Material", "Category", "Quantity", "Delivery Status"],
      purchaseRows: [["Resin", "Raw", "many", "Delivered"]],
      usageHeaders: ["Material", "Category", "Quantity"],
      usageRows: [],
    }),
    /invalid Quantity/,
  );
});
