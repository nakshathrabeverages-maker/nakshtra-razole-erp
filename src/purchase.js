function normalizedValue(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

export function normalizeRawMaterialName(value) {
  const normalized = normalizedValue(value);
  if (normalized === "tata copper") return "Copper caps";
  return String(value ?? "").trim().replace(/\s+/g, " ");
}

function normalizedColumn(value) {
  return String(value ?? "").toLocaleLowerCase().replace(/[^a-z0-9]/g, "");
}

export const PURCHASE_DELIVERY_STATUSES = ["Ordered", "Delivered", "Closed"];

export function purchaseColumnIndex(headers, candidates) {
  return headers.findIndex((header) => candidates.some((candidate) =>
    normalizedColumn(header).includes(normalizedColumn(candidate)),
  ));
}

export function rawMaterialStockOptions(headers, rows) {
  const materialIndex = headers.findIndex((header) => normalizedValue(header) === "material");
  const categoryIndex = headers.findIndex((header) => normalizedValue(header) === "category");
  const unitIndex = headers.findIndex((header) => normalizedValue(header) === "unit");
  if (materialIndex < 0 || categoryIndex < 0 || unitIndex < 0) {
    throw new Error("Raw Material Stock must contain Material, Category, and Unit columns.");
  }

  const materialsByKey = new Map();
  const categoriesByMaterial = new Map();
  const unitsByMaterialAndCategory = new Map();
  rows.forEach((cells) => {
    const material = normalizeRawMaterialName(cells?.[materialIndex]);
    const category = String(cells?.[categoryIndex] ?? "").trim().replace(/\s+/g, " ");
    const materialKey = normalizedValue(material);
    if (!materialKey) return;
    if (!materialsByKey.has(materialKey)) materialsByKey.set(materialKey, material);
    if (!categoriesByMaterial.has(materialKey)) categoriesByMaterial.set(materialKey, new Map());
    const categoryKey = normalizedValue(category);
    if (categoryKey && !categoriesByMaterial.get(materialKey).has(categoryKey)) {
      categoriesByMaterial.get(materialKey).set(categoryKey, category);
    }
    const selectionKey = `${materialKey}\u0000${categoryKey}`;
    const unit = String(cells?.[unitIndex] ?? "").trim();
    if (unit && !unitsByMaterialAndCategory.has(selectionKey)) {
      unitsByMaterialAndCategory.set(selectionKey, unit);
    }
  });

  return {
    materials: [...materialsByKey.values()].sort((a, b) => a.localeCompare(b)),
    categories: [...new Map([...categoriesByMaterial.values()].flatMap((categories) => [...categories])).values()]
      .sort((a, b) => a.localeCompare(b)),
    categoriesByMaterial: new Map([...categoriesByMaterial].map(([key, categories]) => [
      key,
      [...categories.values()].sort((a, b) => a.localeCompare(b)),
    ])),
    unitsByMaterialAndCategory,
  };
}

export function rawMaterialUnit(options, material, category) {
  const normalizedMaterial = normalizeRawMaterialName(material);
  const selectionKey = `${normalizedValue(normalizedMaterial)}\u0000${normalizedValue(category)}`;
  return options.unitsByMaterialAndCategory.get(selectionKey) ?? "";
}

function purchaseDateStamp(value) {
  const text = String(value ?? "").trim();
  const isoDate = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (isoDate) return `${isoDate[3]}${isoDate[2]}${isoDate[1]}`;
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return "";
  return `${String(parsed.getDate()).padStart(2, "0")}${String(parsed.getMonth() + 1).padStart(2, "0")}${parsed.getFullYear()}`;
}

export function generatePurchaseOrderNumber({ supplier, material, category, date, usedIds }) {
  const vendor = String(supplier ?? "").trim();
  const item = String(material ?? "").trim();
  const group = String(category ?? "").trim();
  const stamp = purchaseDateStamp(date);
  if (!vendor || !item || !group || !stamp) return "";

  const base = `PO_${vendor.slice(0, 3)}_${item}_${group}_${stamp}`;
  let purchaseId = base;
  let suffix = 2;
  while (usedIds.has(purchaseId)) purchaseId = `${base}-${suffix++}`;
  return purchaseId;
}

export function purchaseExpenseAmount(paidAmount) {
  const amount = Number(String(paidAmount ?? "").replace(/,/g, "").trim());
  return Number.isFinite(amount) && amount > 0 ? amount : 0;
}

function sortableDate(value) {
  const text = String(value ?? "").trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  const dmy = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(text);
  if (!iso && !dmy) return "";
  const year = Number(iso?.[1] ?? dmy?.[3]);
  const month = Number(iso?.[2] ?? dmy?.[2]);
  const day = Number(iso?.[3] ?? dmy?.[1]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return "";
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function defaultRegisterDateRange(today = new Date()) {
  const format = (date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  return {
    from: format(new Date(today.getFullYear(), today.getMonth(), 1)),
    to: format(today),
  };
}

export function filterRowsByDateRange(rows, dateIndex, fromDate, toDate) {
  if (dateIndex < 0) return rows;
  if (fromDate && toDate && fromDate > toDate) return [];
  if (!fromDate && !toDate) return rows;
  return rows.filter((row) => {
    const date = sortableDate(row.cells?.[dateIndex]);
    return date && (!fromDate || date >= fromDate) && (!toDate || date <= toDate);
  });
}

export function dateGroupAlternations(rows, dateIndex) {
  if (dateIndex < 0) return rows.map((_, index) => index % 2);
  let group = -1;
  let previousDate;
  return rows.map((row) => {
    const date = sortableDate(row.cells?.[dateIndex]);
    if (group < 0 || date !== previousDate) {
      group++;
      previousDate = date;
    }
    return group % 2;
  });
}

export function sortRowsByDateDescending(rows, dateIndex) {
  if (dateIndex < 0) return rows;
  return rows
    .map((row, index) => ({ row, index, date: sortableDate(row.cells?.[dateIndex]) }))
    .sort((a, b) => {
      if (!a.date && b.date) return 1;
      if (a.date && !b.date) return -1;
      return b.date.localeCompare(a.date) || a.index - b.index;
    })
    .map(({ row }) => row);
}
