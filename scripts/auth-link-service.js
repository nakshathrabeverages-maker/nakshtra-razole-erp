import { validateLinkUserAccess } from "./auth-link-policy.js";

export class AuthLinkRequestError extends Error {}

export async function generateAuthActionLink({ email: rawEmail, type, project, auth, firestore }) {
  const email = String(rawEmail ?? "").trim().toLowerCase();
  if (!email || !email.includes("@") || /\s/.test(email) || /[\\/]/.test(email)) {
    throw new AuthLinkRequestError("Enter a valid staff email address.");
  }
  if (!["reset", "setup"].includes(type)) {
    throw new AuthLinkRequestError("Choose reset or setup for the link type.");
  }

  const access = await firestore.doc(`user_access/${email}`).get();
  try {
    validateLinkUserAccess({
      email,
      type,
      userAccess: access.exists ? access.data() : null,
    });
  } catch (error) {
    throw new AuthLinkRequestError(error.message);
  }

  const appUrl = `https://${project}.web.app/#/home`;
  if (type === "reset") {
    try {
      await auth.getUserByEmail(email);
    } catch (error) {
      if (error.code === "auth/user-not-found") {
        throw new AuthLinkRequestError("No Firebase Auth account exists yet; use a setup link for this invite.");
      }
      throw error;
    }
  }

  return type === "reset"
    ? auth.generatePasswordResetLink(email, { url: appUrl })
    : auth.generateSignInWithEmailLink(email, { url: appUrl, handleCodeInApp: true });
}
