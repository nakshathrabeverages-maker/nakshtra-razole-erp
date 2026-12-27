import assert from "node:assert/strict";
import test from "node:test";
import { AuthLinkRequestError, generateAuthActionLink } from "../scripts/auth-link-service.js";

function authLinkDependencies(userAccess, authOverrides = {}) {
  const calls = [];
  const auth = {
    getUserByEmail: async (email) => calls.push(["getUserByEmail", email]),
    generateSignInWithEmailLink: async (...args) => {
      calls.push(["generateSignInWithEmailLink", ...args]);
      return "setup-link";
    },
    generatePasswordResetLink: async (...args) => {
      calls.push(["generatePasswordResetLink", ...args]);
      return "reset-link";
    },
    ...authOverrides,
  };
  const firestore = {
    doc: (path) => ({
      get: async () => ({
        exists: Boolean(userAccess),
        data: () => userAccess,
      }),
      path,
    }),
  };
  return { auth, firestore, calls };
}

test("generates a setup link for an active invite without sending email", async () => {
  const { auth, firestore, calls } = authLinkDependencies({
    status: "active",
    passwordSetupComplete: false,
  });

  const link = await generateAuthActionLink({
    email: " Staff@Example.com ",
    type: "setup",
    project: "nakshtra-razole",
    auth,
    firestore,
  });

  assert.equal(link, "setup-link");
  assert.deepEqual(calls, [[
    "generateSignInWithEmailLink",
    "staff@example.com",
    { url: "https://nakshtra-razole.web.app/#/home", handleCodeInApp: true },
  ]]);
});

test("rejects reset links when no Firebase Auth account exists", async () => {
  const { auth, firestore, calls } = authLinkDependencies({
    status: "active",
    passwordSetupComplete: true,
  }, {
    getUserByEmail: async () => {
      throw Object.assign(new Error("missing"), { code: "auth/user-not-found" });
    },
  });

  await assert.rejects(
    generateAuthActionLink({
      email: "staff@example.com",
      type: "reset",
      project: "nakshtra-razole",
      auth,
      firestore,
    }),
    (error) => error instanceof AuthLinkRequestError && /use a setup link/.test(error.message),
  );
  assert.deepEqual(calls, []);
});

test("generates a reset link after confirming the Firebase Auth account", async () => {
  const { auth, firestore, calls } = authLinkDependencies({
    status: "active",
    passwordSetupComplete: true,
  });

  const link = await generateAuthActionLink({
    email: "staff@example.com",
    type: "reset",
    project: "nakshtra-razole",
    auth,
    firestore,
  });

  assert.equal(link, "reset-link");
  assert.deepEqual(calls, [
    ["getUserByEmail", "staff@example.com"],
    [
      "generatePasswordResetLink",
      "staff@example.com",
      { url: "https://nakshtra-razole.web.app/#/home" },
    ],
  ]);
});
