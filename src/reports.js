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

function dateDaysBefore(value, days) {
  const date = isoDate(value);
  if (!date) return "";
  const result = new Date(`${date}T00:00:00.000Z`);
  result.setUTCDate(result.getUTCDate() - days);
  return result.toISOString().slice(0, 10);
}

const PREFORM_TYPES = [
  { key: "berlian-500", label: "Berlian 500 ml (13.5 g)", grams: 13.5, bottlesPerCase: 24 },
  { key: "all-250", label: "All 250 ml (9.5 g)", grams: 9.5, bottlesPerCase: 35 },
  { key: "other-500", label: "Other 500 ml (12.5 g)", grams: 12.5, bottlesPerCase: 24 },
  { key: "golden-drop-1000", label: "Golden Drop 1000 ml (21.5 g)", grams: 21.5, bottlesPerCase: 12 },
  { key: "other-1000", label: "Other 1000 ml (19.5 g)", grams: 19.5, bottlesPerCase: 12 },
];

function preformTypeForProduct(value) {
  const product = String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (product.includes("250ml")) return PREFORM_TYPES[1];
  if (product.includes("500ml")) {
    return product.includes("berlian") || product.includes("berlin")
      ? PREFORM_TYPES[0]
      : PREFORM_TYPES[2];
  }
  if (product.includes("1000ml")) {
    return product.includes("goldendrop") ? PREFORM_TYPES[3] : PREFORM_TYPES[4];
  }
  return null;
}

function preformWeight(value) {
  const match = /(?:^|[^0-9.])(\d+\.\d+)(?=$|[^0-9.])/.exec(String(value ?? ""));
  return match ? Number(match[1]) : null;
}

function preformTypeForWeight(weight) {
  return PREFORM_TYPES.find((type) => type.grams === weight) ?? null;
}

function strictQuantity(value, label) {
  const text = String(value ?? "").trim().replace(/,/g, "");
  const quantity = Number(text);
  if (!text || !Number.isFinite(quantity)) {
    throw new Error(`${label} must contain a valid quantity.`);
  }
  return quantity;
}

function preformUsageInKilograms(quantity, unit, weight, material) {
  const normalizedUnit = normalizedHeader(unit);
  if (["kg", "kgs", "kilogram", "kilograms"].includes(normalizedUnit)) return quantity;
  if (["g", "gm", "gms", "gram", "grams"].includes(normalizedUnit)) return quantity / 1000;
  if (["number", "numbers", "no", "nos", "piece", "pieces", "pc", "pcs"].includes(normalizedUnit)) {
    if (!weight) {
      throw new Error(`Cannot convert preform pieces to kilograms because the weight is missing for "${material}".`);
    }
    return quantity * weight / 1000;
  }
  throw new Error(`Preform material "${material}" has an unsupported or missing Unit. Use kg, grams, or pieces.`);
}

function buildPreformEfficiencyReport({
  dateFrom,
  dateTo,
  search,
  usageHeaders,
  usageRows,
  productionHeaders,
  productionRows,
}) {
  const usageDateIndex = columnIndex(usageHeaders, ["usage date", "date"]);
  const usageMaterialIndex = columnIndex(usageHeaders, ["material"]);
  const usageCategoryIndex = columnIndex(usageHeaders, ["category"]);
  const usageQuantityIndex = columnIndex(usageHeaders, ["quantity", "qty"]);
  const usageUnitIndex = columnIndex(usageHeaders, ["unit", "units"]);
  if (usageRows.length && [usageDateIndex, usageMaterialIndex, usageQuantityIndex].some((index) => index < 0)) {
    throw new Error("Material Usage must contain Usage Date, Material, and Quantity columns for the preform report.");
  }

  const productionDateIndex = columnIndex(productionHeaders, ["production date", "date"]);
  const productionProductIndex = columnIndex(productionHeaders, ["product name", "product"]);
  const productionQuantityIndex = columnIndex(productionHeaders, ["quantity", "cases"]);
  if (productionRows.length && [productionDateIndex, productionProductIndex, productionQuantityIndex].some((index) => index < 0)) {
    throw new Error("Production must contain Production Date, Product, and Quantity columns for the preform report.");
  }

  const totals = new Map();
  const getTotal = (month, type) => {
    const key = `${month}\u0000${type.key}`;
    if (!totals.has(key)) {
      totals.set(key, {
        month,
        type,
        expectedCases: type.bottlesPerCase ? 0 : null,
        productionCases: type.bottlesPerCase ? 0 : null,
        preformKg: 0,
      });
    }
    return totals.get(key);
  };
  const dateIsSelected = (date) =>
    (!dateFrom || date >= dateFrom) && (!dateTo || date <= dateTo);

  usageRows.forEach((row) => {
    const cells = row.cells ?? [];
    const material = String(cells[usageMaterialIndex] ?? "").trim();
    const category = usageCategoryIndex < 0 ? "" : String(cells[usageCategoryIndex] ?? "");
    if (!normalizedText(material) || !`${category} ${material}`.toLowerCase().includes("preform")) return;
    const date = isoDate(cells[usageDateIndex]);
    if (!date || !dateIsSelected(date)) return;

    const weight = preformWeight(material);
    const type = preformTypeForWeight(weight) ?? {
      key: `unmapped-${weight ?? "unknown"}`,
      label: weight ? `Unmapped preform (${weight} g)` : "Unmapped preform",
      grams: weight,
      bottlesPerCase: null,
      order: PREFORM_TYPES.length,
    };
    const quantity = strictQuantity(cells[usageQuantityIndex], `Material Usage row for ${material}`);
    const unit = usageUnitIndex < 0 ? "" : cells[usageUnitIndex];
    const kilograms = preformUsageInKilograms(quantity, unit, weight, material);
    const total = getTotal(date.slice(0, 7), type);
    total.preformKg += kilograms;
    if (type.bottlesPerCase) {
      total.expectedCases += kilograms * 1000 / (type.grams * type.bottlesPerCase);
    }
  });

  productionRows.forEach((row) => {
    const cells = row.cells ?? [];
    const type = preformTypeForProduct(cells[productionProductIndex]);
    if (!type) return;
    const date = isoDate(cells[productionDateIndex]);
    if (!date || !dateIsSelected(date)) return;
    const quantity = strictQuantity(
      cells[productionQuantityIndex],
      `Production row for ${cells[productionProductIndex]}`,
    );
    getTotal(date.slice(0, 7), type).productionCases += quantity;
  });

  const round = (value, places = 3) => Number(value.toFixed(places));
  const rows = [...totals.values()]
    .filter((total) => !search || normalizedText(`${total.month} ${total.type.label}`).includes(normalizedText(search)))
    .sort((left, right) =>
      left.month.localeCompare(right.month)
      || (left.type.order ?? PREFORM_TYPES.indexOf(left.type)) - (right.type.order ?? PREFORM_TYPES.indexOf(right.type)),
    )
    .map((total) => {
      const efficiency = total.expectedCases > 0
        ? total.productionCases / total.expectedCases * 100
        : null;
      return [
        total.month,
        total.type.label,
        total.expectedCases === null ? "N/A" : round(total.expectedCases),
        total.productionCases === null ? "N/A" : round(total.productionCases),
        round(total.preformKg),
        efficiency === null ? "N/A" : round(efficiency, 2),
        efficiency === null ? "N/A" : round(100 - efficiency, 2),
      ];
    });

  return {
    headers: [
      "Month",
      "Preform type",
      "Cases expected from usage",
      "Cases created from production",
      "Preform used (kg)",
      "Efficiency (%)",
      "Wastage (%)",
    ],
    rows,
    numericColumns: [2, 3, 4, 5, 6],
  };
}

export function sortReportRows(report, columnIndex, direction = "asc") {
  if (!Number.isInteger(columnIndex) || columnIndex < 0 || columnIndex >= report.headers.length) {
    throw new Error("Choose a valid report column to sort.");
  }
  if (!["asc", "desc"].includes(direction)) throw new Error("Sort direction must be asc or desc.");

  const numericColumns = new Set(report.numericColumns);
  return report.rows
    .map((row, index) => ({ row, index }))
    .sort((left, right) => {
      const leftValue = left.row[columnIndex];
      const rightValue = right.row[columnIndex];
      let comparison;
      if (numericColumns.has(columnIndex)) {
        const leftNumber = Number(String(leftValue ?? "").replace(/,/g, ""));
        const rightNumber = Number(String(rightValue ?? "").replace(/,/g, ""));
        comparison = Number.isFinite(leftNumber) && Number.isFinite(rightNumber)
          ? leftNumber - rightNumber
          : String(leftValue ?? "").localeCompare(String(rightValue ?? ""), undefined, { numeric: true, sensitivity: "base" });
      } else {
        comparison = String(leftValue ?? "").localeCompare(String(rightValue ?? ""), undefined, { numeric: true, sensitivity: "base" });
      }
      return (direction === "desc" ? -comparison : comparison) || left.index - right.index;
    })
    .map(({ row }) => row);
}

export function buildCrossLinkedReport({
  page,
  reportType,
  dateFrom = "",
  dateTo = "",
  asOfDate = "",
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
    if (reportType === "Sales by date") {
      const quantityIndex = columnIndex(salesHeaders, ["quantity", "cases"]);
      const valueIndex = columnIndex(salesHeaders, ["total", "sale amount"]);
      const totalsByDate = new Map();
      rows.forEach((row) => {
        const date = isoDate(row.cells?.[dateIndex]);
        if (!date) return;
        const totals = totalsByDate.get(date) ?? { quantity: 0, value: 0 };
        totals.quantity += numberValue(row.cells?.[quantityIndex]);
        totals.value += numberValue(row.cells?.[valueIndex]);
        totalsByDate.set(date, totals);
      });
      return {
        headers: ["Date", "Cases", "Sales value"],
        rows: [...totalsByDate.entries()]
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([date, totals]) => [date, totals.quantity, totals.value]),
        numericColumns: [1, 2],
      };
    }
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
    if (reportType === "Preform efficiency by month") {
      return buildPreformEfficiencyReport({
        dateFrom,
        dateTo,
        search: needle,
        usageHeaders,
        usageRows,
        productionHeaders,
        productionRows,
      });
    }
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
    const customerIndex = columnIndex(creditHeaders, ["customer", "customer name"]);
    const balanceIndex = columnIndex(creditHeaders, ["total credit"]);
    if (customerIndex < 0 || balanceIndex < 0) {
      throw new Error("Credits is missing its Customer or Total Credit column.");
    }
    const customers = creditRows
      .filter((row) => matchesSearch(row, creditHeaders))
      .map((row) => ({
        name: displayText(row.cells?.[customerIndex]),
        key: normalizedText(row.cells?.[customerIndex]),
        balance: numberValue(row.cells?.[balanceIndex]),
      }))
      .filter((customer) => customer.key && customer.balance > 0);

    if (reportType === "Top 5 credits") {
      return {
        headers: ["Rank", "Customer", "Credit balance"],
        rows: [...customers]
          .sort((left, right) => right.balance - left.balance || left.name.localeCompare(right.name))
          .slice(0, 5)
          .map((customer, index) => [index + 1, customer.name, customer.balance]),
        numericColumns: [0, 2],
      };
    }

    if (reportType === "Credit, no sale in 10 days" || reportType === "Red-flagged: no sale in 30 days") {
      const days = reportType === "Credit, no sale in 10 days" ? 10 : 30;
      const cutoff = dateDaysBefore(asOfDate, days - 1);
      if (!cutoff) throw new Error("A valid report date is required to evaluate credit activity.");
      const dateIndex = columnIndex(salesHeaders, ["sale date", "date"]);
      const salesCustomerIndex = columnIndex(salesHeaders, ["customer", "customer name"]);
      if (salesRows.length && (dateIndex < 0 || salesCustomerIndex < 0)) {
        throw new Error("Sales is missing its Sale Date or Customer column.");
      }
      const lastSaleByCustomer = new Map();
      salesRows.forEach((row) => {
        const key = normalizedText(row.cells?.[salesCustomerIndex]);
        const date = isoDate(row.cells?.[dateIndex]);
        if (!key || !date) return;
        const previous = lastSaleByCustomer.get(key);
        if (!previous || date > previous) lastSaleByCustomer.set(key, date);
      });
      const inactiveCustomers = customers
        .map((customer) => ({
          ...customer,
          lastSaleDate: lastSaleByCustomer.get(customer.key) ?? "",
        }))
        .filter((customer) => !customer.lastSaleDate || customer.lastSaleDate < cutoff)
        .sort((left, right) => right.balance - left.balance || left.name.localeCompare(right.name));

      if (days === 30) {
        return {
          headers: ["Customer", "Credit balance", "Last sale date", "Flag"],
          rows: inactiveCustomers.map((customer) => [
            customer.name,
            customer.balance,
            customer.lastSaleDate || "No dated sale",
            "RED FLAG",
          ]),
          numericColumns: [1],
        };
      }
      return {
        headers: ["Customer", "Credit balance", "Last sale date"],
        rows: inactiveCustomers.map((customer) => [
          customer.name,
          customer.balance,
          customer.lastSaleDate || "No dated sale",
        ]),
        numericColumns: [1],
      };
    }

    if (reportType === "Credit above average sale value") {
      const salesCustomerIndex = columnIndex(salesHeaders, ["customer", "customer name"]);
      const saleIdIndex = columnIndex(salesHeaders, ["sale id"]);
      const saleValueIndex = columnIndex(salesHeaders, ["total", "sale amount"]);
      if (salesRows.length && (salesCustomerIndex < 0 || saleValueIndex < 0)) {
        throw new Error("Sales is missing its Customer or Total column.");
      }
      const saleTotals = new Map();
      salesRows.forEach((row, index) => {
        const cells = row.cells ?? [];
        const customerKey = normalizedText(cells[salesCustomerIndex]);
        if (!customerKey) return;
        const saleId = saleIdIndex < 0 ? "" : String(cells[saleIdIndex] ?? "").trim().toLocaleLowerCase();
        const key = `${customerKey}\u0000${saleId || `row-${index}`}`;
        const sale = saleTotals.get(key) ?? { customerKey, total: 0 };
        sale.total += numberValue(cells[saleValueIndex]);
        saleTotals.set(key, sale);
      });
      const averagesByCustomer = new Map();
      saleTotals.forEach((sale) => {
        const average = averagesByCustomer.get(sale.customerKey) ?? { total: 0, count: 0 };
        average.total += sale.total;
        average.count++;
        averagesByCustomer.set(sale.customerKey, average);
      });
      const comparisons = customers.flatMap((customer) => {
        const average = averagesByCustomer.get(customer.key);
        if (!average?.count) return [];
        const averageSaleValue = Math.round((average.total / average.count + Number.EPSILON) * 100) / 100;
        return customer.balance > averageSaleValue
          ? [{ ...customer, averageSaleValue, aboveBy: customer.balance - averageSaleValue }]
          : [];
      }).sort((left, right) =>
        right.aboveBy - left.aboveBy || left.name.localeCompare(right.name),
      );
      return {
        headers: ["Customer", "Credit balance", "Average sale value", "Above average by"],
        rows: comparisons.map((customer) => [
          customer.name,
          customer.balance,
          customer.averageSaleValue,
          customer.aboveBy,
        ]),
        numericColumns: [1, 2, 3],
      };
    }

    return { headers: ["Report"], rows: [["Select a supported credit report"]], numericColumns: [] };
  }

  return { headers: ["Report"], rows: [["Select a supported report"]], numericColumns: [] };
}
