import { buildCreditsSummary } from "./credits.js";
import { calculateRawMaterialClosingStocks, rawMaterialStockColumnIndices } from "./inventory.js";
import { saleDateInputValue } from "./sales.js";

function normalizedHeader(value) {
  return String(value ?? "").toLowerCase().replace(/[*_]/g, " ").replace(/\s+/g, " ").trim();
}

function normalizedName(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

function findHeader(headers, candidates) {
  for (const candidate of candidates) {
    const index = headers.findIndex((header) => normalizedHeader(header) === candidate);
    if (index >= 0) return index;
  }
  return -1;
}

function requiredHeader(headers, candidates, label) {
  const index = findHeader(headers, candidates);
  if (index < 0) throw new Error(`${label} is missing its ${candidates[0]} column.`);
  return index;
}

function numericValue(value, label) {
  const text = String(value ?? "").replace(/[,\s₹]/g, "").trim();
  if (!text) return 0;
  const number = Number(text);
  if (!Number.isFinite(number)) throw new Error(`${label} must be a valid number.`);
  return number;
}

function round(value) {
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export const LIQUIDITY_BASELINE = 659513;
export const LIQUIDITY_BASELINE_DATE = "2026-11-30";

function localDateString(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function previousDateString(date = new Date()) {
  return localDateString(new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1));
}

function transactionQuantitiesAfterDate(rows, headers, dateCandidates, nameCandidates, quantityCandidates, asOfDate, sheetName) {
  const indexes = {
    date: requiredHeader(headers, dateCandidates, sheetName),
    name: requiredHeader(headers, nameCandidates, sheetName),
    quantity: requiredHeader(headers, quantityCandidates, sheetName),
  };
  const totals = new Map();
  rows.forEach((row, rowIndex) => {
    const cells = row.cells ?? [];
    const name = String(cells[indexes.name] ?? "").trim();
    const quantity = numericValue(cells[indexes.quantity], `${sheetName} row ${rowIndex + 1} Quantity`);
    const date = saleDateInputValue(cells[indexes.date]);
    if (!date && (name || quantity !== 0)) {
      throw new Error(`${sheetName} row ${rowIndex + 1} has activity but no valid date.`);
    }
    if (date > asOfDate && name) {
      const key = normalizedName(name);
      totals.set(key, (totals.get(key) ?? 0) + quantity);
    }
  });
  return totals;
}

function transactionsThroughDate(rows, headers, dateCandidates, nameCandidates, quantityCandidates, asOfDate, sheetName) {
  if (!rows.length) return [];
  const indexes = {
    date: requiredHeader(headers, dateCandidates, sheetName),
    name: requiredHeader(headers, nameCandidates, sheetName),
    quantity: requiredHeader(headers, quantityCandidates, sheetName),
  };
  return rows.flatMap((row, rowIndex) => {
    const cells = row.cells ?? [];
    const name = String(cells[indexes.name] ?? "").trim();
    const quantity = numericValue(cells[indexes.quantity], `${sheetName} row ${rowIndex + 1} Quantity`);
    const date = saleDateInputValue(cells[indexes.date]);
    if (!date && (name || quantity !== 0)) {
      throw new Error(`${sheetName} row ${rowIndex + 1} has activity but no valid date.`);
    }
    return date && date <= asOfDate ? [cells] : [];
  });
}

function productStocksAsOf({
  asOfDate,
  productHeaders,
  productRows,
  salesHeaders,
  salesRows,
  productionHeaders,
  productionRows,
  pinnedProductRowId,
}) {
  const productName = requiredHeader(productHeaders, ["name", "product", "product name"], "Product Master");
  const closingStock = requiredHeader(productHeaders, ["closing stock", "present stock", "current stock"], "Product Master");
  const unit = findHeader(productHeaders, ["unit", "units", "stock unit"]);
  const salesAfterDate = transactionQuantitiesAfterDate(
    salesRows,
    salesHeaders,
    ["sale date", "date"],
    ["product", "product name"],
    ["quantity", "cases"],
    asOfDate,
    "Sales",
  );
  const productionAfterDate = transactionQuantitiesAfterDate(
    productionRows,
    productionHeaders,
    ["production date", "date"],
    ["product name", "product"],
    ["quantity", "cases"],
    asOfDate,
    "Production",
  );

  return productRows.flatMap((row, rowIndex) => {
    const cells = row.cells ?? [];
    const name = String(cells[productName] ?? "").trim();
    if (!name || row.id === pinnedProductRowId || normalizedName(name) === "total finished goods") return [];
    const stockText = String(cells[closingStock] ?? "").trim();
    const currentStock = stockText
      ? numericValue(stockText, `Product Master row ${rowIndex + 1} Closing Stock`)
      : null;
    const key = normalizedName(name);
    return [{
      name,
      stock: currentStock === null
        ? null
        : round(currentStock + (salesAfterDate.get(key) ?? 0) - (productionAfterDate.get(key) ?? 0)),
      unit: unit >= 0 ? String(cells[unit] ?? "").trim() || "cases" : "cases",
    }];
  });
}

function rawMaterialsAsOf({
  asOfDate,
  stockHeaders,
  stockRows,
  purchaseHeaders,
  purchaseRows,
  usageHeaders,
  usageRows,
}) {
  const indexes = rawMaterialStockColumnIndices(stockHeaders);
  if ([indexes.material, indexes.category, indexes.primaryOpeningStock, indexes.primaryClosingStock]
    .some((index) => index < 0)) {
    throw new Error("Raw Material Stock must contain Material, Category, Opening Stock, and Closing Stock columns.");
  }
  const unit = findHeader(stockHeaders, ["unit"]);
  const stockCells = stockRows.map((row) => row.cells ?? []);
  const deliveredPurchases = transactionsThroughDate(
    purchaseRows,
    purchaseHeaders,
    ["date", "purchase date"],
    ["material"],
    ["quantity", "material purchased", "material purchased quantity"],
    asOfDate,
    "Material Purchase",
  );
  const usageThroughDate = transactionsThroughDate(
    usageRows,
    usageHeaders,
    ["usage date", "date"],
    ["material"],
    ["quantity", "qty", "material used", "material usage"],
    asOfDate,
    "Material Usage",
  );
  const closingStocks = calculateRawMaterialClosingStocks({
    stockHeaders,
    stockRows: stockCells,
    purchaseHeaders,
    purchaseRows: deliveredPurchases,
    usageHeaders,
    usageRows: usageThroughDate,
  });
  return stockCells.flatMap((cells, rowIndex) => {
    const material = String(cells[indexes.material] ?? "").trim();
    if (!material) return [];
    return [{
      material,
      category: String(cells[indexes.category] ?? "").trim(),
      stock: closingStocks[rowIndex],
      unit: unit >= 0 ? String(cells[unit] ?? "").trim() : "",
    }];
  });
}

function currentCredits({
  customerHeaders,
  customerRows,
  salesHeaders,
  salesRows,
  oldCreditHeaders,
  oldCreditRows,
}) {
  const summaryRows = buildCreditsSummary({
    customerHeaders,
    customerRows,
    salesHeaders,
    salesRows,
    oldCreditHeaders,
    oldCreditRows,
  });
  const credits = summaryRows
    .map((row) => ({
      customer: row.cells[0],
      oldCredit: round(Number(row.cells[1]) || 0),
      salesCredit: round(Number(row.cells[2]) || 0),
      totalCredit: round(Number(row.cells[3]) || 0),
    }))
    .filter((row) => row.totalCredit !== 0)
    .sort((left, right) => right.totalCredit - left.totalCredit || left.customer.localeCompare(right.customer));
  return {
    credits,
    total: round(summaryRows.reduce((sum, row) => sum + (Number(row.cells[3]) || 0), 0)),
  };
}

function sumAvailableAmounts(rows, headers, amountCandidates, sheetName) {
  const amountIndex = requiredHeader(headers, amountCandidates, sheetName);
  return round(rows.reduce((total, row, rowIndex) =>
    total + numericValue(row.cells?.[amountIndex], `${sheetName} row ${rowIndex + 1} ${amountCandidates[0]}`), 0,
  ));
}

export function calculateDailyLiquidity({
  oldCreditHeaders,
  oldCreditRows,
  salesHeaders,
  salesRows,
  expenseHeaders,
  expenseRows,
}) {
  const receivedIndex = requiredHeader(oldCreditHeaders, ["received amount"], "Old Credits");
  const oldCreditReceived = round(oldCreditRows.reduce((total, row, rowIndex) =>
    total + numericValue(row.cells?.[receivedIndex], `Old Credits row ${rowIndex + 1} Received Amount`), 0,
  ));
  const salesPaid = sumAvailableAmounts(
    salesRows,
    salesHeaders,
    ["paid amount"],
    "Sales",
  );
  const expenses = sumAvailableAmounts(
    expenseRows,
    expenseHeaders,
    ["amount"],
    "Expenses",
  );
  return round(LIQUIDITY_BASELINE + oldCreditReceived + salesPaid - expenses);
}

export function buildDailyStatusReport({
  asOfDate,
  productHeaders,
  productRows,
  salesHeaders,
  salesRows,
  productionHeaders,
  productionRows,
  stockHeaders,
  stockRows,
  purchaseHeaders,
  purchaseRows,
  usageHeaders,
  usageRows,
  customerHeaders,
  customerRows,
  oldCreditHeaders,
  oldCreditRows,
  expenseHeaders,
  expenseRows,
  pinnedProductRowId = "",
}) {
  if (!saleDateInputValue(asOfDate) || saleDateInputValue(asOfDate) !== asOfDate) {
    throw new Error("Daily Status requires a valid report date.");
  }
  const products = productStocksAsOf({
    asOfDate,
    productHeaders,
    productRows,
    salesHeaders,
    salesRows,
    productionHeaders,
    productionRows,
    pinnedProductRowId,
  });
  const rawMaterials = rawMaterialsAsOf({
    asOfDate,
    stockHeaders,
    stockRows,
    purchaseHeaders,
    purchaseRows,
    usageHeaders,
    usageRows,
  });
  const creditSummary = currentCredits({
    customerHeaders,
    customerRows,
    salesHeaders,
    salesRows,
    oldCreditHeaders,
    oldCreditRows,
  });
  const liquidity = calculateDailyLiquidity({
    oldCreditHeaders,
    oldCreditRows,
    salesHeaders,
    salesRows,
    expenseHeaders,
    expenseRows,
  });
  return {
    asOfDate,
    products,
    rawMaterials,
    credits: creditSummary.credits,
    totalCredits: creditSummary.total,
    liquidity,
  };
}
