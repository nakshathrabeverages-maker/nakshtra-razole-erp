import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCreditUpdatePlan,
  buildCreditDetails,
  buildCreditsSummary,
  calculateRemainingCredit,
  normalizeOldCreditsHeaders,
  sortCreditRowsByAmount,
  sumCreditSummary,
  validateOldCreditsCustomer,
  withCalculatedRemainingCredit,
} from "../src/credits.js";

const creditUpdateInputs = {
  customer: "Customer A",
  paymentChannel: "cash",
  salesHeaders: ["Sale ID", "Sale Date", "Customer", "Remaining Amount"],
  oldCreditHeaders: ["Customer", "Total Credit", "Received Amount", "Remaining Credit", "Remarks"],
};

test("sorts credit rows by Total Credit in either direction without mutating input", () => {
  const rows = [
    { cells: ["B", 200, 300, 500] },
    { cells: ["A", 500, 300, 800] },
    { cells: ["C", 100, 100, 200] },
  ];

  assert.deepEqual(sortCreditRowsByAmount(rows, 3, "desc").map((row) => row.cells[0]), ["A", "B", "C"]);
  assert.deepEqual(sortCreditRowsByAmount(rows, 3, "asc").map((row) => row.cells[0]), ["C", "B", "A"]);
  assert.deepEqual(rows.map((row) => row.cells[0]), ["B", "A", "C"]);
});

test("migrates only the five required credit columns and maps their existing values", () => {
  const migration = normalizeOldCreditsHeaders([
    "Customer Name",
    "Credit Amount",
    "Recived Amount",
    "Notes",
    "Remaining Credit",
  ]);

  assert.deepEqual(migration, {
    headers: ["Customer", "Total Credit", "Received Amount", "Remaining Credit", "Remarks"],
    sourceIndexes: [0, 1, 2, 4, 3],
    changed: true,
  });
  const normalizedAgain = normalizeOldCreditsHeaders(migration.headers);
  assert.deepEqual(normalizedAgain, {
    headers: migration.headers,
    sourceIndexes: [0, 1, 2, 3, 4],
    changed: false,
  });
});

test("calculates Remaining Credit as Total Credit minus Received Amount", () => {
  assert.equal(calculateRemainingCredit("1,250", "300"), 950);
  assert.deepEqual(
    withCalculatedRemainingCredit(["Customer A", "1,250", "300", "stale"], {
      totalCredit: 1,
      receivedAmount: 2,
      remainingCredit: 3,
    }),
    ["Customer A", "1,250", "300", 950],
  );
});

test("rejects invalid credit amounts instead of silently calculating a balance", () => {
  assert.throws(() => calculateRemainingCredit("unknown", "5"), /Total Credit must be a valid number/);
  assert.throws(() => calculateRemainingCredit("100", "unknown"), /Received Amount must be a valid number/);
});

test("requires Old Credits customers to exist in Customer Master", () => {
  assert.doesNotThrow(() => validateOldCreditsCustomer("  customer   a ", ["Customer A"]));
  assert.throws(() => validateOldCreditsCustomer("", ["Customer A"]), /Select a Customer/);
  assert.throws(
    () => validateOldCreditsCustomer("New Customer", ["Customer A"]),
    /must exist in Customer Master/,
  );
});

test("builds customer credits from old balances and all matching sales balances", () => {
  const rows = buildCreditsSummary({
    customerHeaders: ["Customer Name"],
    customerRows: [
      { cells: ["Customer A"] },
      { cells: ["Customer B"] },
      { cells: ["Customer C"] },
    ],
    salesHeaders: ["Customer", "Remaining Amount"],
    salesRows: [
      { cells: ["customer a", "100"] },
      { cells: ["Customer A", "50"] },
      { cells: ["Customer B", "-10"] },
      { cells: ["Not in master", "900"] },
    ],
    oldCreditHeaders: ["Customer", "Total Credit", "Received Amount", "Remaining Credit", "Remarks"],
    oldCreditRows: [
      { cells: ["Customer A", "40", "10", "30", ""] },
      { cells: ["Customer B", "10", "0", "10", ""] },
    ],
  });

  assert.deepEqual(rows.map(({ cells }) => cells), [
    ["Customer A", 30, 150, 180, "Active"],
    ["Customer B", 10, -10, 0, "Inactive"],
    ["Customer C", 0, 0, 0, "Inactive"],
  ]);
});

test("sums Old Credit and Total Credit across all customers regardless of status", () => {
  assert.deepEqual(sumCreditSummary([
    { cells: ["Customer A", 30, 50, 80, "Active"] },
    { cells: ["Customer B", 20, -20, 0, "Inactive"] },
  ]), {
    oldCredit: 50,
    totalCredit: 80,
  });
});

test("groups outstanding sales by Sale ID and adds one combined old-credit detail", () => {
  const detailsByCustomer = buildCreditDetails({
    salesHeaders: [
      "Sale ID",
      "Sale Date",
      "Customer",
      "Product",
      "Quantity",
      "Total",
      "Paid Amount",
      "Remaining Amount",
    ],
    salesRows: [
      { cells: ["SALE-1", "2026-12-01", "Customer A", "Product A", "2", "200", "100", "100"] },
      { cells: ["SALE-1", "2026-12-01", "Customer A", "Product B", "20", "80", "80", "0"] },
      { cells: ["SALE-2", "2026-12-02", "customer a", "Product C", "1", "40", "50", "-10"] },
      { cells: ["SALE-3", "2026-12-03", "Customer B", "Product D", "1", "25", "25", "0"] },
    ],
    oldCreditHeaders: ["Customer", "Total Credit", "Received Amount", "Remaining Credit"],
    oldCreditRows: [
      { cells: ["Customer A", "50", "20", "30"] },
      { cells: ["customer a", "100", "50", "50"] },
      { cells: ["Customer B", "25", "25", "0"] },
    ],
  });

  assert.deepEqual(detailsByCustomer.get("customer a"), {
    sales: [
      {
        saleId: "SALE-2",
        saleDate: "2026-12-02",
        products: [{ name: "Product C", quantity: 1 }],
        totalAmount: 40,
        paidAmount: 50,
        remainingAmount: -10,
      },
      {
        saleId: "SALE-1",
        saleDate: "2026-12-01",
        products: [
          { name: "Product A", quantity: 2 },
          { name: "Product B", quantity: 20 },
        ],
        totalAmount: 280,
        paidAmount: 180,
        remainingAmount: 100,
      },
    ],
    oldCredit: {
      saleId: "Old Credit",
      saleDate: "",
      products: [{ name: "Opening credit balance", quantity: null }],
      totalAmount: 150,
      paidAmount: 70,
      remainingAmount: 80,
    },
  });
  assert.equal(detailsByCustomer.get("customer b"), undefined);
});

test("allocates payments to Old Credit first, then splits across the oldest sale rows", () => {
  const plan = buildCreditUpdatePlan({
    ...creditUpdateInputs,
    amount: 25,
    oldCreditRows: [
      { id: "old-1", order: 0, cells: ["Customer A", 10, 0, 10, ""] },
      { id: "old-2", order: 1, cells: ["Customer A", 5, 0, 5, ""] },
    ],
    salesRows: [
      { id: "feb", order: 2, cells: ["SALE-FEB", "2026-02-01", "Customer A", 30] },
      { id: "jan-1", order: 0, cells: ["SALE-JAN", "2026-01-01", "Customer A", 6] },
      { id: "jan-2", order: 1, cells: ["SALE-JAN", "2026-01-01", "Customer A", 10] },
    ],
  });

  assert.deepEqual(plan.allocations, [
    { sheetId: "old_credits", rowId: "old-1", amount: 10, channel: "old_credit", saleId: "Old Credit", saleDate: "" },
    { sheetId: "old_credits", rowId: "old-2", amount: 5, channel: "old_credit", saleId: "Old Credit", saleDate: "" },
    { sheetId: "sales", rowId: "jan-1", amount: 6, channel: "cash", saleId: "SALE-JAN", saleDate: "2026-01-01" },
    { sheetId: "sales", rowId: "jan-2", amount: 4, channel: "cash", saleId: "SALE-JAN", saleDate: "2026-01-01" },
  ]);
  assert.equal(plan.currentBalance, 61);
  assert.equal(plan.balanceAfter, 36);
});

test("blocks a payment above the customer's current credit", () => {
  assert.throws(() => buildCreditUpdatePlan({
    ...creditUpdateInputs,
    amount: 11,
    oldCreditRows: [{ id: "old-1", cells: ["Customer A", 10, 0, 10, ""] }],
    salesRows: [],
  }), /cannot exceed the current customer credit of 10/);
});

test("reverses the newest payment allocations first and rejects excess reversals", () => {
  const history = [
    {
      id: "update-old",
      action: "payment",
      amount: 15,
      createdAt: "2026-01-01T10:00:00.000Z",
      allocations: [
        { sheetId: "old_credits", rowId: "old-1", amount: 10, channel: "old_credit" },
        { sheetId: "sales", rowId: "sale-1", amount: 5, channel: "online" },
      ],
      reversedAmounts: [0, 2],
    },
    {
      id: "update-new",
      action: "payment",
      amount: 7,
      createdAt: "2026-01-02T10:00:00.000Z",
      allocations: [
        { sheetId: "sales", rowId: "sale-2", amount: 7, channel: "cash" },
      ],
      reversedAmounts: [0],
    },
  ];
  const plan = buildCreditUpdatePlan({
    ...creditUpdateInputs,
    amount: -8,
    history,
    salesRows: [],
    oldCreditRows: [],
  });

  assert.deepEqual(plan.reversals.map(({ updateId, allocationIndex, amount }) =>
    ({ updateId, allocationIndex, amount }),
  ), [
    { updateId: "update-new", allocationIndex: 0, amount: 7 },
    { updateId: "update-old", allocationIndex: 1, amount: 1 },
  ]);
  assert.throws(() => buildCreditUpdatePlan({
    ...creditUpdateInputs,
    amount: -21,
    history,
    salesRows: [],
    oldCreditRows: [],
  }), /Only 20 can be reversed/);
});
