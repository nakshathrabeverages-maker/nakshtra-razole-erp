import assert from "node:assert/strict";
import test from "node:test";
import {
  buildSalesInvoices,
  filterSalesInvoices,
  formatInvoiceDate,
  formatInvoiceNumber,
} from "../src/invoice.js";

const headers = [
  "Sale Date *",
  "Sale ID",
  "Product Name",
  "Customer Name",
  "Quantity",
  "Price per Case",
  "Total",
  "Cash",
  "Online",
  "Paid Amount",
  "Remaining Amount",
];

test("groups sale lines into customer invoices and orders newest dates first", () => {
  const invoices = buildSalesInvoices(headers, [
    { cells: ["2026-12-22", "SALE-22", "Lavin 500 ml", "Customer A", "2", "110", "220", "100", "0", "100", "120"] },
    { cells: ["2026-12-23", "SALE-23", "Blue 500 ml", "Customer B", "3", "120", "360", "0", "120", "120", "240"] },
    { cells: ["22/12/2026", "SALE-22", "Iceberg 500 ml", "Customer A", "1", "120", "120", "0", "0", "0", "120"] },
  ]);

  assert.deepEqual(invoices.map((invoice) => invoice.saleId), ["SALE-23", "SALE-22"]);
  assert.deepEqual(invoices[1].items.map((item) => item.product), ["Lavin 500 ml", "Iceberg 500 ml"]);
  assert.equal(invoices[1].total, 340);
  assert.equal(invoices[1].paid, 100);
  assert.equal(invoices[1].remaining, 240);
});

test("tracks invoice rows and whether every row has already been issued", () => {
  const invoice = buildSalesInvoices(headers, [
    { id: "row-1", invoiceLocked: true, cells: ["2026-12-22", "SALE-22", "Lavin 500 ml", "Customer A", "2", "110", "220", "100", "0", "100", "120"] },
    { id: "row-2", invoiceLocked: true, cells: ["2026-12-22", "SALE-22", "Iceberg 500 ml", "Customer A", "1", "120", "120", "0", "0", "0", "120"] },
  ])[0];

  assert.deepEqual(invoice.rowIds, ["row-1", "row-2"]);
  assert.equal(invoice.sourceRows.length, 2);
  assert.equal(invoice.locked, true);
});

test("rejects inconsistent grouped sales instead of printing a mixed invoice", () => {
  assert.throws(
    () => buildSalesInvoices(headers, [
      { cells: ["2026-12-22", "SALE-22", "Lavin 500 ml", "Customer A", "2", "110", "220", "0", "0", "0", "220"] },
      { cells: ["2026-12-22", "SALE-22", "Iceberg 500 ml", "Customer B", "1", "120", "120", "0", "0", "0", "120"] },
    ]),
    /different dates or customers/,
  );
});

test("formats invoice dates without timezone shifts", () => {
  assert.equal(formatInvoiceDate("2026-12-23"), "23/12/2026");
  assert.equal(formatInvoiceDate("23/12/2026"), "23/12/2026");
});

test("decodes generated Sale IDs for readable invoice numbers", () => {
  assert.equal(formatInvoiceNumber("SALE-20261223-customer%20a"), "SALE-20261223-customer a");
  assert.equal(formatInvoiceNumber("SALE-%invalid"), "SALE-%invalid");
});

test("filters the invoice picker by selected sale date and search text", () => {
  const invoices = buildSalesInvoices(headers, [
    { cells: ["2026-12-22", "SALE-22", "Lavin 500 ml", "Customer A", "2", "110", "220", "0", "0", "0", "220"] },
    { cells: ["2026-12-23", "SALE-23", "Blue 500 ml", "Customer B", "3", "120", "360", "0", "0", "0", "360"] },
  ]);

  assert.deepEqual(
    filterSalesInvoices(invoices, { date: "2026-12-22" }).map((invoice) => invoice.saleId),
    ["SALE-22"],
  );
  assert.deepEqual(
    filterSalesInvoices(invoices, { search: "blue", date: "2026-12-23" }).map((invoice) => invoice.saleId),
    ["SALE-23"],
  );
  assert.equal(filterSalesInvoices(invoices).length, 2);
});
