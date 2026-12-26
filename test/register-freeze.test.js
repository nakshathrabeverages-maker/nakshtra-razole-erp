import assert from "node:assert/strict";
import test from "node:test";
import {
  isRegisterRowFrozen,
  normalizedIsoDate,
  registerRecordDate,
} from "../src/register-freeze.js";

test("normalizes supported date formats", () => {
  assert.equal(normalizedIsoDate("2026-12-20"), "2026-12-20");
  assert.equal(normalizedIsoDate("20/12/2026"), "2026-12-20");
  assert.equal(normalizedIsoDate("31/02/2026"), "");
});

test("extracts a row date from the register headers", () => {
  assert.equal(registerRecordDate(
    ["Sale Date *", "Sale ID", "Customer *"],
    ["2026-12-20", "SALE-1", "Plant sale"],
  ), "2026-12-20");
  assert.equal(registerRecordDate(
    ["Usage Date", "material", "Quantity"],
    ["25/12/2026", "preform 12.5 gm", "870"],
  ), "2026-12-25");
});

test("freezes rows on or before cutoff and never freezes the owner", () => {
  assert.equal(isRegisterRowFrozen({ isOwner: false, freezeDate: "2026-12-20", recordDate: "2026-12-20" }), true);
  assert.equal(isRegisterRowFrozen({ isOwner: false, freezeDate: "2026-12-20", recordDate: "2026-12-21" }), false);
  assert.equal(isRegisterRowFrozen({ isOwner: true, freezeDate: "2026-12-20", recordDate: "2026-12-20" }), false);
  assert.equal(isRegisterRowFrozen({ isOwner: false, freezeDate: "2026-12-20", recordDate: "" }), true);
});
