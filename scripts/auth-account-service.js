export class AuthAccountRemovalError extends Error {}

export async function deleteInactiveAuthAccount({ email: rawEmail, ownerEmail, auth, firestore }) {
  const email = String(rawEmail ?? "").trim().toLowerCase();
  if (!email || !email.includes("@") || /\s/.test(email) || /[\\/]/.test(email)) {
    throw new AuthAccountRemovalError("Enter a valid staff email address.");
  }
  if (email === String(ownerEmail ?? "").trim().toLowerCase()) {
    throw new AuthAccountRemovalError("The business owner account cannot be removed here.");
  }

  const access = await firestore.doc(`user_access/${email}`).get();
  if (!access.exists) {
    throw new AuthAccountRemovalError(`No ERP user record exists for ${email}.`);
  }
  if (access.data()?.status !== "inactive") {
    throw new AuthAccountRemovalError(`Deactivate ${email} before removing the Firebase account.`);
  }

  let user;
  try {
    user = await auth.getUserByEmail(email);
  } catch (error) {
    if (error.code === "auth/user-not-found") return { alreadyDeleted: true };
    throw error;
  }
  await auth.deleteUser(user.uid);
  return { alreadyDeleted: false };
}
