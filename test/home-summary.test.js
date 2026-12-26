import assert from "node:assert/strict";
import test from "node:test";
import { buildHomeSummary, homeSummaryPermissions, localBusinessDate } from "../src/home-summary.js";

const inputs = {
  sales: {
    headers: ["Sale Date", "Product", "Quantity", "Remaining Amount"],
    rows: [
      { cells: ["2026-12-01", "500 ml", "12", "100"] },
      { cells: ["2026-12-25", "20 L Can", "4", "250"] },
      { cells: ["2026-11-30", "500 ml", "90", "50"] },
      { cells: ["2026-12-26", "500 ml", "30", "75"] },
    ],
  },
  production: {
    headers: ["Production Date", "Product Name", "Quantity"],
    rows: [
      { cells: ["2026-12-02", "500 ml", "20"] },
      { cells: ["25/12/2026", "20 L Can", "3"] },
      { cells: ["2026-11-30", "500 ml", "40"] },
    ],
  },
  oldCredits: {
    headers: ["Customer", "Remaining Credit"],
    rows: [
      { cells: ["Acme", "500"] },
      { cells: ["Northwind", "250"] },
    ],
  },
  currentDate: "2026-12-25",
};

test("summarizes current-month cases and all-time outstanding credits", () => {
  assert.deepEqual(buildHomeSummary(inputs), {
    currentDate: "2026-12-25",
    casesSold: 12,
    casesProduced: 23,
    outstandingCredits: 1225,
  });
});

test("returns zero case totals when a register has no rows yet", () => {
  const summary = buildHomeSummary({
    ...inputs,
    sales: { headers: [], rows: [] },
    production: { headers: [], rows: [] },
  });
  assert.equal(summary.casesSold, 0);
  assert.equal(summary.casesProduced, 0);
});

test("uses the Asia/Kolkata calendar date for the home summary", () => {
  assert.equal(localBusinessDate(new Date("2026-12-25T19:00:00.000Z")), "2026-12-26");
});

test("shows home metrics only when their source registers are readable", () => {
  assert.deepEqual(homeSummaryPermissions({
    isOwner: false,
    allowedPages: ["sales", "production"],
  }), {
    casesSold: true,
    casesProduced: true,
    outstandingCredits: false,
  });
  assert.deepEqual(homeSummaryPermissions({
    isOwner: false,
    allowedPages: ["credits"],
  }), {
    casesSold: true,
    casesProduced: false,
    outstandingCredits: true,
  });
});

test("gives the owner every home metric", () => {
  assert.deepEqual(homeSummaryPermissions({
    isOwner: true,
    allowedPages: [],
  }), {
    casesSold: true,
    casesProduced: true,
    outstandingCredits: true,
  });
});
