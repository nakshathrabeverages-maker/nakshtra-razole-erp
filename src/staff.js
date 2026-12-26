export const STAFF_TYPES = ["Fixed", "Wage"];
export const STAFF_ATTENDANCE_CODES = ["P", "A", "H"];

export function daysInStaffMonth(month) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(month ?? ""));
  if (!match) throw new Error("Choose a valid payroll month.");
  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  if (monthNumber < 1 || monthNumber > 12) throw new Error("Choose a valid payroll month.");
  return new Date(year, monthNumber, 0).getDate();
}

export function sumStaffPayments(payments = []) {
  if (!Array.isArray(payments)) throw new Error("Payroll payment history must be a list.");
  return roundMoney(payments.reduce((total, payment) => {
    const amount = parseOptionalNonNegativeNumber(payment.amount);
    if (amount === null || amount <= 0) throw new Error("Payroll payments must have a valid amount greater than zero.");
    return total + amount;
  }, 0));
}

export function payrollExpenseRowId(month, employeeId) {
  daysInStaffMonth(month);
  if (!String(employeeId ?? "").trim() || String(employeeId).includes("/")) {
    throw new Error("A valid employee ID is required for the payroll expense.");
  }
  return `payroll-${month}-${employeeId}`;
}

export function buildStaffExpenseRecord({
  month,
  employeeId,
  employeeName,
  payments,
  headers,
  indexes,
}) {
  if (!payments.length) throw new Error("A payroll expense requires at least one payment.");
  const payrollId = payrollExpenseRowId(month, employeeId);
  for (const field of ["date", "type", "vendor", "amount", "remarks"]) {
    if (!Number.isInteger(indexes[field]) || indexes[field] < 0 || indexes[field] >= headers.length) {
      throw new Error(`Expenses is missing the payroll ${field} column.`);
    }
  }
  const latestPayment = [...payments].sort((left, right) =>
    String(right.date ?? "").localeCompare(String(left.date ?? "")),
  )[0];
  const expenseDate = latestPayment.date;
  const paymentMethods = [...new Set(payments.map((payment) => payment.method).filter(Boolean))].join(", ");
  const cells = headers.map(() => "");
  cells[indexes.date] = expenseDate;
  cells[indexes.type] = "Salary";
  if (Number.isInteger(indexes.subtype) && indexes.subtype >= 0 && indexes.subtype < headers.length) {
    cells[indexes.subtype] = "Payroll";
  }
  cells[indexes.vendor] = employeeName;
  cells[indexes.amount] = sumStaffPayments(payments);
  cells[indexes.remarks] = `Salary ${month} · ${payments.length} payment${payments.length === 1 ? "" : "s"}${paymentMethods ? ` · ${paymentMethods}` : ""}`;
  if (Number.isInteger(indexes.updated) && indexes.updated >= 0 && indexes.updated < headers.length) {
    cells[indexes.updated] = new Date().toISOString();
  }
  return {
    id: payrollId,
    cells,
    order: Date.parse(`${expenseDate}T12:00:00`) || Date.now(),
    updatedAt: new Date().toISOString(),
    sourcePayrollId: payrollId,
    sourcePayrollMonth: month,
    sourcePayrollEmployeeId: employeeId,
  };
}

export function calculateStaffPayroll({
  type,
  monthlySalary,
  attendance = {},
  daysInMonth,
  divisor,
  paidAmount = 0,
}) {
  const attendanceCounts = countAttendance(attendance, daysInMonth);
  const presentDays = 0.5 * attendanceCounts.H + attendanceCounts.P;
  const absentDays = 0.5 * attendanceCounts.H + attendanceCounts.A;
  const parsedSalary = parseOptionalNonNegativeNumber(monthlySalary);
  const parsedPaid = parseOptionalNonNegativeNumber(paidAmount);
  if (parsedPaid === null) throw new Error("Paid payroll amount must be a valid non-negative number.");
  const missing = [];

  if (!STAFF_TYPES.includes(type)) missing.push("Choose Fixed or Wage");
  if (parsedSalary === null) missing.push("Enter a monthly salary");
  if (type === "Wage" && (!Number.isFinite(Number(divisor)) || Number(divisor) <= 0)) {
    throw new Error("The per-day divisor must be greater than zero.");
  }

  const ready = missing.length === 0;
  const perDaySalary = ready && type === "Wage" ? parsedSalary / Number(divisor) : null;
  const deduction = ready && type === "Wage" ? roundMoney(absentDays * perDaySalary) : ready ? 0 : null;
  const projectedSalary = ready ? roundMoney(parsedSalary - deduction) : null;

  return {
    ready,
    missing,
    presentDays,
    absentDays,
    monthlySalary: parsedSalary,
    perDaySalary,
    deduction,
    projectedSalary,
    paidAmount: parsedPaid,
    balanceDue: ready ? roundMoney(Math.max(0, projectedSalary - parsedPaid)) : null,
    overpaidAmount: ready ? roundMoney(Math.max(0, parsedPaid - projectedSalary)) : null,
  };
}

export function summarizeStaffPayroll(payrolls) {
  return payrolls.reduce((totals, payroll) => {
    totals.paidAmount += payroll.paidAmount;
    if (payroll.ready) {
      totals.monthlySalary += payroll.monthlySalary;
      totals.deduction += payroll.deduction;
      totals.projectedSalary += payroll.projectedSalary;
      totals.balanceDue += payroll.balanceDue;
    } else {
      totals.incompleteCount += 1;
    }
    return totals;
  }, {
    monthlySalary: 0,
    deduction: 0,
    projectedSalary: 0,
    paidAmount: 0,
    balanceDue: 0,
    incompleteCount: 0,
  });
}

function countAttendance(attendance, daysInMonth) {
  const counts = { P: 0, A: 0, H: 0 };
  for (const [day, value] of Object.entries(attendance ?? {})) {
    const dayNumber = Number(day);
    if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > daysInMonth) {
      throw new Error(`Attendance contains an invalid day for this month: ${day}.`);
    }
    if (!STAFF_ATTENDANCE_CODES.includes(value)) {
      throw new Error(`Attendance for day ${day} must be P, A, or H.`);
    }
    counts[value]++;
  }
  return counts;
}

function parseOptionalNonNegativeNumber(value) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const number = Number(String(value).replace(/[,\s₹]/g, "").trim());
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function roundMoney(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
