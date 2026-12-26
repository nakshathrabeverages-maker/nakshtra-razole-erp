function normalizedHeader(value) {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function columnIndex(headers, names) {
  const candidates = new Set(names.map(normalizedHeader));
  return headers.findIndex((header) => candidates.has(normalizedHeader(header)));
}

function normalizedText(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

function numericValue(value) {
  const text = String(value ?? "").replace(/,/g, "").replace(/[^\d.-]/g, "");
  const number = Number(text);
  return Number.isFinite(number) ? number : 0;
}

function sumColumn(rows, index) {
  if (index < 0) return 0;
  return rows.reduce((total, row) => total + numericValue(row.cells?.[index]), 0);
}

function materialUnitMap(headers, rows) {
  const materialIndex = columnIndex(headers, ["material"]);
  const categoryIndex = columnIndex(headers, ["category"]);
  const unitIndex = columnIndex(headers, ["unit"]);
  if ([materialIndex, categoryIndex, unitIndex].some((index) => index < 0)) {
    throw new Error("Raw Material Stock must contain Material, Category, and Unit columns.");
  }

  const units = new Map();
  for (const row of rows) {
    const material = normalizedText(row.cells?.[materialIndex]);
    const category = normalizedText(row.cells?.[categoryIndex]);
    const unit = normalizedText(row.cells?.[unitIndex]);
    if (material && category && unit) units.set(`${material}\u0000${category}`, unit);
  }
  return units;
}

function materialSummary(rows, headers, sheetId, stockHeaders, stockRows) {
  const materialIndex = columnIndex(headers, ["material"]);
  const categoryIndex = columnIndex(headers, ["category"]);
  const quantityIndex = columnIndex(headers, ["quantity", "qty"]);
  const unitIndex = columnIndex(headers, ["unit", "units"]);
  if ([materialIndex, categoryIndex, quantityIndex].some((index) => index < 0)) {
    throw new Error("Material register must contain Material, Category, and Quantity columns.");
  }

  const stockUnits = sheetId === "material_purchase"
    ? materialUnitMap(stockHeaders, stockRows)
    : null;
  const totals = {
    preform12_5: 0,
    preform13_5: 0,
    preform19_5: 0,
    preform21_5: 0,
    shrink: 0,
    caps: 0,
    stickersPieces: 0,
    stickersKg: 0,
    mineralsKg: 0,
  };

  for (const row of rows) {
    const cells = row.cells ?? [];
    const material = normalizedText(cells[materialIndex]);
    const category = normalizedText(cells[categoryIndex]);
    const quantity = numericValue(cells[quantityIndex]);
    const storedUnit = unitIndex < 0 ? "" : normalizedText(cells[unitIndex]);
    const unit = sheetId === "material_purchase"
      ? stockUnits.get(`${material}\u0000${category}`) ?? ""
      : storedUnit;
    if (!unit) continue;

    if (category.includes("preform") && unitIsKilograms(unit)) {
      if (/\b12\.5\b/.test(material)) totals.preform12_5 += quantity;
      else if (/\b13\.5\b/.test(material)) totals.preform13_5 += quantity;
      else if (/\b19\.5\b/.test(material)) totals.preform19_5 += quantity;
      else if (/\b21\.5\b/.test(material)) totals.preform21_5 += quantity;
    } else if (category.includes("shrink") && unitIsKilograms(unit)) {
      totals.shrink += quantity;
    } else if (category.includes("cap") && unitIsPieces(unit)) {
      totals.caps += quantity;
    } else if (category.includes("sticker")) {
      if (unitIsKilograms(unit)) totals.stickersKg += quantity;
      else if (unitIsPieces(unit)) totals.stickersPieces += quantity;
    } else if (category.includes("mineral")) {
      if (unitIsKilograms(unit)) totals.mineralsKg += quantity;
      else if (unitIsGrams(unit)) totals.mineralsKg += quantity / 1000;
    }
  }

  return [
    { label: "Preform 12.5", value: totals.preform12_5, unit: "kg" },
    { label: "Preform 13.5", value: totals.preform13_5, unit: "kg" },
    { label: "Preform 19.5", value: totals.preform19_5, unit: "kg" },
    { label: "Preform 21.5", value: totals.preform21_5, unit: "kg" },
    { label: "Shrink rolls", value: totals.shrink, unit: "kg" },
    { label: "Caps", value: totals.caps, unit: "pieces" },
    { label: "Stickers", value: totals.stickersPieces, unit: "pieces" },
    { label: "Stickers", value: totals.stickersKg, unit: "kg" },
    { label: "Minerals", value: totals.mineralsKg, unit: "kg" },
  ];
}

function unitIsKilograms(unit) {
  return ["kg", "kgs", "kilogram", "kilograms"].includes(unit);
}

function unitIsGrams(unit) {
  return ["g", "gm", "gms", "gram", "grams"].includes(unit);
}

function unitIsPieces(unit) {
  return ["number", "numbers", "no", "nos", "piece", "pieces", "pc", "pcs"].includes(unit);
}

export function buildRegisterSummary(sheetId, headers, rows, stockHeaders = [], stockRows = []) {
  if (sheetId === "sales") {
    const productIndex = columnIndex(headers, ["product", "product name"]);
    const quantityIndex = columnIndex(headers, ["quantity", "cases"]);
    const amountIndex = columnIndex(headers, ["total", "sale amount", "amount"]);
    const cases = rows.reduce((total, row) => {
      const product = productIndex < 0 ? "" : String(row.cells?.[productIndex] ?? "");
      return /\b20\s*(?:l|lt|liter|litre)s?\b/i.test(product)
        ? total
        : total + numericValue(row.cells?.[quantityIndex]);
    }, 0);
    return [
      { label: "Cases sold", value: cases, unit: "cases", note: "Excludes 20 L cans" },
      { label: "Sale amount", value: sumColumn(rows, amountIndex), format: "money" },
    ];
  }

  if (sheetId === "expenses") {
    return [{
      label: "Total expenses",
      value: sumColumn(rows, columnIndex(headers, ["amount", "expense amount", "total"])),
      format: "money",
    }];
  }

  if (sheetId === "production") {
    const productIndex = columnIndex(headers, ["product name", "product"]);
    const quantityIndex = columnIndex(headers, ["quantity", "cases"]);
    const totals = { "250 ml": 0, "500 ml": 0, "1000 ml": 0 };
    let totalCases = 0;
    for (const row of rows) {
      const product = productIndex < 0 ? "" : String(row.cells?.[productIndex] ?? "");
      const quantity = numericValue(row.cells?.[quantityIndex]);
      const size = /\b250\s*ml\b/i.test(product)
        ? "250 ml"
        : /\b500\s*ml\b/i.test(product) || /rox\s*yellow/i.test(product)
          ? "500 ml"
          : /\b1000\s*ml\b/i.test(product)
            ? "1000 ml"
            : "";
      totalCases += quantity;
      if (size) totals[size] += quantity;
    }
    return [
      ...Object.entries(totals).map(([label, value]) => ({
        label: `${label} produced`,
        value,
        unit: "cases",
      })),
      { label: "Total cases produced", value: totalCases, unit: "cases" },
    ];
  }

  if (sheetId === "material_purchase" || sheetId === "material_usage") {
    return materialSummary(rows, headers, sheetId, stockHeaders, stockRows);
  }

  return [];
}

function safeCsvValue(value) {
  let text = String(value ?? "");
  const trimmed = text.trimStart();
  if (/^[=+@]/.test(trimmed) || (/^-/.test(trimmed) && !/^-\d+(?:\.\d+)?$/.test(trimmed))) {
    text = `'${text}`;
  }
  return `"${text.replace(/"/g, '""')}"`;
}

export function registerRowsToCsv(headers, rows) {
  const lines = [
    headers,
    ...rows.map((row) => headers.map((_, index) => row.cells?.[index] ?? "")),
  ];
  return `\uFEFF${lines.map((line) => line.map(safeCsvValue).join(",")).join("\r\n")}`;
}
