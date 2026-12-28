export function saleDateInputValue(value) {
  const text = String(value ?? "").trim();
  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  const dmyMatch = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(text);
  const parts = isoMatch
    ? [Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3])]
    : dmyMatch
      ? [Number(dmyMatch[3]), Number(dmyMatch[2]), Number(dmyMatch[1])]
      : null;
  if (!parts) return "";

  const [year, month, day] = parts;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return "";
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function previousSalesPrerequisiteDate(value) {
  const date = saleDateInputValue(value);
  if (!date) return "";
  const previous = new Date(`${date}T00:00:00.000Z`);
  previous.setUTCDate(previous.getUTCDate() - 1);
  return previous.toISOString().slice(0, 10);
}

export function registerDateColumnIndex(headers, dateHeaders) {
  const candidates = new Set(dateHeaders.map((header) =>
    String(header).toLowerCase().replace(/[^a-z0-9]/g, ""),
  ));
  return headers.findIndex((header) =>
    candidates.has(String(header ?? "").toLowerCase().replace(/[^a-z0-9]/g, "")),
  );
}

export function registerHasEntryForDate(headers, rows, date, dateHeaders) {
  const dateIndex = registerDateColumnIndex(headers, dateHeaders);
  const targetDate = saleDateInputValue(date);
  if (dateIndex < 0 || !targetDate) return false;
  return rows.some((row) => saleDateInputValue(row.cells?.[dateIndex]) === targetDate);
}

export function generateSaleId(dateValue, customerValue) {
  const date = saleDateInputValue(dateValue);
  const customer = String(customerValue ?? "")
    .normalize("NFC")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
  if (!date || !customer) return "";
  return `SALE-${date.replace(/-/g, "")}-${encodeURIComponent(customer)}`;
}

function saleNumber(value) {
  const parsed = Number(String(value ?? "").replace(/,/g, "").trim());
  return Number.isFinite(parsed) ? parsed : 0;
}

function roundSaleAmount(value) {
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function calculateSaleAmounts(quantity, pricePerCase, cash, online) {
  const total = roundSaleAmount(saleNumber(quantity) * saleNumber(pricePerCase));
  const paidAmount = roundSaleAmount(saleNumber(cash) + saleNumber(online));
  return {
    total,
    paidAmount,
    remainingAmount: roundSaleAmount(total - paidAmount),
  };
}

export function saleStatusForRemainingAmount(value) {
  return saleNumber(value) <= 0 ? "Done" : "Pending";
}

export function saleTransportValue(value) {
  return String(value ?? "").trim().toLowerCase() === "yes" ? "Yes" : "No";
}

export function saleGroupRequiresTransport(rows, saleIdIndex, transportIndex, saleId) {
  return rows.some((row) =>
    String(row.cells?.[saleIdIndex] ?? "").trim() === saleId
    && saleTransportValue(row.cells?.[transportIndex]) === "Yes",
  );
}

export function sortSalesByDate(rows, dateIndex) {
  if (dateIndex < 0) return rows;
  return rows
    .map((row, index) => ({
      row,
      index,
      date: saleDateInputValue(row.cells?.[dateIndex]),
    }))
    .sort((a, b) => {
      if (!a.date && b.date) return 1;
      if (a.date && !b.date) return -1;
      return b.date.localeCompare(a.date) || a.index - b.index;
    })
    .map(({ row }) => row);
}

export function salesDateGroupStarts(rows, dateIndex) {
  if (dateIndex < 0) return [];
  return rows.reduce((starts, row, index) => {
    if (index && saleDateInputValue(row.cells?.[dateIndex]) !== saleDateInputValue(rows[index - 1].cells?.[dateIndex])) {
      starts.push(index);
    }
    return starts;
  }, []);
}
