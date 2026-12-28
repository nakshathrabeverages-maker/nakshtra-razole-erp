import { saleDateInputValue } from "./sales.js";

function normalizedCreditHeader(value) {
  return String(value ?? "").toLowerCase().replace(/[*_]/g, " ").replace(/\s+/g, " ").trim();
}

const OLD_CREDIT_COLUMNS = [
  { name: "Customer", aliases: ["customer", "customer name", "name"] },
  { name: "Total Credit", aliases: ["total credit", "credit total", "credit amount", "total", "credit", "amount"] },
  {
    name: "Received Amount",
    aliases: [
      "received amount",
      "recived amount",
      "recieved amount",
      "amount received",
      "amount recived",
      "received",
      "recived",
      "paid amount",
    ],
  },
  {
    name: "Remaining Credit",
    aliases: ["remaining credit", "credit remaining", "remaining amount", "balance", "pending credit"],
  },
  { name: "Remarks", aliases: ["remarks", "remark", "notes", "comment"] },
];

export function normalizeOldCreditsHeaders(existingHeaders) {
  const headers = [];
  const sourceIndexes = [];
  const usedIndexes = new Set();
  for (const column of OLD_CREDIT_COLUMNS) {
    const canonical = normalizedCreditHeader(column.name);
    let index = existingHeaders.findIndex((header, headerIndex) =>
      !usedIndexes.has(headerIndex) && normalizedCreditHeader(header) === canonical,
    );
    if (index < 0) {
      index = existingHeaders.findIndex((header, headerIndex) =>
        !usedIndexes.has(headerIndex) && column.aliases.includes(normalizedCreditHeader(header)),
      );
    }
    headers.push(column.name);
    sourceIndexes.push(index);
    if (index >= 0) usedIndexes.add(index);
  }
  return {
    headers,
    sourceIndexes,
    changed: JSON.stringify(headers) !== JSON.stringify(existingHeaders),
  };
}

function creditAmount(value, label) {
  const text = String(value ?? "").replace(/,/g, "").replace(/^₹\s*/, "").trim();
  if (!text) return 0;
  const amount = Number(text);
  if (!Number.isFinite(amount)) throw new Error(`${label} must be a valid number.`);
  return amount;
}

export function calculateRemainingCredit(totalCredit, receivedAmount) {
  return creditAmount(totalCredit, "Total Credit") - creditAmount(receivedAmount, "Received Amount");
}

export function validateOldCreditsCustomer(customer, customerOptions) {
  const key = String(customer ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase();
  if (!key) throw new Error("Select a Customer from Customer Master.");
  if (!customerOptions.some((name) =>
    String(name ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase() === key,
  )) {
    throw new Error("Customer must exist in Customer Master before saving an Old Credits entry.");
  }
}

export function withCalculatedRemainingCredit(cells, indexes) {
  if ([indexes.totalCredit, indexes.receivedAmount, indexes.remainingCredit].some((index) => index < 0)) {
    throw new Error("Old Credits is missing a Total Credit, Received Amount, or Remaining Credit column.");
  }
  const updatedCells = [...cells];
  updatedCells[indexes.remainingCredit] = calculateRemainingCredit(
    updatedCells[indexes.totalCredit],
    updatedCells[indexes.receivedAmount],
  );
  return updatedCells;
}

export function sumCreditSummary(rows) {
  return rows.reduce((totals, row) => {
    totals.oldCredit += creditAmount(row.cells?.[1], "Old Credit");
    totals.totalCredit += creditAmount(row.cells?.[3], "Total Credit");
    return totals;
  }, { oldCredit: 0, totalCredit: 0 });
}

export function sortCreditRowsByAmount(rows, amountIndex, direction = "desc") {
  if (amountIndex < 0) throw new Error("Credits is missing its Total Credit column.");
  if (!["asc", "desc"].includes(direction)) throw new Error("Credit sort direction must be asc or desc.");
  return [...rows].sort((left, right) => {
    const leftAmount = creditAmount(left.cells?.[amountIndex], "Credit balance");
    const rightAmount = creditAmount(right.cells?.[amountIndex], "Credit balance");
    const amountOrder = direction === "desc"
      ? rightAmount - leftAmount
      : leftAmount - rightAmount;
    return amountOrder
      || String(left.cells?.[0] ?? "").localeCompare(String(right.cells?.[0] ?? ""));
  });
}

function findCreditColumn(headers, candidates) {
  return headers.findIndex((header) => candidates.includes(normalizedCreditHeader(header)));
}

function normalizedCustomer(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

export function buildCreditsSummary({
  customerHeaders,
  customerRows,
  salesHeaders,
  salesRows,
  oldCreditHeaders,
  oldCreditRows,
}) {
  const customerIndex = findCreditColumn(customerHeaders, ["name", "customer", "customer name"]);
  const salesCustomerIndex = findCreditColumn(salesHeaders, ["customer", "customer name"]);
  const salesRemainingIndex = findCreditColumn(salesHeaders, ["remaining amount"]);
  const oldCreditCustomerIndex = findCreditColumn(oldCreditHeaders, ["customer", "customer name"]);
  const oldCreditRemainingIndex = findCreditColumn(oldCreditHeaders, ["remaining credit"]);
  if (customerIndex < 0) throw new Error("Customer Master is missing its customer name column.");
  if (salesRows.length && (salesCustomerIndex < 0 || salesRemainingIndex < 0)) {
    throw new Error("Sales is missing its Customer or Remaining Amount column.");
  }
  if (oldCreditRows.length && (oldCreditCustomerIndex < 0 || oldCreditRemainingIndex < 0)) {
    throw new Error("Old Credits is missing its Customer or Remaining Credit column.");
  }

  const sumByCustomer = (rows, customerColumn, amountColumn, sheetName) => {
    const totals = new Map();
    rows.forEach((row, index) => {
      const key = normalizedCustomer(row.cells?.[customerColumn]);
      if (!key) return;
      const amount = creditAmount(row.cells?.[amountColumn], `${sheetName} row ${index + 1} balance`);
      totals.set(key, (totals.get(key) ?? 0) + amount);
    });
    return totals;
  };
  const salesByCustomer = salesRows.length
    ? sumByCustomer(salesRows, salesCustomerIndex, salesRemainingIndex, "Sales")
    : new Map();
  const oldCreditByCustomer = oldCreditRows.length
    ? sumByCustomer(oldCreditRows, oldCreditCustomerIndex, oldCreditRemainingIndex, "Old Credits")
    : new Map();
  const seenCustomers = new Set();
  return customerRows.flatMap((row, index) => {
    const customer = String(row.cells?.[customerIndex] ?? "").trim().replace(/\s+/g, " ");
    const key = normalizedCustomer(customer);
    if (!key || seenCustomers.has(key)) return [];
    seenCustomers.add(key);
    const oldCredit = oldCreditByCustomer.get(key) ?? 0;
    const newCredit = salesByCustomer.get(key) ?? 0;
    const totalCredit = oldCredit + newCredit;
    return [{
      id: `customer-credit-${index}`,
      order: index,
      cells: [customer, oldCredit, newCredit, totalCredit, totalCredit > 0 ? "Active" : "Inactive"],
    }];
  });
}

export function buildCreditDetails({
  salesHeaders,
  salesRows,
  oldCreditHeaders,
  oldCreditRows,
}) {
  const salesIndexes = {
    customer: findCreditColumn(salesHeaders, ["customer", "customer name"]),
    saleId: findCreditColumn(salesHeaders, ["sale id"]),
    saleDate: findCreditColumn(salesHeaders, ["sale date", "date"]),
    product: findCreditColumn(salesHeaders, ["product", "product name"]),
    quantity: findCreditColumn(salesHeaders, ["quantity", "cases"]),
    total: findCreditColumn(salesHeaders, ["total", "total amount"]),
    paid: findCreditColumn(salesHeaders, ["paid amount"]),
    remaining: findCreditColumn(salesHeaders, ["remaining amount"]),
  };
  if (salesRows.length && ["customer", "saleDate", "product", "quantity", "total", "paid", "remaining"]
    .some((field) => salesIndexes[field] < 0)) {
    throw new Error("Sales is missing columns needed to show credit details.");
  }

  const oldCreditIndexes = {
    customer: findCreditColumn(oldCreditHeaders, ["customer", "customer name"]),
    total: findCreditColumn(oldCreditHeaders, ["total credit"]),
    paid: findCreditColumn(oldCreditHeaders, ["received amount"]),
    remaining: findCreditColumn(oldCreditHeaders, ["remaining credit"]),
  };
  if (oldCreditRows.length && Object.values(oldCreditIndexes).some((index) => index < 0)) {
    throw new Error("Old Credits is missing columns needed to show credit details.");
  }

  const detailsByCustomer = new Map();
  const detailsFor = (customerKey) => {
    if (!detailsByCustomer.has(customerKey)) {
      detailsByCustomer.set(customerKey, { sales: [], oldCredit: null });
    }
    return detailsByCustomer.get(customerKey);
  };
  const salesByCustomerAndId = new Map();
  salesRows.forEach((row, index) => {
    const cells = row.cells ?? [];
    const customerKey = normalizedCustomer(cells[salesIndexes.customer]);
    if (!customerKey) return;
    const saleId = String(cells[salesIndexes.saleId] ?? "").trim();
    const saleDate = String(cells[salesIndexes.saleDate] ?? "").trim();
    const normalizedDate = saleDateInputValue(saleDate) || normalizedCustomer(saleDate);
    const saleKey = saleId
      ? `${customerKey}\u0000${saleId.toLocaleLowerCase()}\u0000${normalizedDate}`
      : `${customerKey}\u0000row-${row.id ?? index}`;
    let sale = salesByCustomerAndId.get(saleKey);
    if (!sale) {
      sale = {
        customerKey,
        saleId,
        saleDate,
        products: new Map(),
        totalAmount: 0,
        paidAmount: 0,
        remainingAmount: 0,
      };
      salesByCustomerAndId.set(saleKey, sale);
    }

    const productName = String(cells[salesIndexes.product] ?? "").trim().replace(/\s+/g, " ");
    const productKey = normalizedCustomer(productName);
    if (productKey) {
      const product = sale.products.get(productKey) ?? { name: productName, quantity: 0 };
      product.quantity += creditAmount(cells[salesIndexes.quantity], `Sales row ${index + 1} quantity`);
      sale.products.set(productKey, product);
    }
    sale.totalAmount += creditAmount(cells[salesIndexes.total], `Sales row ${index + 1} total`);
    sale.paidAmount += creditAmount(cells[salesIndexes.paid], `Sales row ${index + 1} paid amount`);
    sale.remainingAmount += creditAmount(cells[salesIndexes.remaining], `Sales row ${index + 1} remaining amount`);
  });

  for (const sale of salesByCustomerAndId.values()) {
    if (Math.abs(sale.remainingAmount) <= 1e-9) continue;
    detailsFor(sale.customerKey).sales.push({
      saleId: sale.saleId,
      saleDate: sale.saleDate,
      products: [...sale.products.values()],
      totalAmount: sale.totalAmount,
      paidAmount: sale.paidAmount,
      remainingAmount: sale.remainingAmount,
    });
  }

  const oldCreditByCustomer = new Map();
  oldCreditRows.forEach((row, index) => {
    const cells = row.cells ?? [];
    const customerKey = normalizedCustomer(cells[oldCreditIndexes.customer]);
    if (!customerKey) return;
    const totals = oldCreditByCustomer.get(customerKey) ?? {
      totalAmount: 0,
      paidAmount: 0,
      remainingAmount: 0,
    };
    totals.totalAmount += creditAmount(cells[oldCreditIndexes.total], `Old Credits row ${index + 1} total`);
    totals.paidAmount += creditAmount(cells[oldCreditIndexes.paid], `Old Credits row ${index + 1} received amount`);
    totals.remainingAmount += creditAmount(cells[oldCreditIndexes.remaining], `Old Credits row ${index + 1} remaining credit`);
    oldCreditByCustomer.set(customerKey, totals);
  });

  for (const [customerKey, totals] of oldCreditByCustomer) {
    if (Math.abs(totals.remainingAmount) <= 1e-9) continue;
    detailsFor(customerKey).oldCredit = {
      saleId: "Old Credit",
      saleDate: "",
      products: [{ name: "Opening credit balance", quantity: null }],
      ...totals,
    };
  }

  for (const details of detailsByCustomer.values()) {
    details.sales.sort((left, right) => {
      const leftDate = saleDateInputValue(left.saleDate);
      const rightDate = saleDateInputValue(right.saleDate);
      if (!leftDate && rightDate) return 1;
      if (leftDate && !rightDate) return -1;
      return rightDate.localeCompare(leftDate);
    });
  }
  return detailsByCustomer;
}

function roundedCreditAmount(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function orderedCreditRows(rows) {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((left, right) =>
      Number(left.row.order ?? left.index) - Number(right.row.order ?? right.index),
    )
    .map(({ row }) => row);
}

export function buildCreditUpdatePlan({
  customer,
  amount: rawAmount,
  paymentChannel,
  salesHeaders,
  salesRows,
  oldCreditHeaders,
  oldCreditRows,
  history = [],
}) {
  const customerKey = normalizedCustomer(customer);
  if (!customerKey) throw new Error("Select a customer before updating credit.");
  const amount = roundedCreditAmount(creditAmount(rawAmount, "Posted amount"));
  if (!amount) throw new Error("Enter a non-zero amount to post.");
  if (amount > 0 && !["cash", "online"].includes(paymentChannel)) {
    throw new Error("Choose whether to record this payment as Cash or Online.");
  }

  const salesIndexes = {
    customer: findCreditColumn(salesHeaders, ["customer", "customer name"]),
    saleId: findCreditColumn(salesHeaders, ["sale id"]),
    saleDate: findCreditColumn(salesHeaders, ["sale date", "date"]),
    remaining: findCreditColumn(salesHeaders, ["remaining amount"]),
  };
  if (salesRows.length && ["customer", "saleDate", "remaining"]
    .some((field) => salesIndexes[field] < 0)) {
    throw new Error("Sales is missing columns needed to allocate a credit update.");
  }

  const oldCreditIndexes = {
    customer: findCreditColumn(oldCreditHeaders, ["customer", "customer name"]),
    remaining: findCreditColumn(oldCreditHeaders, ["remaining credit"]),
  };
  if (oldCreditRows.length && Object.values(oldCreditIndexes).some((index) => index < 0)) {
    throw new Error("Old Credits is missing columns needed to allocate a credit update.");
  }

  const customerSales = salesRows.filter((row) =>
    normalizedCustomer(row.cells?.[salesIndexes.customer]) === customerKey,
  );
  const customerOldCredits = oldCreditRows.filter((row) =>
    normalizedCustomer(row.cells?.[oldCreditIndexes.customer]) === customerKey,
  );
  const salesBalance = roundedCreditAmount(customerSales.reduce((sum, row) =>
    sum + creditAmount(row.cells?.[salesIndexes.remaining], "Sales remaining amount"), 0,
  ));
  const oldCreditBalance = roundedCreditAmount(customerOldCredits.reduce((sum, row) =>
    sum + creditAmount(row.cells?.[oldCreditIndexes.remaining], "Old Credit remaining amount"), 0,
  ));
  const currentBalance = roundedCreditAmount(salesBalance + oldCreditBalance);
  const plan = {
    customerKey,
    amount,
    salesBalance,
    oldCreditBalance,
    currentBalance,
    balanceAfter: roundedCreditAmount(currentBalance - amount),
    allocations: [],
    reversals: [],
  };

  if (amount < 0) {
    let amountToReverse = Math.abs(amount);
    const latestUpdates = history
      .filter((update) => update.amount > 0 && update.action === "payment" && Array.isArray(update.allocations))
      .sort((left, right) =>
        String(right.createdAt ?? "").localeCompare(String(left.createdAt ?? ""))
          || String(right.id ?? "").localeCompare(String(left.id ?? "")),
      );
    for (const update of latestUpdates) {
      const reversedAmounts = update.reversedAmounts ?? [];
      for (let index = update.allocations.length - 1; index >= 0 && amountToReverse > 1e-9; index--) {
        const allocation = update.allocations[index];
        const available = roundedCreditAmount(
          Number(allocation.amount) - Number(reversedAmounts[index] ?? 0),
        );
        if (available <= 1e-9) continue;
        const reversalAmount = roundedCreditAmount(Math.min(amountToReverse, available));
        plan.reversals.push({
          updateId: update.id,
          allocationIndex: index,
          amount: reversalAmount,
          allocation,
        });
        amountToReverse = roundedCreditAmount(amountToReverse - reversalAmount);
      }
      if (amountToReverse <= 1e-9) break;
    }
    if (amountToReverse > 1e-9) {
      const reversible = roundedCreditAmount(Math.abs(amount) - amountToReverse);
      throw new Error(`Only ${reversible.toLocaleString("en-IN")} can be reversed from prior Credit Updates.`);
    }
    plan.balanceAfter = roundedCreditAmount(currentBalance + Math.abs(amount));
    return plan;
  }

  if (amount > Math.max(currentBalance, 0) + 1e-9) {
    throw new Error(`Posted amount cannot exceed the current customer credit of ${Math.max(currentBalance, 0).toLocaleString("en-IN")}.`);
  }

  let amountToApply = amount;
  for (const row of orderedCreditRows(customerOldCredits)) {
    if (amountToApply <= 1e-9) break;
    const remaining = creditAmount(row.cells?.[oldCreditIndexes.remaining], "Old Credit remaining amount");
    if (remaining <= 1e-9) continue;
    const allocationAmount = roundedCreditAmount(Math.min(amountToApply, remaining));
    plan.allocations.push({
      sheetId: "old_credits",
      rowId: row.id,
      amount: allocationAmount,
      channel: "old_credit",
      saleId: "Old Credit",
      saleDate: "",
    });
    amountToApply = roundedCreditAmount(amountToApply - allocationAmount);
  }

  const salesGroups = new Map();
  customerSales.forEach((row, index) => {
    const cells = row.cells ?? [];
    const saleId = salesIndexes.saleId < 0 ? "" : String(cells[salesIndexes.saleId] ?? "").trim();
    const saleDate = String(cells[salesIndexes.saleDate] ?? "").trim();
    const normalizedDate = saleDateInputValue(saleDate) || normalizedCustomer(saleDate);
    const rowOrder = Number(row.order ?? index);
    const key = saleId
      ? `${saleId.toLocaleLowerCase()}\u0000${normalizedDate}`
      : `row-${row.id ?? index}`;
    let group = salesGroups.get(key);
    if (!group) {
      group = { saleId: saleId || `Sale ${index + 1}`, saleDate, balance: 0, order: rowOrder, rows: [] };
      salesGroups.set(key, group);
    }
    const remaining = creditAmount(cells[salesIndexes.remaining], "Sales remaining amount");
    group.balance = roundedCreditAmount(group.balance + remaining);
    group.order = Math.min(group.order, rowOrder);
    if (remaining > 1e-9) group.rows.push({ row, remaining, order: rowOrder });
  });
  const orderedSalesGroups = [...salesGroups.values()].sort((left, right) => {
    const leftDate = saleDateInputValue(left.saleDate);
    const rightDate = saleDateInputValue(right.saleDate);
    if (!leftDate && rightDate) return 1;
    if (leftDate && !rightDate) return -1;
    return leftDate.localeCompare(rightDate) || left.order - right.order;
  });
  for (const group of orderedSalesGroups) {
    if (amountToApply <= 1e-9) break;
    let groupAmount = roundedCreditAmount(Math.min(amountToApply, Math.max(group.balance, 0)));
    if (groupAmount <= 1e-9) continue;
    group.rows.sort((left, right) => left.order - right.order);
    for (const { row, remaining } of group.rows) {
      if (groupAmount <= 1e-9) break;
      const allocationAmount = roundedCreditAmount(Math.min(groupAmount, remaining));
      plan.allocations.push({
        sheetId: "sales",
        rowId: row.id,
        amount: allocationAmount,
        channel: paymentChannel,
        saleId: group.saleId,
        saleDate: group.saleDate,
      });
      groupAmount = roundedCreditAmount(groupAmount - allocationAmount);
      amountToApply = roundedCreditAmount(amountToApply - allocationAmount);
    }
  }
  if (amountToApply > 1e-9) {
    throw new Error("The available credit records do not cover the posted amount.");
  }
  return plan;
}
