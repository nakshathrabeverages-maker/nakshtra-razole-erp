import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { applicationDefault, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { AuthAccountRemovalError, deleteInactiveAuthAccount } from "./auth-account-service.js";
import { copyToClipboard } from "./clipboard.js";
import { AuthLinkRequestError, generateAuthActionLink } from "./auth-link-service.js";

const host = "127.0.0.1";
const port = 38761;
const copyLinkRoute = "/api/copy-auth-link";
const deleteAccountRoute = "/api/delete-auth-account";
const routes = new Set([copyLinkRoute, deleteAccountRoute]);
const allowedOrigins = new Set([
  "https://nakshtra-razole.web.app",
  "https://nakshtra-razole.firebaseapp.com",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
]);

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function localEnvironmentValue(name) {
  if (process.env[name]?.trim()) return process.env[name].trim();
  let contents;
  try {
    contents = readFileSync(resolve(".env.local"), "utf8");
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new Error(`Set ${name} in .env.local before starting the local link helper.`);
    }
    throw error;
  }
  const line = contents.split(/\r?\n/).find((entry) => entry.trim().startsWith(`${name}=`));
  const match = line?.trim().match(new RegExp(`^${name}=(.*)$`));
  const value = match?.[1]?.trim().replace(/^(['"])(.*)\1$/, "$2");
  if (!value) throw new Error(`Set ${name} in .env.local before starting the local link helper.`);
  return value;
}

function sendJson(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  response.end(JSON.stringify(body));
}

async function readJsonBody(request) {
  if (!request.headers["content-type"]?.toLowerCase().startsWith("application/json")) {
    throw new RequestError(415, "Send the request as JSON.");
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 4096) throw new RequestError(413, "The request is too large.");
    chunks.push(chunk);
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new RequestError(400, "The request body is not valid JSON.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new RequestError(400, "The request body must be a JSON object.");
  }
  return body;
}

function setCorsHeaders(request, response) {
  const origin = request.headers.origin;
  if (!allowedOrigins.has(origin)) return false;
  response.setHeader("Access-Control-Allow-Origin", origin);
  response.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  response.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  response.setHeader("Access-Control-Allow-Private-Network", "true");
  response.setHeader("Access-Control-Max-Age", "600");
  response.setHeader("Vary", "Origin");
  return true;
}

const project = localEnvironmentValue("VITE_FIREBASE_PROJECT_ID");
const ownerEmail = localEnvironmentValue("VITE_FIREBASE_OWNER_EMAIL").trim().toLowerCase();
const app = initializeApp({ credential: applicationDefault(), projectId: project });
const auth = getAuth(app);
const firestore = getFirestore(app);

const server = createServer(async (request, response) => {
  if (!setCorsHeaders(request, response)) {
    sendJson(response, 403, { error: "This app origin is not allowed to use the local helper." });
    return;
  }
  if (!routes.has(request.url)) {
    sendJson(response, 404, { error: "Not found." });
    return;
  }
  if (request.method === "OPTIONS") {
    response.writeHead(204);
    response.end();
    return;
  }
  if (request.method !== "POST") {
    sendJson(response, 405, { error: "Use POST for this action." });
    return;
  }
  if (request.headers.host !== `${host}:${port}`) {
    sendJson(response, 421, { error: "The helper must be addressed through its loopback URL." });
    return;
  }

  try {
    const authorization = request.headers.authorization;
    const token = typeof authorization === "string" ? authorization.match(/^Bearer\s+(\S+)$/i)?.[1] : null;
    if (!token) throw new RequestError(401, "Sign in as the business owner before managing an account.");

    let decoded;
    try {
      decoded = await auth.verifyIdToken(token, true);
    } catch {
      throw new RequestError(401, "The owner sign-in has expired. Sign in again and retry.");
    }
    if (decoded.email_verified !== true || decoded.email?.trim().toLowerCase() !== ownerEmail) {
      throw new RequestError(403, "Only the verified business owner can manage account links or removals.");
    }

    const body = await readJsonBody(request);
    const email = typeof body.email === "string" ? body.email : "";
    if (request.url === deleteAccountRoute) {
      const result = await deleteInactiveAuthAccount({ email, ownerEmail, auth, firestore });
      sendJson(response, 200, { deleted: true, alreadyDeleted: result.alreadyDeleted });
      return;
    }
    const type = body.type;
    const link = await generateAuthActionLink({ email, type, project, auth, firestore });
    const clipboard = copyToClipboard(link);
    if (!clipboard.copied) {
      throw new RequestError(500, `Could not copy the link to the Windows clipboard: ${clipboard.reason}`);
    }
    sendJson(response, 200, { copied: true, type });
  } catch (error) {
    const status = error instanceof RequestError ? error.status
      : error instanceof AuthLinkRequestError || error instanceof AuthAccountRemovalError ? 400
        : 500;
    if (status === 500) console.error("Could not complete the local account action:", error);
    sendJson(response, status, {
      error: status === 500
        ? "The local helper could not complete the account action. Check its terminal output."
        : error.message,
    });
  }
});

server.on("error", (error) => {
  console.error(`Could not start the local link helper on ${host}:${port}: ${error.message}`);
  process.exitCode = 1;
});
server.listen(port, host, () => {
  console.log(`Owner link helper listening on http://${host}:${port}`);
  console.log("Keep this terminal open while copying links or removing Firebase accounts in User Management. Press Ctrl+C to stop.");
});
