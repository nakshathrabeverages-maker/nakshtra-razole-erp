export function validateSignupPassword(password, confirmation) {
  if (password !== confirmation) {
    throw new Error("The passwords do not match.");
  }
}

export function validateActiveRegistrationInvite(userAccess) {
  if (userAccess?.status !== "active") {
    throw new Error("This email does not have an active invitation. Ask the owner to invite or reactivate your account.");
  }
}
