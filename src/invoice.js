import { saleDateInputValue } from "./sales.js";

function normalizedHeader(value) {
  return String(value ?? "").toLowerCase().replace(/[*_]/g, " ").replace(/\s+/g, " ").trim();
}

function columnIndex(headers, names) {
  return headers.findIndex((header) => names.includes(normalizedHeader(header)));
}

function numberValue(value, label, rowNumber) {
  const text = String(value ?? "").replace(/,/g, "").trim();
  if (!text) return 0;
  const number = Number(text);
  if (!Number.isFinite(number)) {
    throw new Error(`Sales row ${rowNumber} has an invalid ${label}.`);
  }
  return number;
}

export function buildSalesInvoices(headers, rows) {
  const indexes = {
    date: columnIndex(headers, ["sale date", "date"]),
    saleId: columnIndex(headers, ["sale id"]),
    customer: columnIndex(headers, ["customer name", "customer"]),
    product: columnIndex(headers, ["product name", "product"]),
    quantity: columnIndex(headers, ["quantity", "cases"]),
    price: columnIndex(headers, ["price per case", "unit price"]),
    total: columnIndex(headers, ["total", "total amount", "sale amount"]),
    paid: columnIndex(headers, ["paid amount"]),
    cash: columnIndex(headers, ["cash"]),
    online: columnIndex(headers, ["online"]),
    remaining: columnIndex(headers, ["remaining amount"]),
  };
  const required = ["date", "saleId", "customer", "product", "quantity", "price", "total"];
  const missing = required.filter((key) => indexes[key] < 0);
  if (missing.length) {
    const labels = {
      date: "Sale Date",
      saleId: "Sale ID",
      customer: "Customer Name",
      product: "Product",
      quantity: "Quantity",
      price: "Price per Case",
      total: "Total",
    };
    throw new Error(`Sales register is missing invoice columns: ${missing.map((key) => labels[key]).join(", ")}.`);
  }

  const invoices = new Map();
  rows.forEach((row, rowIndex) => {
    const cells = row.cells ?? [];
    if (!cells.some((value) => String(value ?? "").trim())) return;

    const rowNumber = rowIndex + 1;
    const saleId = String(cells[indexes.saleId] ?? "").trim();
    const rawDate = String(cells[indexes.date] ?? "").trim();
    const customer = String(cells[indexes.customer] ?? "").trim();
    const product = String(cells[indexes.product] ?? "").trim();
    if (!saleId || !rawDate || !customer || !product) {
      throw new Error(`Sales row ${rowNumber} is missing its Sale ID, date, customer, or product.`);
    }

    const date = saleDateInputValue(rawDate);
    const dateKey = date || rawDate;
    const customerKey = customer.normalize("NFC").replace(/\s+/g, " ").toLowerCase();
    let invoice = invoices.get(saleId);
    if (!invoice) {
      invoice = {
        saleId,
        saleDate: rawDate,
        dateKey,
        sortDate: date,
        customer,
        customerKey,
        items: [],
        total: 0,
        paid: 0,
        remaining: 0,
        rowIds: [],
        sourceRows: [],
        locked: true,
        firstRow: rowIndex,
      };
      invoices.set(saleId, invoice);
    } else if (invoice.dateKey !== dateKey || invoice.customerKey !== customerKey) {
      throw new Error(`Sales rows with Sale ID ${saleId} have different dates or customers.`);
    }

    const quantity = numberValue(cells[indexes.quantity], "quantity", rowNumber);
    const pricePerCase = numberValue(cells[indexes.price], "price per case", rowNumber);
    const total = numberValue(cells[indexes.total], "total", rowNumber);
    const paid = indexes.paid >= 0
      ? numberValue(cells[indexes.paid], "paid amount", rowNumber)
      : numberValue(cells[indexes.cash], "cash amount", rowNumber)
        + numberValue(cells[indexes.online], "online amount", rowNumber);
    const remaining = indexes.remaining >= 0
      ? numberValue(cells[indexes.remaining], "remaining amount", rowNumber)
      : total - paid;

    invoice.items.push({ product, quantity, pricePerCase, total });
    invoice.total += total;
    invoice.paid += paid;
    invoice.remaining += remaining;
    if (row.id) invoice.rowIds.push(row.id);
    invoice.sourceRows.push({ id: row.id, cells: [...cells] });
    invoice.locked = invoice.locked && row.invoiceLocked === true;
  });

  return [...invoices.values()].sort((left, right) => {
    if (!left.sortDate && right.sortDate) return 1;
    if (left.sortDate && !right.sortDate) return -1;
    return right.sortDate.localeCompare(left.sortDate) || left.firstRow - right.firstRow;
  });
}

export function formatInvoiceDate(value) {
  const date = saleDateInputValue(value);
  if (!date) return String(value ?? "");
  const [year, month, day] = date.split("-");
  return `${day}/${month}/${year}`;
}

export function formatInvoiceNumber(value) {
  const saleId = String(value ?? "");
  try {
    return decodeURIComponent(saleId);
  } catch {
    return saleId;
  }
}

export function filterSalesInvoices(invoices, { date = "", search = "" } = {}) {
  const query = search.trim().toLowerCase();
  return invoices.filter((invoice) => {
    if (date && saleDateInputValue(invoice.saleDate) !== date) return false;
    if (!query) return true;
    return [invoice.saleId, invoice.customer, invoice.saleDate, ...invoice.items.map((item) => item.product)]
      .some((value) => String(value).toLowerCase().includes(query));
  });
}
