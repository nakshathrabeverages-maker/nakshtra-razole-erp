function normalizedHeader(value) {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function columnIndex(headers, candidates, label, rowCount) {
  const candidatesSet = new Set(candidates.map(normalizedHeader));
  const index = headers.findIndex((header) => candidatesSet.has(normalizedHeader(header)));
  if (index < 0 && rowCount) throw new Error(`${label} is missing its ${candidates[0]} column.`);
  return index;
}

function numericValue(value, label) {
  const text = String(value ?? "").replace(/[,\s₹]/g, "").trim();
  if (!text) return 0;
  const number = Number(text);
  if (!Number.isFinite(number)) throw new Error(`${label} must be a valid number.`);
  return number;
}

function dateValue(value) {
  const text = String(value ?? "").trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  const dmy = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(text);
  const parts = iso
    ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    : dmy
      ? [Number(dmy[3]), Number(dmy[2]), Number(dmy[1])]
      : null;
  if (!parts) return "";
  const [year, month, day] = parts;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return "";
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function sumCurrentMonthCases({ headers, rows, dateNames, productNames, label, currentDate, excludeTwentyLitre = false }) {
  const indexes = {
    date: columnIndex(headers, dateNames, label, rows.length),
    product: columnIndex(headers, productNames, label, rows.length),
    quantity: columnIndex(headers, ["quantity", "cases"], label, rows.length),
  };
  if (Object.values(indexes).some((index) => index < 0)) return 0;
  const monthStart = `${currentDate.slice(0, 7)}-01`;
  return rows.reduce((total, row, index) => {
    const cells = row.cells ?? [];
    const product = String(cells[indexes.product] ?? "").trim();
    const quantity = numericValue(cells[indexes.quantity], `${label} row ${index + 1} Quantity`);
    const date = dateValue(cells[indexes.date]);
    if (!date && (product || quantity !== 0)) {
      throw new Error(`${label} row ${index + 1} has activity but no valid date.`);
    }
    if (!date || date < monthStart || date > currentDate) return total;
    if (excludeTwentyLitre && /\b20\s*(?:l|lt|liter|litre)s?\b/i.test(product)) return total;
    return total + quantity;
  }, 0);
}

function sumBalance({ headers, rows, names, label }) {
  const index = columnIndex(headers, names, label, rows.length);
  if (index < 0) return 0;
  return rows.reduce((total, row, rowIndex) =>
    total + numericValue(row.cells?.[index], `${label} row ${rowIndex + 1} balance`), 0,
  );
}

export function buildHomeSummary({ sales, production, oldCredits, currentDate }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(currentDate) || !dateValue(currentDate)) {
    throw new Error("A valid current date is required to calculate the home summary.");
  }
  const casesSold = sumCurrentMonthCases({
    headers: sales.headers,
    rows: sales.rows,
    dateNames: ["sale date", "date"],
    productNames: ["product", "product name"],
    label: "Sales",
    currentDate,
    excludeTwentyLitre: true,
  });
  const casesProduced = sumCurrentMonthCases({
    headers: production.headers,
    rows: production.rows,
    dateNames: ["production date", "date"],
    productNames: ["product name", "product"],
    label: "Production",
    currentDate,
  });
  const outstandingCredits = sumBalance({
    headers: sales.headers,
    rows: sales.rows,
    names: ["remaining amount"],
    label: "Sales",
  }) + sumBalance({
    headers: oldCredits.headers,
    rows: oldCredits.rows,
    names: ["remaining credit"],
    label: "Old Credits",
  });
  return {
    currentDate,
    casesSold,
    casesProduced,
    outstandingCredits,
  };
}

export function localBusinessDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

const HOME_SOURCE_GRANTS = {
  sales: ["sales", "Satistics", "Day_status", "credits", "product_master", "transport"],
  production: ["production", "Satistics", "Day_status", "product_master"],
  old_credits: ["old_credits", "Day_status", "credits"],
};

export function homeSummaryPermissions({ isOwner, allowedPages }) {
  const canRead = (sheetId) => isOwner || HOME_SOURCE_GRANTS[sheetId].some((page) => allowedPages.includes(page));
  const sales = canRead("sales");
  return {
    casesSold: sales,
    casesProduced: canRead("production"),
    outstandingCredits: sales && canRead("old_credits"),
  };
}
