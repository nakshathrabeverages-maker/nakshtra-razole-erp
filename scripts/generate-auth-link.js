import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { applicationDefault, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { copyToClipboard } from "./clipboard.js";
import { validateLinkUserAccess } from "./auth-link-policy.js";

const defaultProjectId = process.env.GOOGLE_CLOUD_PROJECT
  || process.env.GCLOUD_PROJECT
  || "nakshtra-razole";

function parseOptions(args) {
  const options = { project: defaultProjectId };
  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index];
    if (flag === "--help") return { ...options, help: true };
    if (!["--project", "--email", "--type"].includes(flag)) {
      throw new Error(`Unknown option: ${flag}`);
    }
    const value = args[index + 1];
    if (!value || value.startsWith("--")) throw new Error(`${flag} requires a value.`);
    options[flag.slice(2)] = value;
    index += 1;
  }
  if (options.type && !["reset", "setup"].includes(options.type)) {
    throw new Error("--type must be reset or setup.");
  }
  return options;
}

function usage() {
  return [
    "Generate a Firebase password-reset or sign-in/setup link without sending email.",
    "",
    "Usage:",
    "  npm run auth-link",
    "  npm run auth-link -- --type reset --email staff@example.com",
    "  npm run auth-link -- --type setup --email staff@example.com",
    "",
    "Options:",
    "  --type     reset (existing Auth account) or setup (pending invite)",
    "  --email    Staff email address; prompted if omitted",
    "  --project  Firebase project ID (defaults to the configured project)",
  ].join("\n");
}

async function promptMissingOptions(options) {
  const prompt = createInterface({ input: stdin, output: stdout });
  try {
    const email = options.email ?? await prompt.question("Staff email: ");
    const type = options.type ?? await prompt.question("Link type (reset/setup): ");
    return { ...options, email, type };
  } finally {
    prompt.close();
  }
}

async function generateLink({ email: rawEmail, type, project }) {
  const email = rawEmail.trim().toLowerCase();
  if (!email || !email.includes("@") || /\s/.test(email) || /[\\/]/.test(email)) {
    throw new Error("Enter a valid staff email address.");
  }
  if (!["reset", "setup"].includes(type)) {
    throw new Error("Choose reset or setup for the link type.");
  }

  const app = initializeApp({
    credential: applicationDefault(),
    projectId: project,
  });
  const access = await getFirestore(app).doc(`user_access/${email}`).get();
  validateLinkUserAccess({
    email,
    type,
    userAccess: access.exists ? access.data() : null,
  });
  const appUrl = `https://${project}.web.app/#/home`;

  const auth = getAuth(app);
  if (type === "reset") {
    try {
      await auth.getUserByEmail(email);
    } catch (error) {
      if (error.code === "auth/user-not-found") {
        throw new Error("No Firebase Auth account exists yet; use a setup link for this invite.");
      }
      throw error;
    }
  }
  const link = type === "reset"
    ? await auth.generatePasswordResetLink(email, { url: appUrl })
    : await auth.generateSignInWithEmailLink(email, { url: appUrl, handleCodeInApp: true });
  return link;
}

try {
  const options = parseOptions(process.argv.slice(2));
  if (options.help) {
    console.log(usage());
  } else {
    const input = await promptMissingOptions(options);
    const link = await generateLink(input);
    console.log(`\nGenerated ${input.type} link for ${input.email.trim().toLowerCase()} (no email sent):\n`);
    console.log(link);
    const clipboard = copyToClipboard(link);
    if (clipboard.copied) {
      console.log("\nLink copied to clipboard. Paste it into WhatsApp, SMS, or another private channel.");
    } else {
      console.log(`\nCould not copy automatically: ${clipboard.reason} Copy the link above manually.`);
    }
    console.log("Treat this one-use link as a secret and share it only with the intended user.");
  }
} catch (error) {
  console.error(`Could not generate the link: ${error.message}`);
  process.exitCode = 1;
}
