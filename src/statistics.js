import { saleDateInputValue } from "./sales.js";

export const DAILY_STATISTICS_HEADERS = [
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
];

function normalizedHeader(value) {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function normalizedText(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

function columnIndex(headers, names) {
  const candidates = new Set(names.map(normalizedHeader));
  return headers.findIndex((header) => candidates.has(normalizedHeader(header)));
}

function requiredColumns(headers, sheetName, columns) {
  const indexes = Object.fromEntries(Object.entries(columns).map(([name, aliases]) => [
    name,
    columnIndex(headers, aliases),
  ]));
  const missing = Object.entries(indexes).filter(([, index]) => index < 0).map(([name]) => name);
  if (missing.length) {
    throw new Error(`${sheetName} is missing required ${missing.join(", ")} column${missing.length === 1 ? "" : "s"}.`);
  }
  return indexes;
}

function numericValue(value, label) {
  const text = String(value ?? "").replace(/[,\s₹]/g, "").trim();
  if (!text) return 0;
  const number = Number(text);
  if (!Number.isFinite(number)) throw new Error(`${label} must be a valid number.`);
  return number;
}

function rounded(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function dailyRecord(rowsByDate, date) {
  if (!rowsByDate.has(date)) {
    rowsByDate.set(date, {
      id: `statistics-${date}`,
      order: 0,
      cells: [date, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      issues: new Set(),
      incomplete: new Set(),
    });
  }
  return rowsByDate.get(date);
}

function dateForRow(cells, dateIndex, sheetName, rowNumber, hasActivity) {
  const date = saleDateInputValue(cells?.[dateIndex]);
  if (!date && hasActivity) {
    throw new Error(`${sheetName} row ${rowNumber} has activity but no valid date.`);
  }
  return date;
}

function productPriceMap(headers, rows) {
  const indexes = requiredColumns(headers, "Product Master", {
    product: ["name", "product", "product name"],
    price: ["price per case"],
  });
  const prices = new Map();
  rows.forEach((row, rowIndex) => {
    const cells = row.cells ?? [];
    const name = normalizedText(cells[indexes.product]);
    if (!name) return;
    if (!String(cells[indexes.price] ?? "").trim()) return;
    const price = numericValue(cells[indexes.price], `Product Master row ${rowIndex + 1} Price per case`);
    if (prices.has(name) && prices.get(name) !== price) {
      throw new Error(`Product Master has conflicting Price per case values for ${cells[indexes.product]}.`);
    }
    prices.set(name, price);
  });
  return prices;
}

function materialPriceMap(headers, rows) {
  const indexes = requiredColumns(headers, "Raw Material Stock", {
    material: ["material"],
    category: ["category"],
    unit: ["unit"],
    price: ["price per unit"],
  });
  const prices = new Map();
  rows.forEach((row, rowIndex) => {
    const cells = row.cells ?? [];
    const material = normalizedText(cells[indexes.material]);
    if (!material) return;
    const category = normalizedText(cells[indexes.category]);
    const priceText = String(cells[indexes.price] ?? "").trim();
    if (!priceText) return;
    const price = numericValue(priceText, `Raw Material Stock row ${rowIndex + 1} Price per Unit`);
    const unit = String(cells[indexes.unit] ?? "").trim();
    const key = `${material}\u0000${category}`;
    if (prices.has(key)
      && (prices.get(key).price !== price || normalizedText(prices.get(key).unit) !== normalizedText(unit))) {
      throw new Error(`Raw Material Stock has conflicting price or unit values for ${cells[indexes.material]}.`);
    }
    prices.set(key, { price, unit });
  });
  return { indexes, prices };
}

export function buildDailyStatistics({
  productionHeaders,
  productionRows,
  salesHeaders,
  salesRows,
  usageHeaders,
  usageRows,
  stockHeaders,
  stockRows,
  productHeaders,
  productRows,
  transportHeaders,
  transportRows,
}) {
  const productsByName = productPriceMap(productHeaders, productRows);
  const materials = materialPriceMap(stockHeaders, stockRows);
  const dates = new Map();
  const getRecord = (date) => dailyRecord(dates, date);

  const production = requiredColumns(productionHeaders, "Production", {
    date: ["production date", "date"],
    product: ["product name", "product"],
    quantity: ["quantity", "cases"],
  });
  productionRows.forEach((row, index) => {
    const cells = row.cells ?? [];
    const product = String(cells[production.product] ?? "").trim();
    const quantity = numericValue(cells[production.quantity], `Production row ${index + 1} Quantity`);
    const date = dateForRow(cells, production.date, "Production", index + 1, Boolean(product) || quantity !== 0);
    if (!date) return;
    if (!product) throw new Error(`Production row ${index + 1} is missing its product.`);
    const price = productsByName.get(normalizedText(product));
    const daily = getRecord(date);
    daily.cells[1] += quantity;
    if (price === undefined) {
      daily.incomplete.add("productionValue");
      daily.issues.add(`Product Master price missing for ${product}`);
      return;
    }
    daily.cells[2] += quantity * price;
  });

  const sales = requiredColumns(salesHeaders, "Sales", {
    date: ["sale date", "date"],
    product: ["product", "product name"],
    quantity: ["quantity", "cases"],
    amount: ["total", "sale amount", "amount"],
  });
  salesRows.forEach((row, index) => {
    const cells = row.cells ?? [];
    const product = String(cells[sales.product] ?? "").trim();
    const quantity = numericValue(cells[sales.quantity], `Sales row ${index + 1} Quantity`);
    const amount = numericValue(cells[sales.amount], `Sales row ${index + 1} Total`);
    const date = dateForRow(cells, sales.date, "Sales", index + 1, Boolean(product) || quantity !== 0 || amount !== 0);
    if (!date) return;
    if (!product && quantity !== 0) throw new Error(`Sales row ${index + 1} is missing its product.`);
    const daily = getRecord(date);
    let productionValue = 0;
    if (product && quantity !== 0) {
      const price = productsByName.get(normalizedText(product));
      if (price === undefined) {
        daily.incomplete.add("soldProductionValue");
        daily.issues.add(`Product Master price missing for sold product ${product}`);
      } else {
        productionValue = quantity * price;
      }
    }
    if (!/\b20\s*(?:l|lt|liter|litre)s?\b/i.test(product)) daily.cells[5] += quantity;
    daily.cells[6] += amount;
    daily.cells[7] += productionValue;
  });

  const usage = requiredColumns(usageHeaders, "Material Usage", {
    date: ["usage date", "date"],
    material: ["material"],
    category: ["category"],
    quantity: ["quantity", "qty"],
  });
  usageRows.forEach((row, index) => {
    const cells = row.cells ?? [];
    const material = String(cells[usage.material] ?? "").trim();
    const category = String(cells[usage.category] ?? "").trim();
    const quantity = numericValue(cells[usage.quantity], `Material Usage row ${index + 1} Quantity`);
    const date = dateForRow(cells, usage.date, "Material Usage", index + 1, Boolean(material) || quantity !== 0);
    if (!date) return;
    if (!material) throw new Error(`Material Usage row ${index + 1} is missing its material.`);
    const daily = getRecord(date);
    const key = `${normalizedText(material)}\u0000${normalizedText(category)}`;
    const stock = materials.prices.get(key);
    if (!stock) {
      daily.incomplete.add("rawMaterialValue");
      daily.issues.add(`Raw Material Stock price missing for ${material}${category ? ` (${category})` : ""}`);
      return;
    }
    daily.cells[3] += quantity * stock.price;
  });

  const transport = requiredColumns(transportHeaders, "Transport", {
    date: ["sale date", "date"],
    charge: ["transport amount"],
    loadingCharge: ["loading charge"],
  });
  transportRows.forEach((row, index) => {
    const cells = row.cells ?? [];
    const charge = numericValue(cells[transport.charge], `Transport row ${index + 1} Transport Amount`);
    const loadingCharge = numericValue(cells[transport.loadingCharge], `Transport row ${index + 1} Loading Charge`);
    const date = dateForRow(
      cells,
      transport.date,
      "Transport",
      index + 1,
      charge !== 0 || loadingCharge !== 0,
    );
    if (!date) return;
    const daily = getRecord(date);
    daily.cells[8] += charge;
    daily.cells[10] += loadingCharge;
  });

  return [...dates.entries()]
    .sort(([left], [right]) => right.localeCompare(left))
    .map(([date, row], index) => {
      const cells = row.cells;
      const producedValue = rounded(cells[2]);
      const rawMaterialValue = rounded(cells[3]);
      const soldValue = rounded(cells[6]);
      const soldProductionValue = rounded(cells[7]);
      const transportCharge = rounded(cells[8]);
      const loadingCharge = rounded(cells[10]);
      const casesSold = rounded(cells[5]);
      return {
        ...row,
        order: index,
        cells: [
          date,
          rounded(cells[1]),
          row.incomplete.has("productionValue") ? "" : producedValue,
          row.incomplete.has("rawMaterialValue") ? "" : rawMaterialValue,
          row.incomplete.has("productionValue") || row.incomplete.has("rawMaterialValue")
            ? ""
            : rounded(producedValue - rawMaterialValue),
          casesSold,
          soldValue,
          row.incomplete.has("soldProductionValue") ? "" : soldProductionValue,
          transportCharge,
          rounded(casesSold * 1.5),
          loadingCharge,
          row.incomplete.has("soldProductionValue")
            ? ""
            : rounded(soldValue - soldProductionValue - transportCharge - loadingCharge),
          [...row.issues].join("; "),
        ],
      };
    });
}

export function buildDailyStatisticsTotal(headers, rows) {
  const cells = headers.map((header, columnIndex) => {
    const column = normalizedHeader(header);
    if (column === "date") return "Total";
    if (column === "valuationissues") {
      return rows.some((row) => String(row.cells?.[columnIndex] ?? "").trim())
        ? "Review daily issues"
        : "";
    }
    const values = rows.map((row) => row.cells?.[columnIndex]);
    if (values.some((value) =>
      value === "" || value === null || value === undefined || !Number.isFinite(Number(value)))) {
      return "Incomplete";
    }
    return rounded(values.reduce((sum, value) => sum + Number(value), 0));
  });
  return { id: "statistics-total", order: rows.length, cells };
}
