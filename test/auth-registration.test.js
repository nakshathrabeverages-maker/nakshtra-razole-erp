import assert from "node:assert/strict";
import test from "node:test";
import {
  validateActiveRegistrationInvite,
  validateSignupPassword,
} from "../src/auth-registration.js";

test("requires a matching password confirmation", () => {
  assert.doesNotThrow(() => validateSignupPassword("secret1", "secret1"));
  assert.throws(() => validateSignupPassword("secret1", "secret2"), /passwords do not match/);
});

test("requires an active invitation before staff account creation", () => {
  assert.doesNotThrow(() => validateActiveRegistrationInvite({ status: "active" }));
  assert.throws(() => validateActiveRegistrationInvite(null), /active invitation/);
  assert.throws(() => validateActiveRegistrationInvite({ status: "inactive" }), /active invitation/);
});
