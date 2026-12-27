import assert from "node:assert/strict";
import test from "node:test";
import { validateLinkUserAccess } from "../scripts/auth-link-policy.js";

test("requires an active ERP user record before generating an action link", () => {
  assert.throws(
    () => validateLinkUserAccess({ email: "staff@example.com", type: "reset", userAccess: null }),
    /No ERP user record/,
  );
  assert.throws(
    () => validateLinkUserAccess({
      email: "staff@example.com",
      type: "reset",
      userAccess: { status: "inactive" },
    }),
    /not active/,
  );
});

test("only generates setup links for users who have not completed password setup", () => {
  assert.doesNotThrow(() => validateLinkUserAccess({
    email: "staff@example.com",
    type: "setup",
    userAccess: { status: "active", passwordSetupComplete: false },
  }));
  assert.throws(
    () => validateLinkUserAccess({
      email: "staff@example.com",
      type: "setup",
      userAccess: { status: "active", passwordSetupComplete: true },
    }),
    /use a reset link/,
  );
  assert.doesNotThrow(() => validateLinkUserAccess({
    email: "staff@example.com",
    type: "reset",
    userAccess: { status: "active", passwordSetupComplete: true },
  }));
});
