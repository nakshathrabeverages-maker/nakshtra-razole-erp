import { calculateDailyLiquidity } from "./daily-status.js";

export function defaultDashboardConfig() {
  return {
    capitalEntries: [
      { date: "2026-05-01", type: "capital expenditure", subtype: "Lease advance", amount: 2400000 },
      { date: "2026-05-15", type: "capital expenditure", subtype: "Furniture", amount: 60000 },
      { date: "2026-05-30", type: "capital expenditure", subtype: "Cooler", amount: 8500 },
      { date: "2026-06-23", type: "Investment", subtype: "ICE BERG STICKER PLATES", amount: 12000 },
      { date: "2026-06-30", type: "investment", subtype: "Vehicle purchase", amount: 900000 },
      { date: "2026-06-30", type: "investment", subtype: "mould", amount: 78000 },
      { date: "2026-08-31", type: "investment", subtype: "new mobile", amount: 17000 },
      { date: "2026-08-31", type: "capital expenditure", subtype: "dinin table +racks", amount: 6600 },
      { date: "2026-09-21", type: "investment", subtype: "laptop", amount: 20500 },
      { date: "2026-12-08", type: "Electrical Department", subtype: "Deposit", amount: 471100 },
    ],
    manualValues: {
      companyMoneyWithVikas: { value: 40000, adjustment: 0 },
      purchaseAdvanceAdjustment: 415000,
      bhagvanSirPayment: { value: -2000000, adjustment: 0 },
      purchaseCreditAdjustment: -105000,
      rent: { monthlyBudget: 300000, adjustment: 0 },
      salaries: { monthlyBudget: 400000, adjustment: 0 },
      power: { monthlyBudget: 450000, adjustment: -400000 },
      investmentBase: 6320000,
    },
  };
}

function normalizedHeader(value) {
  return String(value ?? "").toLowerCase().replace(/[*_]/g, " ").replace(/\s+/g, " ").trim();
}

function columnIndex(headers, candidates) {
  return headers.findIndex((header) => candidates.includes(normalizedHeader(header)));
}

function requiredColumn(headers, candidates, label) {
  const index = columnIndex(headers, candidates);
  if (index < 0) throw new Error(`${label} is missing its ${candidates[0]} column.`);
  return index;
}

function numberValue(value, label) {
  const text = String(value ?? "").replace(/[,\s₹]/g, "").trim();
  if (!text) return 0;
  const number = Number(text);
  if (!Number.isFinite(number)) throw new Error(`${label} must be a valid number.`);
  return number;
}

function columnSum(rows, headers, candidates, label, excludedIds = new Set()) {
  const index = requiredColumn(headers, candidates, label);
  return rows.reduce((sum, row, rowIndex) => {
    if (excludedIds.has(row.id)) return sum;
    return sum + numberValue(row.cells?.[index], `${label} row ${rowIndex + 1}`);
  }, 0);
}

function actualRow(key, label, value, adjustment = 0, formula = "") {
  return { key, label, value, adjustment, actual: value + adjustment, formula };
}

function monthlyEstimate(monthlyBudget, date) {
  const daysInMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  return Math.round(-monthlyBudget / daysInMonth * date.getDate());
}

export function buildDashboardSummary({
  config,
  salesHeaders,
  salesRows,
  expenseHeaders,
  expenseRows,
  productHeaders,
  productRows,
  pinnedProductRowId = "",
  stockHeaders,
  stockRows,
  purchaseHeaders,
  purchaseRows,
  oldCreditHeaders,
  oldCreditRows,
  now = new Date(),
}) {
  const excludedProductIds = new Set([pinnedProductRowId].filter(Boolean));
  const productNameIndex = columnIndex(productHeaders, ["name", "product", "product name"]);
  if (productNameIndex >= 0) {
    productRows.forEach((row) => {
      if (String(row.cells?.[productNameIndex] ?? "").trim().toLowerCase() === "total finished goods") {
        excludedProductIds.add(row.id);
      }
    });
  }
  let finishedGoods;
  const productValueIndex = columnIndex(productHeaders, ["value"]);
  if (productValueIndex >= 0) {
    finishedGoods = columnSum(productRows, productHeaders, ["value"], "Product Master", excludedProductIds);
  } else {
    const stockIndex = requiredColumn(productHeaders, ["closing stock", "present stock", "current stock"], "Product Master");
    const priceIndex = requiredColumn(productHeaders, ["price per case"], "Product Master");
    finishedGoods = productRows.reduce((sum, row, rowIndex) => {
      if (excludedProductIds.has(row.id)) return sum;
      return sum + numberValue(row.cells?.[stockIndex], `Product Master row ${rowIndex + 1} Closing Stock`)
        * numberValue(row.cells?.[priceIndex], `Product Master row ${rowIndex + 1} Price per case`);
    }, 0);
  }
  const rawMaterialValue = columnSum(stockRows, stockHeaders, ["value"], "Raw Material Stock");
  const oldCreditReceivedIndex = requiredColumn(oldCreditHeaders, ["received amount"], "Old Credits");
  const oldCreditRemainingIndex = requiredColumn(oldCreditHeaders, ["remaining credit"], "Old Credits");
  const oldCreditReceived = oldCreditRows.reduce((sum, row, index) =>
    sum + numberValue(row.cells?.[oldCreditReceivedIndex], `Old Credits row ${index + 1} Received Amount`), 0,
  );
  const oldCreditBalance = oldCreditRows.reduce((sum, row, index) =>
    sum + numberValue(row.cells?.[oldCreditRemainingIndex], `Old Credits row ${index + 1} Remaining Credit`), 0,
  );
  const salesPaid = columnSum(salesRows, salesHeaders, ["paid amount"], "Sales");
  const salesCredit = columnSum(salesRows, salesHeaders, ["remaining amount"], "Sales");
  const expenses = columnSum(expenseRows, expenseHeaders, ["amount"], "Expenses");
  const liquidity = calculateDailyLiquidity({
    oldCreditHeaders,
    oldCreditRows,
    salesHeaders,
    salesRows,
    expenseHeaders,
    expenseRows,
  });

  const purchaseStatusIndex = requiredColumn(purchaseHeaders, ["delivery status"], "Material Purchase");
  const purchasePaidIndex = requiredColumn(purchaseHeaders, ["paid amount"], "Material Purchase");
  const purchaseValueIndex = requiredColumn(purchaseHeaders, ["po value", "purchase value"], "Material Purchase");
  let purchaseAdvance = 0;
  let purchaseCredit = 0;
  purchaseRows.forEach((row, index) => {
    const status = normalizedHeader(row.cells?.[purchaseStatusIndex]);
    const paid = numberValue(row.cells?.[purchasePaidIndex], `Material Purchase row ${index + 1} Paid Amount`);
    if (status === "ordered") purchaseAdvance += paid;
    if (status === "delivered") {
      purchaseCredit -= numberValue(row.cells?.[purchaseValueIndex], `Material Purchase row ${index + 1} PO Value`) - paid;
    }
  });

  const capitalInvestment = config.capitalEntries.reduce((sum, entry, index) =>
    sum + numberValue(entry.amount, `Capital entry ${index + 1} Amount`), 0,
  );
  const manual = config.manualValues;
  const rows = [
    actualRow("capitalInvestment", "Capital and investment", capitalInvestment, 0, "Sum of Amount in the capital/investment entries."),
    actualRow("finishedGoods", "FG", finishedGoods, 0, "Sum of Product Master Value, excluding the fixed total row."),
    actualRow("rawMaterial", "Raw material", rawMaterialValue, 0, "Sum of Raw Material Stock Value."),
    actualRow("liquidity", "Liquidity", liquidity, 0, "₹659,513 + Old Credits Received Amount + all Sales Paid Amount − all Expenses."),
    actualRow("credits", "Credits", oldCreditBalance + salesCredit, 0, "All current Old Credits and Sales Remaining Credit."),
    actualRow("companyMoneyWithVikas", "Company money with Vikas", manual.companyMoneyWithVikas.value, manual.companyMoneyWithVikas.adjustment),
    actualRow("purchaseAdvance", "Purchase Advance", purchaseAdvance, manual.purchaseAdvanceAdjustment, "Paid Amount for purchases with Ordered status."),
    actualRow("bhagvanSirPayment", "Bhagvan sir Payment", manual.bhagvanSirPayment.value, manual.bhagvanSirPayment.adjustment),
    actualRow("purchaseCredit", "Purchase credit", purchaseCredit, manual.purchaseCreditAdjustment, "Negative delivered PO Value less delivered Paid Amount."),
    actualRow("rent", "Rent", monthlyEstimate(manual.rent.monthlyBudget, now), manual.rent.adjustment, "Monthly budget prorated through today."),
    actualRow("salaries", "Salaries", monthlyEstimate(manual.salaries.monthlyBudget, now), manual.salaries.adjustment, "Monthly budget prorated through today."),
    actualRow("power", "Power", monthlyEstimate(manual.power.monthlyBudget, now), manual.power.adjustment, "Monthly budget prorated through today."),
  ];
  const grandTotal = rows.reduce((sum, row) => sum + row.actual, 0);
  const investmentBase = numberValue(manual.investmentBase, "Investment Base");
  return {
    capitalEntries: config.capitalEntries,
    capitalInvestment,
    rows,
    investmentBase,
    grandTotal,
    pnl: grandTotal - investmentBase,
    salesPaid,
    expenses,
    oldCreditReceived,
    asOfDate: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`,
  };
}
