export function calculateProductClosingStock({
  productKey,
  baselineProductKey,
  stockFormulaVersion,
  currentStock,
  currentSales,
  currentProduction,
  existingClosingStock,
  stockSalesBaseline,
  stockProductionBaseline,
}) {
  const hasBaseline = stockFormulaVersion === 2
    && baselineProductKey === productKey
    && Number.isFinite(stockSalesBaseline)
    && Number.isFinite(stockProductionBaseline);
  const nextCurrentStock = hasBaseline
    ? currentStock
    : Number.isFinite(existingClosingStock)
    ? existingClosingStock
    : currentStock;
  const salesBaseline = hasBaseline ? stockSalesBaseline : currentSales;
  const productionBaseline = hasBaseline ? stockProductionBaseline : currentProduction;

  return {
    hasBaseline,
    currentStock: nextCurrentStock,
    closingStock: nextCurrentStock - (currentSales - salesBaseline)
      + (currentProduction - productionBaseline),
    stockBaselineProductKey: productKey,
    stockFormulaVersion: 2,
    stockSalesBaseline: salesBaseline,
    stockProductionBaseline: productionBaseline,
  };
}

export function renameProductPresentStockHeader(headers) {
  const nextHeaders = [...headers];
  const presentStockIndex = nextHeaders.findIndex((header) => normalizedStockHeader(header) === "present stock");
  if (presentStockIndex < 0) return { headers: nextHeaders, changed: false };
  if (nextHeaders.some((header) => normalizedStockHeader(header) === "closing stock")) {
    throw new Error("Product Master contains both Present Stock and Closing Stock columns.");
  }
  nextHeaders[presentStockIndex] = "Closing Stock";
  return { headers: nextHeaders, changed: true };
}

export function sumProductColumn(rows, productNameIndex, columnIndex, summaryRowId) {
  return rows.reduce((total, row) => {
    if (row.id === summaryRowId || !String(row.cells?.[productNameIndex] ?? "").trim()) return total;
    const value = Number(String(row.cells?.[columnIndex] ?? "").replace(/[^\d.-]/g, ""));
    return total + (Number.isFinite(value) ? value : 0);
  }, 0);
}

export function calculateProductValue(pricePerCase, closingStock) {
  const textNumber = (value) => {
    const text = String(value ?? "").replace(/,/g, "").trim();
    if (!text) return null;
    const number = Number(text);
    return Number.isFinite(number) ? number : null;
  };
  const price = textNumber(pricePerCase);
  const stock = textNumber(closingStock);
  if (price === null || stock === null) return "";
  return Math.round((price * stock + Number.EPSILON) * 100) / 100;
}

function normalizedStockHeader(header) {
  return String(header ?? "").toLowerCase().replace(/[*_]/g, " ").replace(/\s+/g, " ").trim();
}

export function rawMaterialStockColumnIndices(headers) {
  const openingIndexes = headers.map((header, index) =>
    normalizedStockHeader(header) === "opening stock" ? index : -1
  ).filter((index) => index >= 0);
  const closingIndexes = headers.map((header, index) =>
    normalizedStockHeader(header) === "closing stock" ? index : -1
  ).filter((index) => index >= 0);
  const unitIndexes = headers.map((header, index) =>
    normalizedStockHeader(header) === "unit" ? index : -1
  ).filter((index) => index >= 0);
  return {
    material: headers.findIndex((header) => normalizedStockHeader(header) === "material"),
    category: headers.findIndex((header) => normalizedStockHeader(header) === "category"),
    primaryUnit: unitIndexes[0] ?? -1,
    secondaryUnit: unitIndexes[1] ?? -1,
    primaryOpeningStock: openingIndexes[0] ?? -1,
    secondaryOpeningStock: openingIndexes[1] ?? -1,
    primaryClosingStock: closingIndexes[0] ?? -1,
    secondaryClosingStock: closingIndexes[1] ?? -1,
    pricePerUnit: headers.findIndex((header) => normalizedStockHeader(header) === "price per unit"),
    value: headers.findIndex((header) => normalizedStockHeader(header) === "value"),
  };
}

export function calculateSecondaryRawMaterialClosingStock(headers, cells, primaryClosingStock) {
  const indices = rawMaterialStockColumnIndices(headers);
  if (indices.secondaryUnit < 0
    || indices.secondaryOpeningStock < 0
    || indices.secondaryClosingStock < 0) return null;
  const primaryOpening = stockNumber(cells?.[indices.primaryOpeningStock]);
  const secondaryOpening = stockNumber(cells?.[indices.secondaryOpeningStock]);
  const primaryClosing = stockNumber(primaryClosingStock);
  if (primaryOpening === null || secondaryOpening === null || primaryClosing === null
    || primaryOpening <= 0 || secondaryOpening <= 0) return null;
  const primaryPerSecondary = primaryOpening / secondaryOpening;
  if (!Number.isFinite(primaryPerSecondary) || primaryPerSecondary <= 0) return null;
  return Math.round((primaryClosing / primaryPerSecondary + Number.EPSILON) * 1000000) / 1000000;
}

function normalizedStockValue(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

function rawMaterialTransactionIndices(headers, sheetName, requiredColumns) {
  const indices = Object.fromEntries(Object.entries(requiredColumns).map(([key, candidates]) => [
    key,
    headers.findIndex((header) => candidates.includes(normalizedStockHeader(header))),
  ]));
  const missing = Object.entries(indices).filter(([, index]) => index < 0).map(([key]) => key);
  if (missing.length) {
    throw new Error(`${sheetName} is missing required ${missing.join(", ")} column${missing.length === 1 ? "" : "s"}.`);
  }
  return indices;
}

function inventoryQuantity(value, sheetName, rowNumber, columnName) {
  const text = String(value ?? "").replace(/,/g, "").trim();
  if (!text) return 0;
  const number = Number(text);
  if (!Number.isFinite(number)) {
    throw new Error(`${sheetName} row ${rowNumber} has an invalid ${columnName} value.`);
  }
  return number;
}

export function calculateRawMaterialClosingStocks({
  stockHeaders,
  stockRows,
  purchaseHeaders,
  purchaseRows,
  usageHeaders,
  usageRows,
}) {
  const stockIndices = rawMaterialStockColumnIndices(stockHeaders);
  if ([stockIndices.material, stockIndices.category, stockIndices.primaryOpeningStock, stockIndices.primaryClosingStock]
    .some((index) => index < 0)) {
    throw new Error("Raw Material Stock must contain Material, Category, Opening Stock, and Closing Stock columns.");
  }

  const stockKeys = new Set();
  const purchasedByKey = new Map();
  const usedByKey = new Map();
  const transactionKey = (material, category) =>
    `${normalizedStockValue(material)}\u0000${normalizedStockValue(category)}`;
  stockRows.forEach((cells) => {
    const material = normalizedStockValue(cells?.[stockIndices.material]);
    if (material) stockKeys.add(transactionKey(material, cells?.[stockIndices.category]));
  });

  if (purchaseRows.length) {
    const indices = rawMaterialTransactionIndices(purchaseHeaders, "Material Purchase", {
      material: ["material"],
      category: ["category"],
      quantity: ["quantity", "material purchased", "material purchased quantity"],
      deliveryStatus: ["delivery status"],
    });
    purchaseRows.forEach((cells, index) => {
      const status = normalizedStockValue(cells?.[indices.deliveryStatus]);
      if (!["delivered", "closed"].includes(status)) return;
      const key = transactionKey(cells?.[indices.material], cells?.[indices.category]);
      if (!stockKeys.has(key)) return;
      const quantity = inventoryQuantity(cells?.[indices.quantity], "Material Purchase", index + 1, "Quantity");
      purchasedByKey.set(key, (purchasedByKey.get(key) ?? 0) + quantity);
    });
  }

  if (usageRows.length) {
    const indices = rawMaterialTransactionIndices(usageHeaders, "Material Usage", {
      material: ["material"],
      category: ["category"],
      quantity: ["quantity", "material used", "material usage"],
    });
    usageRows.forEach((cells, index) => {
      const key = transactionKey(cells?.[indices.material], cells?.[indices.category]);
      if (!stockKeys.has(key)) return;
      const quantity = inventoryQuantity(cells?.[indices.quantity], "Material Usage", index + 1, "Quantity");
      usedByKey.set(key, (usedByKey.get(key) ?? 0) + quantity);
    });
  }

  return stockRows.map((cells, index) => {
    const material = normalizedStockValue(cells?.[stockIndices.material]);
    if (!material) return null;
    const key = transactionKey(material, cells?.[stockIndices.category]);
    const openingStock = inventoryQuantity(
      cells?.[stockIndices.primaryOpeningStock],
      "Raw Material Stock",
      index + 1,
      "Opening Stock",
    );
    return openingStock + (purchasedByKey.get(key) ?? 0) - (usedByKey.get(key) ?? 0);
  });
}

function stockNumber(value) {
  const text = String(value ?? "").replace(/,/g, "").trim();
  if (!text) return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

export function calculateRawMaterialValue(pricePerUnit, closingStock) {
  const price = stockNumber(pricePerUnit);
  const stock = stockNumber(closingStock);
  if (price === null || stock === null) return "";
  return Math.round((price * stock + Number.EPSILON) * 100) / 100;
}

function normalizedMaterialName(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

export function buildRawMaterialPriceMap(headers, rows) {
  const materialIndex = headers.findIndex((header) => normalizedStockHeader(header) === "material");
  const priceIndex = headers.findIndex((header) => normalizedStockHeader(header) === "price per unit");
  if (materialIndex < 0 || priceIndex < 0) {
    throw new Error("Material Costing must contain Material and Price per unit columns.");
  }

  const prices = new Map();
  rows.forEach((cells) => {
    const material = normalizedMaterialName(cells?.[materialIndex]);
    if (!material) return;
    const price = String(cells?.[priceIndex] ?? "").trim();
    if (prices.has(material) && prices.get(material) !== price) {
      throw new Error("Material Costing contains conflicting prices for the same material.");
    }
    prices.set(material, price);
  });
  if (!prices.size) {
    throw new Error("Material Costing has no material prices. Import its rows before opening Raw Material Stock.");
  }
  return prices;
}

export function normalizeRawMaterialStockRow(headers, cells) {
  const sourceColumns = headers.map((header, index) => ({ header, index }));
  const priceColumn = sourceColumns.find(({ header }) => normalizedStockHeader(header) === "price per unit");
  const valueColumn = sourceColumns.find(({ header }) => normalizedStockHeader(header) === "value");
  const stockColumns = sourceColumns.filter(({ header }) =>
    !["status", "price per unit", "value"].includes(normalizedStockHeader(header)),
  );
  const minimumStockIndex = stockColumns.findIndex(
    ({ header }) => normalizedStockHeader(header) === "minimum stock level",
  );
  const pricingInsertionIndex = minimumStockIndex >= 0 ? minimumStockIndex + 1 : stockColumns.length;
  const columns = [
    ...stockColumns.slice(0, pricingInsertionIndex),
    priceColumn ?? { header: "Price per Unit" },
    valueColumn ?? { header: "Value" },
    ...stockColumns.slice(pricingInsertionIndex),
  ];
  const nextHeaders = columns.map(({ header }) => header);
  const nextCells = columns.map(({ index }) => (index === undefined ? "" : cells?.[index] ?? ""));
  const indices = rawMaterialStockColumnIndices(nextHeaders);

  if (indices.primaryClosingStock < 0) {
    throw new Error("Raw Material Stock is missing its primary-unit Closing Stock column.");
  }
  nextCells[indices.value] = calculateRawMaterialValue(
    nextCells[indices.pricePerUnit],
    nextCells[indices.primaryClosingStock],
  );
  const secondaryClosingStock = calculateSecondaryRawMaterialClosingStock(
    nextHeaders,
    nextCells,
    nextCells[indices.primaryClosingStock],
  );
  if (secondaryClosingStock !== null) {
    nextCells[indices.secondaryClosingStock] = secondaryClosingStock;
  }
  return { headers: nextHeaders, cells: nextCells };
}
