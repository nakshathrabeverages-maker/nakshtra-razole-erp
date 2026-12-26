function normalizedHeader(value) {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function columnIndex(headers, names) {
  const candidates = new Set(names.map(normalizedHeader));
  return headers.findIndex((header) => candidates.has(normalizedHeader(header)));
}

function normalizedText(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

function displayText(value) {
  return String(value ?? "").trim() || "Unspecified";
}

function numberValue(value) {
  const number = Number(String(value ?? "").replace(/,/g, "").replace(/[^\d.-]/g, ""));
  return Number.isFinite(number) ? number : 0;
}

function isoDate(value) {
  const text = String(value ?? "").trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  const dmy = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(text);
  return dmy ? `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}` : "";
}

function inDateRange(row, dateIndex, dateFrom, dateTo) {
  if (dateIndex < 0 || (!dateFrom && !dateTo)) return true;
  const date = isoDate(row.cells?.[dateIndex]);
  if (!date) return false;
  if (dateFrom && date < dateFrom) return false;
  if (dateTo && date > dateTo) return false;
  return true;
}

function grouped(rows, headers, groupNames, valueNames = [], quantityNames = []) {
  const groupIndex = columnIndex(headers, groupNames);
  const valueIndex = columnIndex(headers, valueNames);
  const quantityIndex = columnIndex(headers, quantityNames);
  if (groupIndex < 0) return [];
  const totals = new Map();
  rows.forEach((row) => {
    const name = displayText(row.cells?.[groupIndex]);
    const key = normalizedText(name);
    if (!key) return;
    const current = totals.get(key) ?? { name, quantity: 0, value: 0 };
    if (quantityIndex >= 0) current.quantity += numberValue(row.cells?.[quantityIndex]);
    if (valueIndex >= 0) current.value += numberValue(row.cells?.[valueIndex]);
    totals.set(key, current);
  });
  return [...totals.values()];
}

function sortRows(rows, quantityFirst = true) {
  return [...rows].sort((left, right) =>
    (quantityFirst ? right.quantity - left.quantity : right.value - left.value)
    || left.name.localeCompare(right.name),
  );
}

export function buildCrossLinkedReport({
  page,
  reportType,
  dateFrom = "",
  dateTo = "",
  search = "",
  salesHeaders = [],
  salesRows = [],
  productionHeaders = [],
  productionRows = [],
  purchaseHeaders = [],
  purchaseRows = [],
  usageHeaders = [],
  usageRows = [],
  expenseHeaders = [],
  expenseRows = [],
  creditHeaders = [],
  creditRows = [],
}) {
  const needle = normalizedText(search);
  const matchesSearch = (row, headers) => {
    if (!needle) return true;
    return headers.some((_, index) => normalizedText(row.cells?.[index]).includes(needle));
  };

  if (page === "sales") {
    const dateIndex = columnIndex(salesHeaders, ["sale date", "date"]);
    const rows = salesRows.filter((row) =>
      inDateRange(row, dateIndex, dateFrom, dateTo)
      && matchesSearch(row, salesHeaders),
    );
    if (reportType === "Sales by customer") {
      const result = grouped(rows, salesHeaders, ["customer", "customer name"], ["total", "sale amount"], ["quantity", "cases"]);
      return { headers: ["Customer", "Cases", "Sales value"], rows: sortRows(result).map((item) => [item.name, item.quantity, item.value]), numericColumns: [1, 2] };
    }
    if (reportType === "Sales by sales person") {
      const result = grouped(rows, salesHeaders, ["sales person"], ["total", "sale amount"], ["quantity", "cases"]);
      return { headers: ["Sales person", "Cases", "Sales value"], rows: sortRows(result).map((item) => [item.name, item.quantity, item.value]), numericColumns: [1, 2] };
    }
    if (reportType === "Top 5 sales") {
      const result = grouped(rows, salesHeaders, ["customer", "customer name"], ["total", "sale amount"], ["quantity", "cases"]);
      return { headers: ["Rank", "Customer", "Cases", "Sales value"], rows: sortRows(result, false).slice(0, 5).map((item, index) => [index + 1, item.name, item.quantity, item.value]), numericColumns: [0, 2, 3] };
    }
    const result = grouped(rows, salesHeaders, ["product", "product name"], ["total", "sale amount"], ["quantity", "cases"]);
    return { headers: ["Product", "Cases", "Sales value"], rows: sortRows(result).map((item) => [item.name, item.quantity, item.value]), numericColumns: [1, 2] };
  }

  if (page === "production") {
    const dateIndex = columnIndex(productionHeaders, ["production date", "date"]);
    const rows = productionRows.filter((row) =>
      inDateRange(row, dateIndex, dateFrom, dateTo)
      && matchesSearch(row, productionHeaders),
    );
    if (reportType === "Production by shift lead") {
      const result = grouped(rows, productionHeaders, ["shift lead"], [], ["quantity", "cases"]);
      return { headers: ["Shift lead", "Cases produced"], rows: sortRows(result).map((item) => [item.name, item.quantity]), numericColumns: [1] };
    }
    const result = grouped(rows, productionHeaders, ["product name", "product"], [], ["quantity", "cases"]);
    return { headers: ["Product", "Cases produced"], rows: sortRows(result).map((item) => [item.name, item.quantity]), numericColumns: [1] };
  }

  if (page === "material_usage") {
    const dateIndex = columnIndex(usageHeaders, ["usage date", "date"]);
    const rows = usageRows.filter((row) =>
      inDateRange(row, dateIndex, dateFrom, dateTo)
      && matchesSearch(row, usageHeaders),
    );
    if (reportType === "Material usage by category") {
      const result = grouped(rows, usageHeaders, ["category"], [], ["quantity"]);
      return { headers: ["Category", "Quantity"], rows: sortRows(result).map((item) => [item.name, item.quantity]), numericColumns: [1] };
    }
    const result = grouped(rows, usageHeaders, ["material"], [], ["quantity"]);
    return { headers: ["Material", "Quantity"], rows: sortRows(result).map((item) => [item.name, item.quantity]), numericColumns: [1] };
  }

  if (page === "expenses") {
    const dateIndex = columnIndex(expenseHeaders, ["expense date", "date"]);
    const rows = expenseRows.filter((row) =>
      inDateRange(row, dateIndex, dateFrom, dateTo)
      && matchesSearch(row, expenseHeaders),
    );
    if (reportType === "Expenses by vendor") {
      const result = grouped(rows, expenseHeaders, ["vendor"], ["amount"], []);
      return { headers: ["Vendor", "Expense value"], rows: sortRows(result, false).map((item) => [item.name, item.value]), numericColumns: [1] };
    }
    const result = grouped(rows, expenseHeaders, ["type", "expense type"], ["amount"], []);
    return { headers: ["Expense type", "Expense value"], rows: sortRows(result, false).map((item) => [item.name, item.value]), numericColumns: [1] };
  }

  if (page === "material_purchase") {
    const dateIndex = columnIndex(purchaseHeaders, ["purchase date", "date"]);
    const rows = purchaseRows.filter((row) =>
      inDateRange(row, dateIndex, dateFrom, dateTo)
      && matchesSearch(row, purchaseHeaders),
    );
    if (reportType === "Purchases by vendor") {
      const result = grouped(rows, purchaseHeaders, ["vendor", "supplier"], ["amount", "paid amount"], ["quantity"]);
      return { headers: ["Vendor", "Quantity", "Purchase value"], rows: sortRows(result).map((item) => [item.name, item.quantity, item.value]), numericColumns: [1, 2] };
    }
    const result = grouped(rows, purchaseHeaders, ["material"], ["amount", "paid amount"], ["quantity"]);
    return { headers: ["Material", "Quantity", "Purchase value"], rows: sortRows(result).map((item) => [item.name, item.quantity, item.value]), numericColumns: [1, 2] };
  }

  if (page === "credits") {
    const rows = creditRows.filter((row) => matchesSearch(row, creditHeaders));
    const result = grouped(rows, creditHeaders, ["customer", "customer name"], ["total credit", "remaining credit", "remaining amount"], []);
    return { headers: ["Rank", "Customer", "Credit balance"], rows: sortRows(result, false).slice(0, 5).map((item, index) => [index + 1, item.name, item.value]), numericColumns: [0, 2] };
  }

  return { headers: ["Report"], rows: [["Select a supported report"]], numericColumns: [] };
}
