function amountValue(value) {
  const parsed = Number(String(value ?? "").replace(/,/g, "").trim());
  return Number.isFinite(parsed) ? parsed : 0;
}

export function calculateTransportStatus(transportAmount, paidAmount) {
  if (!String(transportAmount ?? "").trim()) return "Pending";
  return amountValue(paidAmount) >= amountValue(transportAmount) ? "Done" : "Pending";
}

export function transportExpenseAmount(paidAmount) {
  const amount = amountValue(paidAmount);
  return amount > 0 ? amount : 0;
}

export function transportLoadingExpenseAmount(loadingCharge, loadingPaidAmount) {
  if (amountValue(loadingCharge) <= 0) return null;
  return Math.max(0, amountValue(loadingPaidAmount));
}

export function transportIsLinkedToSale(sourceSaleId, rowSaleId, saleId) {
  return sourceSaleId === saleId || String(rowSaleId ?? "").trim() === saleId;
}

export function sequentialTransportSerials(rows) {
  return rows
    .map((row, index) => ({
      id: row.id,
      order: Number(row.order) || 0,
      index,
    }))
    .sort((left, right) => left.order - right.order || left.index - right.index)
    .map(({ id }, index) => ({ id, serial: index + 1 }));
}
