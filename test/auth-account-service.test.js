import assert from "node:assert/strict";
import test from "node:test";
import {
  AuthAccountRemovalError,
  deleteInactiveAuthAccount,
} from "../scripts/auth-account-service.js";

function removalDependencies({ access = { status: "inactive" }, user = { uid: "auth-uid" } } = {}) {
  const calls = [];
  return {
    auth: {
      getUserByEmail: async (email) => {
        calls.push(["getUserByEmail", email]);
        if (!user) throw Object.assign(new Error("missing"), { code: "auth/user-not-found" });
        return user;
      },
      deleteUser: async (uid) => calls.push(["deleteUser", uid]),
    },
    firestore: {
      doc: (path) => ({
        get: async () => ({
          exists: Boolean(access),
          data: () => access,
        }),
        path,
      }),
    },
    calls,
  };
}

test("only removes Firebase accounts after ERP access is inactive", async () => {
  const { auth, firestore, calls } = removalDependencies({ access: { status: "active" } });

  await assert.rejects(
    deleteInactiveAuthAccount({
      email: "staff@example.com",
      ownerEmail: "owner@example.com",
      auth,
      firestore,
    }),
    (error) => error instanceof AuthAccountRemovalError && /Deactivate/.test(error.message),
  );
  assert.deepEqual(calls, []);
});

test("deletes the Firebase account for an inactive ERP user", async () => {
  const { auth, firestore, calls } = removalDependencies();

  const result = await deleteInactiveAuthAccount({
    email: " Staff@Example.com ",
    ownerEmail: "owner@example.com",
    auth,
    firestore,
  });

  assert.deepEqual(result, { alreadyDeleted: false });
  assert.deepEqual(calls, [
    ["getUserByEmail", "staff@example.com"],
    ["deleteUser", "auth-uid"],
  ]);
});

test("treats a previously deleted Firebase account as already removed", async () => {
  const { auth, firestore, calls } = removalDependencies({ user: null });

  const result = await deleteInactiveAuthAccount({
    email: "staff@example.com",
    ownerEmail: "owner@example.com",
    auth,
    firestore,
  });

  assert.deepEqual(result, { alreadyDeleted: true });
  assert.deepEqual(calls, [["getUserByEmail", "staff@example.com"]]);
});

test("does not permit removing the owner account", async () => {
  const { auth, firestore, calls } = removalDependencies();

  await assert.rejects(
    deleteInactiveAuthAccount({
      email: "OWNER@example.com",
      ownerEmail: "owner@example.com",
      auth,
      firestore,
    }),
    (error) => error instanceof AuthAccountRemovalError && /owner account/.test(error.message),
  );
  assert.deepEqual(calls, []);
});
