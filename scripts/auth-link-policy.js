export function validateLinkUserAccess({ email, type, userAccess }) {
  if (!userAccess) throw new Error(`No ERP user record exists for ${email}.`);
  if (userAccess.status !== "active") {
    throw new Error(`The ERP account for ${email} is not active.`);
  }
  if (type === "setup" && userAccess.passwordSetupComplete === true) {
    throw new Error("This user has already set a password; use a reset link instead.");
  }
}
