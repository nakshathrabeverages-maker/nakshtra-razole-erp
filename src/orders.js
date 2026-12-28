function parseAmount(value, label) {
  const text = String(value ?? "").trim().replace(/,/g, "");
  const amount = Number(text);
  if (!text || !Number.isFinite(amount)) throw new Error(`${label} must be a valid number.`);
  return amount;
}

function roundCurrency(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function validateOrderLines(lines) {
  if (!Array.isArray(lines) || !lines.length) throw new Error("Add at least one product to the order.");
  return lines.map((line, index) => {
    const product = String(line.product ?? "").trim();
    if (!product) throw new Error(`Choose a product for order line ${index + 1}.`);
    const quantity = parseAmount(line.quantity, `Quantity on order line ${index + 1}`);
    const pricePerCase = parseAmount(line.pricePerCase, `Price per case on order line ${index + 1}`);
    if (quantity <= 0) throw new Error(`Quantity on order line ${index + 1} must be greater than zero.`);
    if (pricePerCase < 0) throw new Error(`Price per case on order line ${index + 1} cannot be negative.`);
    return { product, quantity, pricePerCase };
  });
}

export function filterOrdersByDate(orders, field, from = "", to = "") {
  if (!Array.isArray(orders)) throw new Error("Orders must be a list.");
  if (!["orderDate", "deliveryDate"].includes(field)) {
    throw new Error("Choose Order date or Delivery date to filter orders.");
  }
  const start = String(from ?? "").trim();
  const end = String(to ?? "").trim();
  if (start && end && start > end) throw new Error("From date must be on or before To date.");
  if (!start && !end) return [...orders];
  return orders.filter((order) => {
    const date = String(order?.[field] ?? "").trim();
    return date !== "" && (!start || date >= start) && (!end || date <= end);
  });
}

function allocateAmountByLine(amount, lineTotals) {
  const cents = Math.round(amount * 100);
  const total = lineTotals.reduce((sum, lineTotal) => sum + lineTotal, 0);
  if (!lineTotals.length) return [];
  if (total <= 0) return lineTotals.map((_, index) => index === 0 ? roundCurrency(cents / 100) : 0);

  let allocatedCents = 0;
  return lineTotals.map((lineTotal, index) => {
    const allocation = index === lineTotals.length - 1
      ? cents - allocatedCents
      : Math.round(cents * lineTotal / total);
    allocatedCents += allocation;
    return roundCurrency(allocation / 100);
  });
}

export function allocateOrderPayments(lines, cash, online) {
  const normalizedLines = validateOrderLines(lines);
  const cashAmount = parseAmount(cash, "Cash");
  const onlineAmount = parseAmount(online, "Online");
  if (cashAmount < 0 || onlineAmount < 0) throw new Error("Cash and Online payments cannot be negative.");
  const lineTotals = normalizedLines.map((line) => roundCurrency(line.quantity * line.pricePerCase));
  const cashByLine = allocateAmountByLine(cashAmount, lineTotals);
  const onlineByLine = allocateAmountByLine(onlineAmount, lineTotals);
  return normalizedLines.map((line, index) => ({
    ...line,
    cash: cashByLine[index],
    online: onlineByLine[index],
  }));
}
