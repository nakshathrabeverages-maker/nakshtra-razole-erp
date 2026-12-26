import assert from "node:assert/strict";
import test from "node:test";
import {
  buildStaffExpenseRecord,
  calculateStaffPayroll,
  daysInStaffMonth,
  payrollExpenseRowId,
  summarizeStaffPayroll,
  sumStaffPayments,
} from "../src/staff.js";

test("uses the selected month's calendar days including leap years", () => {
  assert.equal(daysInStaffMonth("2026-12"), 31);
  assert.equal(daysInStaffMonth("2028-02"), 29);
  assert.throws(() => daysInStaffMonth("2026-13"), /valid payroll month/);
});

test("calculates wage deductions with half days and a chosen divisor", () => {
  const payroll = calculateStaffPayroll({
    type: "Wage",
    monthlySalary: "15,000",
    attendance: { 1: "P", 2: "A", 3: "H" },
    daysInMonth: 31,
    divisor: 30,
    paidAmount: 1000,
  });

  assert.equal(payroll.presentDays, 1.5);
  assert.equal(payroll.absentDays, 1.5);
  assert.equal(payroll.perDaySalary, 500);
  assert.equal(payroll.deduction, 750);
  assert.equal(payroll.projectedSalary, 14250);
  assert.equal(payroll.balanceDue, 13250);
});

test("keeps full per-day precision until the deduction is rounded", () => {
  const payroll = calculateStaffPayroll({
    type: "Wage",
    monthlySalary: 15000,
    attendance: { 1: "A" },
    daysInMonth: 31,
    divisor: 31,
  });

  assert.equal(payroll.deduction, 483.87);
  assert.equal(payroll.projectedSalary, 14516.13);
});

test("fixed salary ignores attendance; blank type or salary needs setup", () => {
  const fixed = calculateStaffPayroll({
    type: "Fixed",
    monthlySalary: 25000,
    attendance: { 1: "A", 2: "H" },
    daysInMonth: 31,
    divisor: 31,
  });
  assert.equal(fixed.deduction, 0);
  assert.equal(fixed.projectedSalary, 25000);

  const incomplete = calculateStaffPayroll({
    type: "",
    monthlySalary: "",
    daysInMonth: 31,
    divisor: 31,
  });
  assert.equal(incomplete.ready, false);
  assert.equal(incomplete.projectedSalary, null);
  assert.equal(incomplete.missing.length, 2);
});

test("summarizes only complete payrolls while retaining all recorded payments", () => {
  const ready = calculateStaffPayroll({
    type: "Fixed",
    monthlySalary: 10000,
    daysInMonth: 30,
    divisor: 30,
    paidAmount: 2000,
  });
  const incomplete = calculateStaffPayroll({
    type: "",
    monthlySalary: "",
    daysInMonth: 30,
    divisor: 30,
    paidAmount: 500,
  });

  assert.deepEqual(summarizeStaffPayroll([ready, incomplete]), {
    monthlySalary: 10000,
    deduction: 0,
    projectedSalary: 10000,
    paidAmount: 2500,
    balanceDue: 8000,
    incompleteCount: 1,
  });
  assert.equal(sumStaffPayments([{ amount: 1250.5 }, { amount: "749.5" }]), 2000);
  assert.throws(() => sumStaffPayments([{ amount: "not a number" }]), /valid amount/);
});

test("rejects a zero divisor for wage calculations", () => {
  assert.throws(() => calculateStaffPayroll({
    type: "Wage",
    monthlySalary: 10000,
    daysInMonth: 30,
    divisor: 0,
  }), /divisor must be greater than zero/);
});

test("rejects attendance values that do not fit the selected month", () => {
  assert.throws(() => calculateStaffPayroll({
    type: "Fixed",
    monthlySalary: 10000,
    attendance: { 29: "P" },
    daysInMonth: 28,
    divisor: 28,
  }), /invalid day/);
  assert.throws(() => calculateStaffPayroll({
    type: "Wage",
    monthlySalary: 10000,
    attendance: { 1: "Leave" },
    daysInMonth: 30,
    divisor: 30,
  }), /must be P, A, or H/);
});

test("updates one monthly Salary expense with the cumulative payment total", () => {
  const headers = ["Expense Date *", "Type *", "Subtype", "Vendor", "Amount *", "Remarks", "Update_date"];
  const indexes = { date: 0, type: 1, subtype: 2, vendor: 3, amount: 4, remarks: 5, updated: 6 };
  const payments = [
    { id: "first", date: "2026-12-02", amount: 1000, method: "Cash" },
    { id: "second", date: "2026-12-18", amount: 2500, method: "Online" },
  ];
  const expense = buildStaffExpenseRecord({
    month: "2026-12",
    employeeId: "employee-1",
    employeeName: "Employee One",
    payments,
    headers,
    indexes,
  });

  assert.equal(expense.id, payrollExpenseRowId("2026-12", "employee-1"));
  assert.equal(expense.sourcePayrollId, expense.id);
  assert.deepEqual(expense.cells.slice(0, 6), [
    "2026-12-18",
    "Salary",
    "Payroll",
    "Employee One",
    3500,
    "Salary 2026-12 · 2 payments · Cash, Online",
  ]);
  assert.throws(() => payrollExpenseRowId("2026-12", "bad/id"), /valid employee ID/);
});
