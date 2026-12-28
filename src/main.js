import { initializeApp } from "firebase/app";
import {
  createUserWithEmailAndPassword,
  deleteUser,
  getAuth,
  getIdToken,
  isSignInWithEmailLink,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendSignInLinkToEmail,
  signInWithEmailLink,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
} from "firebase/auth";
import {
  validateActiveRegistrationInvite,
  validateSignupPassword,
} from "./auth-registration.js";
import {
  addDoc,
  collection,
  deleteField,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import {
  buildHomeSummary,
  buildLowStockSummary,
  homeInventoryPermissions,
  homeSummaryPermissions,
  localBusinessDate,
} from "./home-summary.js";
import {
  calculateProductClosingStock,
  calculateProductValue,
  calculateRawMaterialClosingStocks,
  calculateRawMaterialValue,
  calculateSecondaryRawMaterialClosingStock,
  normalizeRawMaterialStockRow,
  rawMaterialStockColumnIndices,
  renameProductPresentStockHeader,
  sumProductColumn,
} from "./inventory.js";
import {
  dateGroupAlternations,
  defaultRegisterDateRange,
  filterRowsByDateRange,
  generatePurchaseOrderNumber,
  PURCHASE_DELIVERY_STATUSES,
  purchaseColumnIndex,
  purchaseExpenseAmount,
  rawMaterialStockOptions,
  rawMaterialUnit,
  normalizeRawMaterialName,
  sortRowsByDateDescending,
} from "./purchase.js";
import {
  calculateSaleAmounts,
  generateSaleId,
  previousSalesPrerequisiteDate,
  registerDateColumnIndex as salesRegisterDateColumnIndex,
  registerHasEntryForDate,
  saleStatusForRemainingAmount,
  saleDateInputValue,
  saleTransportValue,
  saleGroupRequiresTransport,
  salesDateGroupStarts,
  sortSalesByDate,
} from "./sales.js";
import {
  buildSalesInvoices,
  filterSalesInvoices,
  formatInvoiceDate,
  formatInvoiceNumber,
} from "./invoice.js";
import {
  calculateTransportStatus,
  sequentialTransportSerials,
  transportExpenseAmount,
  transportIsLinkedToSale,
  transportLoadingExpenseAmount,
} from "./transport.js";
import {
  buildCreditDetails,
  buildCreditUpdatePlan,
  buildCreditsSummary,
  normalizeOldCreditsHeaders,
  sortCreditRowsByAmount,
  sumCreditSummary,
  validateOldCreditsCustomer,
  withCalculatedRemainingCredit,
} from "./credits.js";
import { allocateOrderPayments, filterOrdersByDate, validateOrderLines } from "./orders.js";
import { buildDailyStatusReport, previousDateString } from "./daily-status.js";
import { buildDashboardSummary, defaultDashboardConfig } from "./dashboard.js";
import { isRegisterRowFrozen, normalizedIsoDate, registerRecordDate } from "./register-freeze.js";
import { buildCrossLinkedReport, sortReportRows } from "./reports.js";
import {
  buildDailyStatistics,
  buildDailyStatisticsTotal,
  DAILY_STATISTICS_HEADERS,
} from "./statistics.js";
import {
  buildRegisterSummary,
  registerRowsToCsv,
} from "./register-summary.js";
import {
  buildStaffExpenseRecord,
  calculateStaffPayroll,
  daysInStaffMonth,
  payrollExpenseRowId,
  STAFF_ATTENDANCE_CODES,
  STAFF_TYPES,
  sumStaffPayments,
  summarizeStaffPayroll,
} from "./staff.js";
import "./style.css";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};
const ownerEmail = import.meta.env.VITE_FIREBASE_OWNER_EMAIL?.trim().toLowerCase();

const hasFirebaseConfig = ["apiKey", "authDomain", "projectId", "appId"].every((key) => Boolean(firebaseConfig[key]))
  && Boolean(ownerEmail);
const app = hasFirebaseConfig ? initializeApp(firebaseConfig) : null;
const auth = app ? getAuth(app) : null;
const db = app ? getFirestore(app) : null;

const WORKBOOK_SHEETS = [
  ["sales", "Sales", "Sales & receivables"],
  ["material_purchase", "Purchases", "Purchase orders"],
  ["expenses", "Expenses", "Operating costs"],
  ["product_master", "Products", "Finished goods"],
  ["customer_master", "Customers", "Customer directory"],
  ["rawmaterial_stock", "Inventory", "Raw material stock"],
  ["production", "Production", "Production log"],
  ["material_usage", "Material usage", "Production consumption"],
  ["transport", "Transport", "Deliveries & freight"],
  ["credits", "Credits", "Customer balances"],
  ["attendance", "Attendance", "Daily attendance"],
  ["salary", "Salary", "Monthly payroll"],
  ["old_credits", "Legacy credits", "Opening balances"],
  ["reports", "Reports", "Cross-linked reports"],
  ["rawmaetrial_costing", "Material costing", "Cost reference"],
  ["expensetype_master", "Expense types", "Expense categories"],
  ["Day_status", "Daily status", "Daily stock snapshot"],
  ["Satistics", "Statistics", "Business statistics"],
];
const REMOVED_SHEET_IDS = new Set(["Liquidity", "liquidity", "Dashboard", "dashboard", "satistics", "day_status", "preform_utilization"]);
const ORDER_PAGES = [
  { id: "order_entry", label: "Create Orders", description: "Customer order entry" },
  { id: "order_management", label: "Order Management", description: "Review and dispatch" },
];
const USER_MANAGEABLE_PAGES = WORKBOOK_SHEETS
  .filter(([id]) => !["expensetype_master", "rawmaetrial_costing"].includes(id) && !REMOVED_SHEET_IDS.has(id))
  .map(([id, label]) => ({ id, label }))
  .concat(
    { id: "business_dashboard", label: "Business Dashboard" },
    ...ORDER_PAGES.map(({ id, label }) => ({ id, label })),
    { id: "view_all_orders", label: "View all orders" },
  );

const DATE_FILTER_SHEET_IDS = new Set([
  "sales",
  "material_purchase",
  "expenses",
  "material_usage",
  "transport",
  "production",
  "Satistics",
]);
const SINGLE_PAGE_REGISTER_IDS = new Set([
  ...DATE_FILTER_SHEET_IDS,
  "credits",
]);
const CSV_EXPORT_SHEET_IDS = new Set([
  "sales",
  "material_purchase",
  "expenses",
  "material_usage",
  "transport",
  "production",
  "credits",
  "customer_master",
  "product_master",
  "rawmaterial_stock",
  "Satistics",
]);
const SUMMARY_REGISTER_IDS = new Set([
  "sales",
  "material_purchase",
  "expenses",
  "material_usage",
  "production",
]);
const LEGACY_STAFF_NON_EMPLOYEE_LABELS = new Set([
  "total",
  "grand total",
  "employee name",
  "salary & attendance sheet",
  "month start date",
  "days in month",
  "per-day divisor (days)",
]);

const state = {
  user: null,
  isOwner: false,
  allowedPages: [],
  passwordSetupComplete: false,
  userAccessUnsubscribe: null,
  sheetId: "sales",
  sheetName: "Sales",
  headers: [],
  rows: [],
  allSheetMeta: [],
  search: "",
  page: 0,
  pageSize: 50,
  dateFrom: "",
  dateTo: "",
  unsubscribe: null,
  summaryUnsubscribe: null,
  creditViewUnsubscribes: [],
  statisticsViewUnsubscribes: [],
  dailyStatusUnsubscribes: [],
  dashboardUnsubscribes: [],
  dashboardConfig: null,
  dashboardSourceData: null,
  creditDetailsByCustomer: new Map(),
  creditSourceData: null,
  materialStockHeaders: [],
  materialStockRows: [],
  showActiveCreditsOnly: true,
  creditSortOrder: "desc",
  staffEmployees: [],
  staffPayrollRecords: new Map(),
  staffMonth: "",
  staffMonthSettings: null,
  registerFreezeDates: {},
  staffUnsubscribes: [],
  staffMonthUnsubscribes: [],
  staffExpenseHeaders: [],
  staffExpenseIndexes: null,
  staffView: "attendance",
  staffBacklogRecords: new Map(),
  showInactiveStaff: false,
  staffRosterLoaded: false,
  staffPeriodLoaded: false,
  staffError: "",
  staffLegacyAdvance: null,
  productStockUnsubscribes: [],
  productStockSyncTimer: null,
  pinnedProductRowId: "",
  authMode: "signin",
  authErrorMessage: "",
};

const appRoot = document.querySelector("#app");
const sheetNameFor = (id) =>
  WORKBOOK_SHEETS.find(([sheetId]) => sheetId === id)?.[1] ??
  id.replace(/[_-]/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]);
const money = (value) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(Number(value) || 0);
const preciseMoney = (value) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);

function inviteActionSettings() {
  return {
    url: `${window.location.origin}/#/home`,
    handleCodeInApp: true,
  };
}

const pendingPasswordSignupKey = "pendingPasswordSignupEmail";

async function sendInviteSignInLink(email) {
  await sendSignInLinkToEmail(auth, email, inviteActionSettings());
  window.localStorage.setItem("emailForSignIn", email);
}

async function completeEmailLinkSignIn() {
  if (!isSignInWithEmailLink(auth, window.location.href)) return;
  const storedEmail = window.localStorage.getItem("emailForSignIn");
  const email = (storedEmail || window.prompt("Confirm the invited email address to continue.") || "").trim().toLowerCase();
  if (!email) {
    renderAuth("Enter the invited email address to complete sign-in.");
    return;
  }
  try {
    await signInWithEmailLink(auth, email, window.location.href);
    window.localStorage.removeItem("emailForSignIn");
    window.history.replaceState(null, "", `${window.location.pathname}#/home`);
  } catch (error) {
    window.history.replaceState(null, "", `${window.location.pathname}#/home`);
    renderAuth(`Could not verify the email link: ${error.message}`);
  }
}

function renderAuth(initialError = "") {
  appRoot.innerHTML = `
    <main class="auth-page">
      <section class="auth-card">
        <div class="brand-mark">N</div>
        <p class="eyebrow">NAKSHATRA</p>
        <h1>${hasFirebaseConfig ? (state.authMode === "signup" ? "Create your account" : "Sign in to continue") : "Connect your Firebase project"}</h1>
        <p class="muted">${hasFirebaseConfig ? (state.authMode === "signup" ? "Use the email address the business owner invited. You must verify it before signing in." : "Enter your account details to continue.") : "Add your Firebase web app settings to .env.local, then restart the app."}</p>
        ${hasFirebaseConfig ? `
          <form id="auth-form" class="auth-form">
            <label>Email address<input name="email" type="email" autocomplete="email" required placeholder="you@business.com"></label>
            <label>Password<input name="password" type="password" autocomplete="${state.authMode === "signin" ? "current-password" : "new-password"}" minlength="6" required placeholder="At least 6 characters"></label>
            ${state.authMode === "signup" ? '<label>Confirm password<input name="confirmPassword" type="password" autocomplete="new-password" minlength="6" required placeholder="Enter the password again"></label>' : ""}
            <button class="button button-primary" type="submit">${state.authMode === "signin" ? "Sign in" : "Create account"}</button>
            <p id="auth-error" class="error-message" aria-live="polite">${escapeHtml(initialError)}</p>
          </form>
          <button id="auth-toggle" class="text-button">${state.authMode === "signin" ? "Create your account" : "I already have an account"}</button>
        ` : `
          <div class="setup-callout"><strong>Setup needed</strong><span>Copy <code>.env.example</code> to <code>.env.local</code>, enter the Firebase web app config, and run <code>npm run dev</code> again.</span></div>
        `}
      </section>
    </main>`;

  document.querySelector("#auth-toggle")?.addEventListener("click", () => {
    state.authMode = state.authMode === "signin" ? "signup" : "signin";
    renderAuth();
  });
  document.querySelector("#auth-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim().toLowerCase();
    const password = String(form.get("password"));
    const button = event.currentTarget.querySelector("button");
    button.disabled = true;
    button.textContent = "Please wait…";
    let accountCreated = false;
    try {
      if (state.authMode === "signin") {
        await signInWithEmailAndPassword(auth, email, password);
        window.location.hash = "#/home";
      } else {
        validateSignupPassword(password, String(form.get("confirmPassword") ?? ""));
        const credential = await createUserWithEmailAndPassword(auth, email, password);
        accountCreated = true;
        const isOwnerAccount = email === ownerEmail;
        if (!isOwnerAccount) {
          try {
            const accessSnapshot = await getDoc(doc(db, "user_access", email));
            validateActiveRegistrationInvite(accessSnapshot.exists() ? accessSnapshot.data() : null);
          } catch (inviteError) {
            try {
              await deleteUser(credential.user);
            } catch (cleanupError) {
              if (auth.currentUser?.uid === credential.user.uid) await signOut(auth);
              accountCreated = false;
              throw new Error(`${inviteError.message} The unverified account could not be removed: ${cleanupError.message}`);
            }
            accountCreated = false;
            throw inviteError;
          }
          window.localStorage.setItem(pendingPasswordSignupKey, email);
        }
        await sendEmailVerification(credential.user);
        renderVerification("A verification email has been sent. Verify your email before signing in.");
      }
    } catch (reason) {
      if (accountCreated) {
        renderVerification(`Your account was created, but the verification email could not be sent: ${reason.message}`);
      } else {
        renderAuth(reason.message);
      }
    }
  });
}

function renderVerification(errorMessage = "") {
  appRoot.innerHTML = `
    <main class="auth-page">
      <section class="auth-card">
        <div class="brand-mark">N</div>
        <p class="eyebrow">NAKSHATRA · BUSINESS OPERATIONS</p>
        <h1>Verify your email</h1>
        <p class="muted">Open the verification link we sent to your inbox, then return here to continue.</p>
        ${errorMessage ? `<p class="error-message">${escapeHtml(errorMessage)}</p>` : ""}
        <div class="auth-form">
          <button id="check-verification" class="button button-primary">I've verified my email</button>
          <button id="resend-verification" class="button button-secondary">Resend verification email</button>
        </div>
        <button id="verification-signout" class="text-button">Sign out</button>
      </section>
    </main>`;
  document.querySelector("#check-verification").addEventListener("click", async () => {
    try {
      if (!auth.currentUser) throw new Error("Your sign-in session has expired. Sign in again.");
      await reload(auth.currentUser);
      if (!auth.currentUser.emailVerified) {
        renderVerification("Email is not verified yet. Open the link in your inbox, then try again.");
        return;
      }
      await getIdToken(auth.currentUser, true);
      const email = auth.currentUser.email?.trim().toLowerCase();
      if (email === ownerEmail) {
        state.user = auth.currentUser;
        state.isOwner = true;
        state.allowedPages = [];
        state.passwordSetupComplete = true;
        renderShell();
        await refreshNavigation();
        startProductStockSync();
        return;
      }
      if (!email) throw new Error("The verified account does not have an email address.");
      const accessRef = doc(db, "user_access", email);
      const accessSnapshot = await getDoc(accessRef);
      if (!accessSnapshot.exists() || accessSnapshot.data().status !== "active") {
        state.authErrorMessage = "This account does not have an active invitation. Ask the owner to invite or reactivate it.";
        await signOut(auth);
        return;
      }
      if (window.localStorage.getItem(pendingPasswordSignupKey) === email) {
        await updateDoc(accessRef, { passwordSetupComplete: true });
        window.localStorage.removeItem(pendingPasswordSignupKey);
      }
      state.authErrorMessage = "Email verified. Sign in with your password to continue.";
      await signOut(auth);
    } catch (error) {
      renderVerification(error.message);
    }
  });
  document.querySelector("#resend-verification").addEventListener("click", async () => {
    try {
      if (!auth.currentUser) throw new Error("Your sign-in session has expired. Sign in again.");
      await sendEmailVerification(auth.currentUser);
      renderVerification("A new verification email has been sent.");
    } catch (error) {
      renderVerification(error.message);
    }
  });
  document.querySelector("#verification-signout").addEventListener("click", () => signOut(auth));
}

function renderPasswordSetup(errorMessage = "") {
  appRoot.innerHTML = `
    <main class="auth-page">
      <section class="auth-card">
        <div class="brand-mark">N</div>
        <p class="eyebrow">NAKSHATRA · BUSINESS OPERATIONS</p>
        <h1>Set your password</h1>
        <p class="muted">Your email link is verified. Choose a password to use for future sign-ins.</p>
        <form id="set-password-form" class="auth-form">
          <label>Password<input name="password" type="password" autocomplete="new-password" minlength="6" required placeholder="At least 6 characters"></label>
          <label>Confirm password<input name="confirmPassword" type="password" autocomplete="new-password" minlength="6" required placeholder="Enter the password again"></label>
          <button class="button button-primary" type="submit">Set password and continue</button>
          <p id="password-setup-error" class="error-message" aria-live="polite">${escapeHtml(errorMessage)}</p>
        </form>
        <button id="password-setup-signout" class="text-button">Sign out</button>
      </section>
    </main>`;
  document.querySelector("#set-password-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") ?? "");
    const confirmPassword = String(form.get("confirmPassword") ?? "");
    const error = document.querySelector("#password-setup-error");
    const button = event.currentTarget.querySelector('[type="submit"]');
    if (password !== confirmPassword) {
      error.textContent = "The passwords do not match.";
      return;
    }
    button.disabled = true;
    try {
      const user = auth.currentUser;
      if (!user?.email) throw new Error("Your sign-in session has expired. Open the invitation link again.");
      await updatePassword(user, password);
      await updateDoc(doc(db, "user_access", user.email.trim().toLowerCase()), {
        passwordSetupComplete: true,
      });
    } catch (reason) {
      error.textContent = reason.message;
      button.disabled = false;
    }
  });
  document.querySelector("#password-setup-signout").addEventListener("click", () => signOut(auth));
}

function renderShell() {
  const navItems = WORKBOOK_SHEETS;
  const hiddenNavItems = new Set(["expensetype_master", "rawmaetrial_costing", "preform_utilization"]);
  const visibleNavItems = navItems.filter(([id]) =>
    !hiddenNavItems.has(id)
      && !REMOVED_SHEET_IDS.has(id)
      && (state.isOwner
        || state.allowedPages.includes(id)
        || (id === "attendance" && state.allowedPages.includes("salary_attendance"))
        || (id === "salary" && state.allowedPages.includes("salary_attendance"))),
  );
  const isWorkspaceSheet = ([id]) => (id.endsWith("_master") && id !== "expensetype_master")
    || id === "rawmaterial_stock";
  const workspaceSheets = visibleNavItems.filter(isWorkspaceSheet);
  const operationSheets = visibleNavItems.filter(([id]) => !isWorkspaceSheet([id]));
  const visibleOrderPages = ORDER_PAGES.filter(({ id }) =>
    state.isOwner || state.allowedPages.includes(id),
  );
  const renderNavLink = ([id, label]) => `
        <a class="nav-link" href="#/sheets/${encodeURIComponent(id)}" data-sheet="${escapeHtml(id)}" title="${escapeHtml(label)}"><span class="nav-icon">${iconFor(id)}</span><span class="nav-copy"><span class="nav-title">${escapeHtml(label)}</span><small class="nav-sheet-name">${escapeHtml(id)}</small></span></a>
        `;
  appRoot.innerHTML = `
    <div class="app-shell">
      <aside class="sidebar">
      <a class="brand" href="#/home" aria-label="Nakshatra internal operations home"><span class="brand-mark">N</span><span><strong>Nakshatra</strong><small>INTERNAL OPERATIONS</small></span></a>
      <div class="sidebar-user"><span class="avatar">${escapeHtml((state.user?.email ?? "N").slice(0, 1).toUpperCase())}</span><span class="user-identity"><strong>${escapeHtml(state.user?.email)}</strong><small>Signed in</small></span></div>
        <section class="sidebar-section workspace-section">
          <div class="side-section-label">WORKSPACE</div>
          <nav class="nav-list" aria-label="Workspace">
            <a class="nav-link" href="#/home" data-page="home"><span class="nav-icon">${iconFor("home")}</span><span class="nav-copy"><span class="nav-title">Home</span><small class="nav-sheet-name">Monthly overview</small></span></a>
            ${state.isOwner || state.allowedPages.includes("business_dashboard") ? `<a class="nav-link" href="#/dashboard" data-page="dashboard"><span class="nav-icon">${iconFor("dashboard")}</span><span class="nav-copy"><span class="nav-title">Dashboard</span><small class="nav-sheet-name">Financial overview</small></span></a>` : ""}
            ${workspaceSheets.map(renderNavLink).join("")}
          </nav>
        </section>
        <section class="sidebar-section operations-section">
          <div class="side-section-label">OPERATIONS</div>
          <nav class="nav-list" aria-label="Operations">
            ${operationSheets.map(renderNavLink).join("")}
            ${visibleOrderPages.map(({ id, label, description }) => `<a class="nav-link" href="${id === "order_entry" ? "#/orders" : "#/order-management"}" data-sheet="${escapeHtml(id)}" title="${escapeHtml(label)}"><span class="nav-icon">${iconFor(id)}</span><span class="nav-copy"><span class="nav-title">${escapeHtml(label)}</span><small class="nav-sheet-name">${escapeHtml(description)}</small></span></a>`).join("")}
          </nav>
        </section>
        ${state.isOwner ? `<section class="sidebar-section admin-section"><div class="side-section-label">ADMINISTRATION</div><nav class="nav-list" aria-label="Administration"><a class="nav-link" href="#/users" data-page="users"><span class="nav-icon">${iconFor("users")}</span><span class="nav-copy"><span class="nav-title">User Management</span><small class="nav-sheet-name">Accounts & page access</small></span></a></nav></section>` : ""}
      </aside>
    <button id="sidebar-backdrop" class="sidebar-backdrop" aria-label="Close navigation"></button>
      <main class="main-content">
        <header class="topbar">
        <div class="topbar-heading"><button id="mobile-nav-toggle" class="mobile-nav-toggle" aria-label="Open navigation">☰</button><div class="breadcrumbs"><span>Workspace</span><span class="crumb-divider">/</span><strong id="crumb-current">Dashboard</strong></div></div>
          <div class="top-actions">
            <span class="sync-state"><span class="online-dot"></span>Firebase connected</span>
            <button id="import-button" class="button button-secondary"><span>↑</span> Import workbook</button>
            <input id="workbook-file" type="file" accept=".xlsx,.xls" hidden />
            <button id="add-row-button" class="button button-primary" hidden><span>＋</span> Add row</button>
            <button id="signout" class="topbar-signout" title="Sign out of Nakshatra">Sign out <span aria-hidden="true">↗</span></button>
          </div>
        </header>
        <div class="page-content" id="page-content"></div>
      </main>
    </div>
    <div id="toast" class="toast" role="status" aria-live="polite"></div>`;

  const renderCurrentRoute = () => {
    if (window.location.hash === "#/orders") {
      if (state.isOwner || state.allowedPages.includes("order_entry")) openOrderEntryPage();
      else {
        showHomePage();
        showToast("You do not have access to Order Entry.", true);
      }
      return;
    }
    if (window.location.hash === "#/order-management") {
      if (state.isOwner || state.allowedPages.includes("order_management")) openOrderManagementPage();
      else {
        showHomePage();
        showToast("You do not have access to Order Management.", true);
      }
      return;
    }
    if (window.location.hash === "#/sheets/reports") {
      openSheet("reports");
      return;
    }
    if (window.location.hash === "#/reports") {
      if (state.isOwner || state.allowedPages.includes("reports")) openSheet("reports");
      else showHomePage();
      return;
    }
    if (window.location.hash === "#/attendance") {
      if (state.isOwner || ["attendance", "salary_attendance"].some((id) => state.allowedPages.includes(id))) openSheet("attendance");
      else showHomePage();
      return;
    }
    if (window.location.hash === "#/salary") {
      if (state.isOwner || ["salary", "salary_attendance"].some((id) => state.allowedPages.includes(id))) openSheet("salary");
      else showHomePage();
      return;
    }
    const match = /^#\/sheets\/(.+)$/.exec(window.location.hash);
    if (match) {
      const requestedSheetId = decodeURIComponent(match[1]);
      const sheetId = requestedSheetId === "day_status" ? "Day_status" : requestedSheetId;
      if (!REMOVED_SHEET_IDS.has(sheetId)
        && (state.isOwner
          || state.allowedPages.includes(sheetId)
          || (sheetId === "attendance" && state.allowedPages.includes("salary_attendance"))
          || (sheetId === "salary" && state.allowedPages.includes("salary_attendance")))
        && (WORKBOOK_SHEETS.some(([id]) => id === sheetId) || state.allSheetMeta.some((sheet) => sheet.id === sheetId))) {
        openSheet(sheetId);
        return;
      }
      showHomePage();
      showToast("You do not have access to that page.", true);
      return;
    }
    if (window.location.hash === "#/dashboard") {
      if (state.isOwner || state.allowedPages.includes("business_dashboard")) showDashboard();
      else {
        showHomePage();
        showToast("You do not have access to the Business Dashboard.", true);
      }
      return;
    }
    if (window.location.hash === "#/users") {
      if (state.isOwner) showUserManagement();
      else {
        showHomePage();
        showToast("User Management is available to the business owner only.", true);
      }
      return;
    }
    showHomePage();
  };
  window.onhashchange = renderCurrentRoute;
  const sidebar = document.querySelector(".sidebar");
  const sidebarBackdrop = document.querySelector("#sidebar-backdrop");
  const closeMobileNav = () => {
    sidebar.classList.remove("open");
    sidebarBackdrop.classList.remove("visible");
  };
  document.querySelectorAll(".nav-list").forEach((nav) => nav.addEventListener("click", (event) => {
    const link = event.target.closest("[data-sheet], [data-page]");
    if (!link) return;
    closeMobileNav();
    if (link.getAttribute("href") === window.location.hash) {
      event.preventDefault();
      renderCurrentRoute();
    }
  }));
  document.querySelector("#mobile-nav-toggle").addEventListener("click", () => {
    sidebar.classList.add("open");
    sidebarBackdrop.classList.add("visible");
  });
  sidebarBackdrop.addEventListener("click", closeMobileNav);
  document.querySelector("#signout").addEventListener("click", () => signOut(auth));
  document.querySelector("#import-button").addEventListener("click", () => document.querySelector("#workbook-file").click());
  document.querySelector("#workbook-file").addEventListener("change", importWorkbook);
  document.querySelector("#add-row-button").addEventListener("click", addRow);
  if (!window.location.hash || window.location.hash === "#") window.location.hash = "#/home";
  else renderCurrentRoute();
}

function iconFor(id) {
  const icons = {
    home: "⌂",
    dashboard: "⌂",
    users: "♙",
    sales: "↗", material_purchase: "▣", expenses: "↘", product_master: "◈",
    customer_master: "♙", rawmaterial_stock: "▤", production: "⚙",
    material_usage: "◫", transport: "⇢", credits: "◎", attendance: "♧", salary: "₹",
    Day_status: "◷",
    order_entry: "▤",
    order_management: "⇢",
  };
  return icons[id] ?? "·";
}

function setActiveNav(sheetId) {
  document.querySelectorAll(".nav-link").forEach((item) => item.classList.remove("active"));
  const active = ["home", "dashboard", "users"].includes(sheetId)
    ? document.querySelector(`[data-page="${CSS.escape(sheetId)}"]`)
    : sheetId
      ? document.querySelector(`[data-sheet="${CSS.escape(sheetId)}"]`)
      : document.querySelector('[data-page="home"]');
  active?.classList.add("active");
}

function navigateToSheet(sheetId) {
  const nextHash = `#/sheets/${encodeURIComponent(sheetId)}`;
  if (window.location.hash === nextHash) openSheet(sheetId);
  else window.location.hash = nextHash;
}

function showHomePage() {
  stopSheetListener();
  state.sheetId = "";
  const permissions = homeSummaryPermissions(state);
  setActiveNav("home");
  document.querySelector("#crumb-current").textContent = "Home";
  document.querySelector("#add-row-button").hidden = true;
  document.querySelector("#page-content").innerHTML = `
    <div class="home-dashboard">
      <header class="home-dashboard-heading">
        <div><p class="eyebrow">NAKSHATRA BEVERAGES · ACCOUNTING TOOL</p><h1>Business at a glance</h1><p class="muted">A live snapshot of this month's operations and outstanding customer balances.</p></div>
        <button id="home-refresh" class="button button-secondary" type="button">Refresh figures</button>
      </header>
      <div class="home-period"><span class="home-period-mark">◷</span><span><small>MONTHLY OVERVIEW</small><strong id="home-month">${new Date().toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</strong></span></div>
      <section class="home-summary-grid" aria-label="Business summary">
        <article class="home-summary-card home-sold-card"><span class="home-card-icon">↗</span><p>Cases sold</p><strong id="home-cases-sold">${permissions.casesSold ? "Loading…" : "Restricted"}</strong><small id="home-cases-sold-note">${permissions.casesSold ? "This month" : "Sales access required"}</small></article>
        <article class="home-summary-card home-produced-card"><span class="home-card-icon">⚙</span><p>Cases produced</p><strong id="home-cases-produced">${permissions.casesProduced ? "Loading…" : "Restricted"}</strong><small id="home-cases-produced-note">${permissions.casesProduced ? "This month" : "Production access required"}</small></article>
        <article class="home-summary-card home-credit-card"><span class="home-card-icon">◎</span><p>Outstanding credits</p><strong id="home-outstanding-credits">${permissions.outstandingCredits ? "Loading…" : "Restricted"}</strong><small id="home-outstanding-credits-note">${permissions.outstandingCredits ? "All current customer balances" : "Sales and credit access required"}</small></article>
      </section>
      <section id="home-low-stock" class="home-low-stock-panel" aria-label="Low stock items"><div class="home-low-stock-heading"><div><p class="eyebrow">INVENTORY ALERTS</p><h2>Low stock items</h2><p class="home-low-stock-hint">Closing stock / minimum stock level</p></div><strong id="home-low-stock-count">Loading…</strong></div><div id="home-low-stock-content" class="home-low-stock-content"><p>Checking stock thresholds…</p></div></section>
      <p id="home-summary-error" class="home-summary-error" role="alert"></p>
      <section class="home-welcome-panel"><div class="home-welcome-mark">N</div><div><h2>Welcome to Nakshatra Beverages</h2><p>Use the workspace and operations pages to manage your assigned business records.</p></div></section>
    </div>`;
  document.querySelector("#home-refresh").addEventListener("click", updateHomeSummary);
  updateHomeSummary();
}

async function updateHomeSummary() {
  const button = document.querySelector("#home-refresh");
  if (!button || !document.querySelector("#home-cases-sold")) return;
  const errorElement = document.querySelector("#home-summary-error");
  errorElement.textContent = "";
  button.disabled = true;
  button.textContent = "Refreshing…";
  try {
    const permissions = homeSummaryPermissions(state);
    const emptyRegister = { headers: [], rows: [] };
    const loadRegister = async (sheetId) => {
      const [headers, rows] = await Promise.all([fetchHeaders(sheetId), fetchRows(sheetId)]);
      return { headers, rows };
    };
    const inventoryPermissions = homeInventoryPermissions(state);
    const canReadProduct = inventoryPermissions.product;
    const canReadRaw = inventoryPermissions.rawMaterial;
    const [sales, production, oldCredits] = await Promise.all([
      permissions.casesSold || permissions.outstandingCredits ? loadRegister("sales") : emptyRegister,
      permissions.casesProduced ? loadRegister("production") : emptyRegister,
      permissions.outstandingCredits ? loadRegister("old_credits") : emptyRegister,
    ]);
    const summary = buildHomeSummary({
      sales,
      production,
      oldCredits,
      currentDate: localBusinessDate(),
    });
    if (!document.querySelector("#home-cases-sold")) return;
    document.querySelector("#home-cases-sold").textContent =
      permissions.casesSold
        ? Number(summary.casesSold).toLocaleString("en-IN", { maximumFractionDigits: 3 })
        : "Restricted";
    document.querySelector("#home-cases-produced").textContent =
      permissions.casesProduced
        ? Number(summary.casesProduced).toLocaleString("en-IN", { maximumFractionDigits: 3 })
        : "Restricted";
    document.querySelector("#home-outstanding-credits").textContent =
      permissions.outstandingCredits ? preciseMoney(summary.outstandingCredits) : "Restricted";
    document.querySelector("#home-month").textContent = new Date(`${summary.currentDate}T12:00:00`).toLocaleDateString(
      "en-IN",
      { month: "long", year: "numeric" },
    );
    const [productResult, rawMaterialResult] = await Promise.all([
      canReadProduct ? loadRegister("product_master") : Promise.resolve(null),
      canReadRaw ? loadRegister("rawmaterial_stock") : Promise.resolve(null),
    ].map((request) => request.then(
      (register) => ({ register }),
      (error) => ({ error }),
    )));
    if (!document.querySelector("#home-low-stock-count")) return;
    try {
      const lowStock = buildLowStockSummary({
        product: productResult.register ?? emptyRegister,
        rawMaterial: rawMaterialResult.register ?? emptyRegister,
      });
      const lowStockCount = lowStock.products.length + lowStock.rawMaterials.length;
      const sourceErrors = [
        !canReadProduct ? "" : productResult.error ? `Product Master could not be loaded: ${productResult.error.message}` : "",
        !canReadRaw ? "" : rawMaterialResult.error ? `Raw Material Stock could not be loaded: ${rawMaterialResult.error.message}` : "",
      ].filter(Boolean);
      const groupMarkup = (title, sourceName, items, canRead, result, configured) => {
        let content;
        if (!canRead) content = `<p class="home-low-stock-note">${sourceName} access required.</p>`;
        else if (result.error) content = `<p class="home-low-stock-error">${escapeHtml(`${sourceName} could not be loaded: ${result.error.message}`)}</p>`;
        else if (!configured) content = `<p class="home-low-stock-note">Set positive Minimum Stock Level values in ${sourceName} to enable alerts.</p>`;
        else if (!items.length) content = '<p class="home-low-stock-note">No items are below minimum stock.</p>';
        else content = `<ul>${items.map((item) => `<li><span>${escapeHtml(item.name)}</span><strong>${escapeHtml(Number(item.closing).toLocaleString("en-IN", { maximumFractionDigits: 3 }))} / ${escapeHtml(Number(item.minimum).toLocaleString("en-IN", { maximumFractionDigits: 3 }))}${item.unit ? ` ${escapeHtml(item.unit)}` : ""}</strong></li>`).join("")}</ul>`;
        return `<div class="home-low-stock-group"><h3>${title}</h3>${content}</div>`;
      };
      document.querySelector("#home-low-stock-count").textContent = lowStockCount
        ? `${lowStockCount} low`
        : !canReadProduct && !canReadRaw
          ? "Restricted"
          : sourceErrors.length
            ? "Check access"
            : (canReadProduct && !lowStock.productsConfigured)
              || (canReadRaw && !lowStock.rawMaterialsConfigured)
              ? "Setup needed"
              : canReadProduct && canReadRaw ? "All stocked" : "Partial access";
      document.querySelector("#home-low-stock-content").innerHTML = [
        groupMarkup("Finished goods", "Product Master", lowStock.products, canReadProduct, productResult, lowStock.productsConfigured),
        groupMarkup("Raw materials", "Raw Material Stock", lowStock.rawMaterials, canReadRaw, rawMaterialResult, lowStock.rawMaterialsConfigured),
      ].join("");
    } catch (error) {
      document.querySelector("#home-low-stock-count").textContent = "Unavailable";
      document.querySelector("#home-low-stock-content").innerHTML =
        `<p class="home-low-stock-error">Low-stock alerts could not be calculated: ${escapeHtml(error.message)}</p>`;
      showToast(`Could not calculate low-stock alerts: ${error.message}`, true);
    }
  } catch (error) {
    errorElement.textContent = `Summary could not be loaded: ${error.message}`;
    showToast(`Could not load home summary: ${error.message}`, true);
  } finally {
    if (button.isConnected) {
      button.disabled = false;
      button.textContent = "Refresh figures";
    }
  }
}

async function showDashboard() {
  if (!state.isOwner && !state.allowedPages.includes("business_dashboard")) {
    showHomePage();
    showToast("You do not have access to the Business Dashboard.", true);
    return;
  }
  stopSheetListener();
  state.sheetId = "";
  state.dashboardConfig = null;
  state.dashboardSourceData = null;
  const dashboardLinks = [
    ["sales", "Sales"],
    ["material_purchase", "Purchases"],
    ["expenses", "Expenses"],
    ["product_master", "Product Master"],
    ["rawmaterial_stock", "Raw Material Stock"],
    ["Day_status", "Daily Status"],
  ].filter(([sheetId]) => state.isOwner || state.allowedPages.includes(sheetId));
  setActiveNav("dashboard");
  document.querySelector("#crumb-current").textContent = "Dashboard";
  document.querySelector("#add-row-button").hidden = true;
  document.querySelector("#page-content").innerHTML = `
    <div class="dashboard-finance-page">
      <div class="page-heading dashboard-finance-heading"><div><p class="eyebrow">FINANCIAL OVERVIEW</p><h1>Business Dashboard</h1><p class="muted">Live balances and workbook capital entries, all in one view.</p></div><div class="dashboard-heading-actions"><span class="date-pill" id="dashboard-date"></span><button class="button button-primary" id="dashboard-edit" disabled>Edit manual values</button></div></div>
      <div class="dashboard-finance-grid">
        <section class="panel dashboard-finance-panel"><div class="dashboard-panel-heading"><div><h2>Capital and investment</h2><p>Carried-over dated entries</p></div><strong id="capital-total" class="dashboard-total"></strong></div><div class="dashboard-table-wrap"><table class="dashboard-table capital-table"><thead><tr><th>Date</th><th>Type</th><th>Particulars</th><th class="numeric-cell">Amount</th></tr></thead><tbody id="capital-entry-rows"><tr><td colspan="4" class="dashboard-loading">Loading entries…</td></tr></tbody></table></div></section>
        <section class="panel dashboard-finance-panel"><div class="dashboard-panel-heading"><div><h2>Financial summary</h2><p>Live register values and editable workbook inputs</p></div><span class="live-indicator">Live</span></div><div class="dashboard-table-wrap"><table class="dashboard-table summary-table"><thead><tr><th>Particulars</th><th class="numeric-cell">Value</th><th class="numeric-cell">Adjustment</th><th class="numeric-cell">Actual</th></tr></thead><tbody id="financial-summary-rows"><tr><td colspan="4" class="dashboard-loading">Loading financial summary…</td></tr></tbody><tfoot id="financial-summary-footer"></tfoot></table></div></section>
      </div>
      ${dashboardLinks.length ? `<div class="dashboard-quick-links"><span>Registers</span>${dashboardLinks.map(([sheetId, label]) => `<button data-open="${sheetId}">${label}</button>`).join("")}</div>` : ""}
    </div>`;
  document.querySelectorAll("[data-open]").forEach((button) => button.addEventListener("click", () => navigateToSheet(button.dataset.open)));
  document.querySelector("#dashboard-edit").addEventListener("click", openDashboardEditor);
  await updateDashboard();
}

async function updateDashboard() {
  try {
    const settingsRef = doc(db, "app_settings", "dashboard");
    const settingsSnapshot = await getDoc(settingsRef);
    if (state.sheetId !== "") return;
    if (settingsSnapshot.exists()) {
      state.dashboardConfig = mergeDashboardConfig(settingsSnapshot.data());
    } else {
      state.dashboardConfig = defaultDashboardConfig();
      if (state.isOwner) await setDoc(settingsRef, state.dashboardConfig);
    }
    const [
      salesHeaders,
      expenseHeaders,
      productHeaders,
      stockHeaders,
      purchaseHeaders,
      oldCreditHeaders,
    ] = await Promise.all([
      getPageHeaders("sales", ensureSalesRegisterSchema),
      getPageHeaders("expenses", ensureExpenseRegisterSchema),
      getPageHeaders("product_master", ensureProductMasterClosingStockSchema),
      getPageHeaders("rawmaterial_stock", ensureRawMaterialStockSchema),
      getPageHeaders("material_purchase", ensurePurchaseRegisterSchema),
      getPageHeaders("old_credits", ensureOldCreditsSchema),
    ]);
    if (state.sheetId !== "") return;
    if (state.isOwner) {
      await Promise.all([syncProductClosingStock(), reconcileRawMaterialStock()]);
    }
    state.dashboardSourceData = {
      salesHeaders,
      expenseHeaders,
      productHeaders,
      stockHeaders,
      purchaseHeaders,
      oldCreditHeaders,
      pinnedProductRowId: (await getDoc(doc(db, "sheets", "product_master"))).data()?.pinnedRowId ?? "",
    };
    const rowCollections = {
      salesRows: "sales",
      expenseRows: "expenses",
      productRows: "product_master",
      stockRows: "rawmaterial_stock",
      purchaseRows: "material_purchase",
      oldCreditRows: "old_credits",
    };
    Object.entries(rowCollections).forEach(([key, sheetId]) => {
      state.dashboardUnsubscribes.push(onSnapshot(
        collection(db, "sheets", sheetId, "rows"),
        (snapshot) => {
          if (state.sheetId !== "") return;
          state.dashboardSourceData[key] = snapshot.docs.map((row) => ({ id: row.id, ...row.data() }));
          renderFinanceDashboard();
        },
        (error) => showToast(`Could not update dashboard data: ${error.message}`, true),
      ));
    });
    state.dashboardUnsubscribes.push(onSnapshot(
      settingsRef,
      (snapshot) => {
        if (state.sheetId !== "" || !snapshot.exists()) return;
        state.dashboardConfig = mergeDashboardConfig(snapshot.data());
        renderFinanceDashboard();
      },
      (error) => showToast(`Could not update dashboard settings: ${error.message}`, true),
    ));
  } catch (error) {
    const rows = document.querySelector("#financial-summary-rows");
    if (rows) rows.innerHTML = `<tr><td colspan="4" class="dashboard-error">${escapeHtml(error.message)}</td></tr>`;
    showToast(`Could not load dashboard: ${error.message}`, true);
  }
}

async function showUserManagement() {
  stopSheetListener();
  state.sheetId = "users";
  setActiveNav("users");
  document.querySelector("#crumb-current").textContent = "User Management";
  document.querySelector("#add-row-button").hidden = true;
  document.querySelector("#page-content").innerHTML = `
    <div class="page-heading"><div><p class="eyebrow">ADMINISTRATION</p><h1>User Management</h1><p class="muted">Invite staff and control which registers they can access.</p></div><button id="add-user-button" class="button button-primary" type="button">＋ Add user</button></div>
    <section class="panel user-management-panel"><div class="user-management-heading"><div><h2>Team access</h2><p>Invited users receive an email sign-in link and set their own password. Start <code>npm run auth-link-helper</code> before copying links or removing Firebase sign-in accounts.</p></div><button id="reload-users" class="button button-secondary" type="button">Refresh</button></div><div id="managed-users-content" class="user-management-content"><div class="table-loading"><span class="spinner"></span>Loading users…</div></div></section>`;
  document.querySelector("#add-user-button").addEventListener("click", () => openUserEditor());
  document.querySelector("#reload-users").addEventListener("click", refreshManagedUsers);
  await refreshManagedUsers();
}

async function refreshManagedUsers() {
  const container = document.querySelector("#managed-users-content");
  if (!container || state.sheetId !== "users") return;
  container.innerHTML = `<div class="table-loading"><span class="spinner"></span>Loading users…</div>`;
  try {
    const snapshot = await getDocs(collection(db, "user_access"));
    if (state.sheetId !== "users") return;
    renderManagedUsers(snapshot.docs.map((item) => {
      const data = item.data();
      return {
        email: data.email ?? item.id,
        allowedPages: data.allowedPages ?? [],
        status: data.status ?? "inactive",
        passwordSetupComplete: data.passwordSetupComplete === true,
      };
    }));
  } catch (error) {
    if (state.sheetId !== "users") return;
    container.innerHTML = `<div class="user-management-error">Users could not be loaded: ${escapeHtml(error.message)}</div>`;
    showToast(`Could not load users: ${error.message}`, true);
  }
}

function renderManagedUsers(users) {
  const container = document.querySelector("#managed-users-content");
  if (!container || state.sheetId !== "users") return;
  container.innerHTML = users.length
    ? `<div class="user-management-table-wrap"><table class="user-management-table"><thead><tr><th>Email address</th><th>Register access</th><th>Status</th><th>Actions</th></tr></thead><tbody>${users.map((user) => {
      const pageLabels = (user.allowedPages ?? [])
        .filter((page) => page !== "home")
        .map((page) => page === "dashboard"
          ? "Legacy dashboard (inactive)"
          : USER_MANAGEABLE_PAGES.find((item) => item.id === page)?.label ?? page);
      return `<tr><td class="user-email-cell">${escapeHtml(user.email)}</td><td>${pageLabels.length ? pageLabels.map((label) => `<span class="user-access-chip">${escapeHtml(label)}</span>`).join("") : '<span class="user-no-pages">Home only</span>'}</td><td><span class="user-status ${user.status === "active" ? "active" : "inactive"}">${user.status === "active" ? "Active" : "Inactive"}</span></td><td class="user-actions"><button class="text-button" type="button" data-edit-user="${escapeHtml(user.email)}">Edit access</button>${user.status === "active" ? `<button class="text-button" type="button" data-resend-invite="${escapeHtml(user.email)}">Send sign-in link</button><button class="text-button" type="button" data-copy-user-link="${escapeHtml(user.email)}">Copy link</button><button class="text-button" type="button" data-toggle-user="${escapeHtml(user.email)}">Deactivate</button>` : `<button class="text-button" type="button" data-toggle-user="${escapeHtml(user.email)}">Reactivate</button>`}<button class="text-button user-delete-button" type="button" data-delete-user="${escapeHtml(user.email)}">Remove</button></td></tr>`;
    }).join("")}</tbody></table></div>`
    : `<div class="user-management-empty"><span class="empty-icon">♙</span><h3>No invited users yet</h3><p>Add an email address to send a secure sign-in link and choose page access.</p><button class="button button-primary" type="button" id="empty-add-user">＋ Add first user</button></div>`;
  container.querySelector("#empty-add-user")?.addEventListener("click", () => openUserEditor());
  container.querySelectorAll("[data-edit-user]").forEach((button) =>
    button.addEventListener("click", () => openUserEditor(users.find((user) => user.email === button.dataset.editUser))),
  );
  container.querySelectorAll("[data-resend-invite]").forEach((button) =>
    button.addEventListener("click", () => sendUserSetupLink(users.find((user) => user.email === button.dataset.resendInvite))),
  );
  container.querySelectorAll("[data-copy-user-link]").forEach((button) =>
    button.addEventListener("click", () => copyUserActionLink(
      users.find((user) => user.email === button.dataset.copyUserLink),
      button,
    )),
  );
  container.querySelectorAll("[data-toggle-user]").forEach((button) =>
    button.addEventListener("click", () => toggleManagedUser(users.find((user) => user.email === button.dataset.toggleUser), button),
    ),
  );
  container.querySelectorAll("[data-delete-user]").forEach((button) =>
    button.addEventListener("click", () => deleteManagedUser(users.find((user) => user.email === button.dataset.deleteUser), button),
    ),
  );
}

function openUserEditor(user = null) {
  if (!state.isOwner) return;
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.innerHTML = `<section class="modal-card user-editor-modal" role="dialog" aria-modal="true" aria-labelledby="user-editor-title">
    <div class="modal-heading"><div><p class="eyebrow">USER ACCESS</p><h2 id="user-editor-title">${user ? "Edit page access" : "Invite a user"}</h2><p class="muted">Checked registers allow the user to view and manage their records.</p></div><button type="button" class="icon-button" data-close-user-editor aria-label="Close">×</button></div>
    <form id="user-editor-form">
      <label class="user-editor-email">${user ? "Email address" : "User email address"}<input name="email" type="email" autocomplete="email" value="${escapeHtml(user?.email ?? "")}" ${user ? "readonly" : "required"} placeholder="name@business.com"></label>
      <div class="home-access-note"><strong>Home is always available</strong><span>Each summary figure appears only when its source-register access is granted.</span></div>
      <div class="home-access-note"><strong>Business Dashboard access includes financial data</strong><span>It grants read access to source registers and lets the user edit dashboard capital entries and manual values.</span></div>
      <div class="home-access-note"><strong>Order visibility is separate from Order Management</strong><span>Grant “View all orders” to let this user see orders created by other salespeople. Without it, they can see only their own orders.</span></div>
      <fieldset class="user-access-fieldset"><legend>Register page permissions</legend><div class="user-access-checkbox-grid">${USER_MANAGEABLE_PAGES.map((page) => `<label class="user-access-option"><input type="checkbox" data-access-page="${escapeHtml(page.id)}" ${(user?.allowedPages ?? []).includes(page.id) ? "checked" : ""}><span>${escapeHtml(page.label)}</span></label>`).join("")}</div></fieldset>
      <p id="user-editor-error" class="error-message" role="alert"></p>
      <div class="modal-actions"><button type="button" class="button button-secondary" data-close-user-editor>Cancel</button><button type="submit" class="button button-primary">${user ? "Save access" : "Create invitation"}</button></div>
    </form>
  </section>`;
  document.body.appendChild(backdrop);
  backdrop.querySelectorAll("[data-close-user-editor]").forEach((button) => button.addEventListener("click", () => backdrop.remove()));
  backdrop.addEventListener("click", (event) => { if (event.target === backdrop) backdrop.remove(); });
  backdrop.querySelector("#user-editor-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim().toLowerCase();
    const allowedPages = [...backdrop.querySelectorAll("[data-access-page]:checked")].map((input) => input.dataset.accessPage);
    const submit = event.currentTarget.querySelector('[type="submit"]');
    const errorElement = backdrop.querySelector("#user-editor-error");
    submit.disabled = true;
    errorElement.textContent = "";
    try {
      if (user) {
        await updateDoc(doc(db, "user_access", user.email), {
          allowedPages,
          updatedAt: serverTimestamp(),
        });
        backdrop.remove();
        showToast("User page access updated.");
      } else {
        if (!email || email === ownerEmail) throw new Error("Enter a team member email address, not the owner account.");
        const accessRef = doc(db, "user_access", email);
        await runTransaction(db, async (transaction) => {
          const existing = await transaction.get(accessRef);
          if (existing.exists()) throw new Error("This email already has an access record. Edit or reactivate it instead.");
          transaction.set(accessRef, {
            email,
            allowedPages: [...new Set(allowedPages)],
            status: "active",
            passwordSetupComplete: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        });
        let emailError = "";
        try {
          await sendInviteSignInLink(email);
        } catch (error) {
          emailError = error.message;
        }
        backdrop.remove();
        if (emailError) {
          showToast(`Invitation saved, but Firebase could not send the email link: ${emailError}. Use Copy link to copy it without sending email.`, true);
        } else {
          showToast(`Sign-in link sent to ${email}.`);
        }
      }
      await refreshManagedUsers();
    } catch (error) {
      errorElement.textContent = error.message;
      submit.disabled = false;
    }
  });
}

async function sendUserSetupLink(user) {
  if (!user?.email || user.status !== "active") return;
  try {
    await sendInviteSignInLink(user.email);
    showToast(`Sign-in link sent to ${user.email}.`);
  } catch (error) {
    showToast(`Could not send the sign-in link: ${error.message}`, true);
  }
}

async function requestLocalAuthHelper(route, payload) {
  if (!auth.currentUser) throw new Error("Sign in as the owner and retry.");
  const idToken = await getIdToken(auth.currentUser);
  let response;
  try {
    response = await fetch(`http://127.0.0.1:38761${route}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${idToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error("The local account helper is not reachable. Start `npm run auth-link-helper` in the project folder and retry.");
  }
  const result = await response.json();
  if (!response.ok) {
    throw new Error(result.error ?? `The local helper returned status ${response.status}.`);
  }
  return result;
}

async function copyUserActionLink(user, button) {
  if (!state.isOwner || !user?.email || user.status !== "active") return;
  button.disabled = true;
  try {
    const result = await requestLocalAuthHelper("/api/copy-auth-link", {
      email: user.email,
      type: user.passwordSetupComplete ? "reset" : "setup",
    });
    if (result.copied !== true) throw new Error("The local helper did not confirm that the link was copied.");
    const linkType = result.type === "reset" ? "Password reset link" : "Setup link";
    showToast(`${linkType} copied for ${user.email}. No email was sent.`);
  } catch (error) {
    showToast(`Could not copy the link: ${error.message}`, true);
  } finally {
    button.disabled = false;
  }
}

async function toggleManagedUser(user, button) {
  if (!user?.email) return;
  const nextStatus = user.status === "active" ? "inactive" : "active";
  if (nextStatus === "inactive" && !window.confirm(`Deactivate ${user.email}? They will be signed out and lose ERP access.`)) return;
  button.disabled = true;
  try {
    await updateDoc(doc(db, "user_access", user.email), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    showToast(nextStatus === "active" ? `Reactivated ${user.email}.` : `Deactivated ${user.email}.`);
    await refreshManagedUsers();
  } catch (error) {
    button.disabled = false;
    showToast(`Could not update access: ${error.message}`, true);
  }
}

async function deleteManagedUser(user, button) {
  if (!state.isOwner || !user?.email || !window.confirm(
    `Remove ${user.email}? This revokes ERP access and deletes their Firebase sign-in account. The local account helper must be running.`,
  )) return;
  button.disabled = true;
  let accessRevoked = false;
  let authAccountDeleted = false;
  try {
    await updateDoc(doc(db, "user_access", user.email), {
      status: "inactive",
      updatedAt: serverTimestamp(),
    });
    accessRevoked = true;
    const result = await requestLocalAuthHelper("/api/delete-auth-account", { email: user.email });
    if (result.deleted !== true) throw new Error("The local helper did not confirm that the Firebase account was deleted.");
    authAccountDeleted = true;
    await deleteDoc(doc(db, "user_access", user.email));
    showToast(`Removed ${user.email} and deleted their Firebase sign-in account.`);
    await refreshManagedUsers();
  } catch (error) {
    button.disabled = false;
    if (accessRevoked) await refreshManagedUsers();
    const message = !accessRevoked
      ? `Could not revoke ERP access for ${user.email}: ${error.message}`
      : authAccountDeleted
        ? `ERP access and Firebase sign-in are revoked, but the user record could not be removed: ${error.message}`
        : `ERP access is revoked, but the Firebase sign-in account could not be deleted: ${error.message}. The user record is inactive; start the local helper and retry Remove.`;
    showToast(message, true);
  }
}

function mergeDashboardConfig(savedConfig) {
  const defaults = defaultDashboardConfig();
  const savedManual = savedConfig.manualValues ?? {};
  return {
    ...defaults,
    ...savedConfig,
    capitalEntries: Array.isArray(savedConfig.capitalEntries) ? savedConfig.capitalEntries : defaults.capitalEntries,
    manualValues: {
      ...defaults.manualValues,
      ...savedManual,
      companyMoneyWithVikas: { ...defaults.manualValues.companyMoneyWithVikas, ...savedManual.companyMoneyWithVikas },
      bhagvanSirPayment: { ...defaults.manualValues.bhagvanSirPayment, ...savedManual.bhagvanSirPayment },
      rent: { ...defaults.manualValues.rent, ...savedManual.rent },
      salaries: { ...defaults.manualValues.salaries, ...savedManual.salaries },
      power: { ...defaults.manualValues.power, ...savedManual.power },
    },
  };
}

function renderFinanceDashboard() {
  if (!state.dashboardConfig || !state.dashboardSourceData || state.sheetId !== "") return;
  const rowKeys = ["salesRows", "expenseRows", "productRows", "stockRows", "purchaseRows", "oldCreditRows"];
  if (rowKeys.some((key) => !Array.isArray(state.dashboardSourceData[key]))) return;
  try {
    const summary = buildDashboardSummary({
      config: state.dashboardConfig,
      ...state.dashboardSourceData,
      now: new Date(),
    });
    document.querySelector("#dashboard-date").textContent = `As of ${new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}`;
    document.querySelector("#capital-total").textContent = money(summary.capitalInvestment);
    document.querySelector("#capital-entry-rows").innerHTML = summary.capitalEntries.length
      ? summary.capitalEntries.map((entry) => `<tr><td>${escapeHtml(formatDashboardDate(entry.date))}</td><td>${escapeHtml(entry.type)}</td><td>${escapeHtml(entry.subtype)}</td><td class="numeric-cell">${preciseMoney(entry.amount)}</td></tr>`).join("")
      : `<tr><td colspan="4" class="dashboard-empty">No capital or investment entries.</td></tr>`;
    document.querySelector("#financial-summary-rows").innerHTML = summary.rows.map((row) =>
      `<tr title="${escapeHtml(row.formula)}"><td>${escapeHtml(row.label)}</td><td class="numeric-cell">${preciseMoney(row.value)}</td><td class="numeric-cell">${preciseMoney(row.adjustment)}</td><td class="numeric-cell actual-cell">${preciseMoney(row.actual)}</td></tr>`,
    ).join("");
    document.querySelector("#financial-summary-footer").innerHTML = `
      <tr class="dashboard-total-row"><th>Grand Total</th><td></td><td></td><th class="numeric-cell">${preciseMoney(summary.grandTotal)}</th></tr>
      <tr><th>Investment Base</th><td></td><td></td><th class="numeric-cell">${preciseMoney(summary.investmentBase)}</th></tr>
      <tr class="dashboard-pnl-row"><th>Profit / (Loss)</th><td></td><td></td><th class="numeric-cell">${preciseMoney(summary.pnl)}</th></tr>`;
    document.querySelector("#dashboard-edit").disabled = false;
  } catch (error) {
    document.querySelector("#financial-summary-rows").innerHTML = `<tr><td colspan="4" class="dashboard-error">${escapeHtml(error.message)}</td></tr>`;
    showToast(`Could not calculate dashboard: ${error.message}`, true);
  }
}

function formatDashboardDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ""));
  return match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "2-digit" })
    : String(value ?? "");
}

const DASHBOARD_MANUAL_FIELDS = [
  ["companyMoneyWithVikas.value", "Company money with Vikas"],
  ["companyMoneyWithVikas.adjustment", "Vikas adjustment"],
  ["purchaseAdvanceAdjustment", "Purchase advance adjustment"],
  ["bhagvanSirPayment.value", "Bhagvan sir payment"],
  ["bhagvanSirPayment.adjustment", "Bhagvan sir adjustment"],
  ["purchaseCreditAdjustment", "Purchase credit adjustment"],
  ["rent.monthlyBudget", "Rent monthly budget"],
  ["rent.adjustment", "Rent adjustment"],
  ["salaries.monthlyBudget", "Salaries monthly budget"],
  ["salaries.adjustment", "Salaries adjustment"],
  ["power.monthlyBudget", "Power monthly budget"],
  ["power.adjustment", "Power adjustment"],
  ["investmentBase", "Investment base"],
];

function dashboardConfigValue(config, path) {
  return path.split(".").reduce((value, key) => value?.[key], config.manualValues);
}

function openDashboardEditor() {
  if (!state.dashboardConfig || (!state.isOwner && !state.allowedPages.includes("business_dashboard"))) return;
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.innerHTML = `<section class="modal-card dashboard-editor-modal" role="dialog" aria-modal="true" aria-labelledby="dashboard-editor-title">
    <div class="modal-heading"><div><p class="eyebrow">DASHBOARD SETTINGS</p><h2 id="dashboard-editor-title">Edit manual values</h2><p class="muted">Live register totals are calculated automatically and cannot be edited here.</p></div><button type="button" class="icon-button" data-close-dashboard-editor aria-label="Close">×</button></div>
    <form id="dashboard-editor-form">
      <div class="dashboard-editor-group"><div class="dashboard-editor-group-heading"><h3>Capital and investment entries</h3><button type="button" id="dashboard-add-capital" class="text-button">+ Add entry</button></div><div class="dashboard-editor-table-wrap"><table class="dashboard-editor-table"><thead><tr><th>Date</th><th>Type</th><th>Particulars</th><th>Amount (₹)</th><th></th></tr></thead><tbody id="dashboard-editor-capital-rows"></tbody></table></div></div>
      <div class="dashboard-editor-group"><h3>Workbook manual inputs</h3><div class="dashboard-editor-fields">${DASHBOARD_MANUAL_FIELDS.map(([path, label]) => `<label>${escapeHtml(label)}<input type="number" step="any" data-dashboard-path="${escapeHtml(path)}" value="${escapeHtml(dashboardConfigValue(state.dashboardConfig, path))}" required></label>`).join("")}</div></div>
      <p class="dashboard-editor-error" id="dashboard-editor-error" role="alert"></p>
      <div class="modal-actions"><button type="button" class="button button-secondary" data-close-dashboard-editor>Cancel</button><button type="submit" class="button button-primary">Save dashboard values</button></div>
    </form>
  </section>`;
  document.body.appendChild(backdrop);

  const capitalRows = backdrop.querySelector("#dashboard-editor-capital-rows");
  const addCapitalRow = (entry = {}) => {
    const row = document.createElement("tr");
    row.dataset.capitalEntry = "true";
    row.innerHTML = `<td><input type="date" data-capital-field="date" value="${escapeHtml(entry.date ?? "")}" required></td><td><input data-capital-field="type" value="${escapeHtml(entry.type ?? "")}" required></td><td><input data-capital-field="subtype" value="${escapeHtml(entry.subtype ?? "")}" required></td><td><input type="number" step="any" data-capital-field="amount" value="${escapeHtml(entry.amount ?? 0)}" required></td><td><button type="button" class="icon-button dashboard-remove-entry" aria-label="Remove entry">×</button></td>`;
    row.querySelector(".dashboard-remove-entry").addEventListener("click", () => row.remove());
    capitalRows.appendChild(row);
  };
  state.dashboardConfig.capitalEntries.forEach(addCapitalRow);
  backdrop.querySelector("#dashboard-add-capital").addEventListener("click", () => addCapitalRow({ date: new Date().toISOString().slice(0, 10), type: "investment", subtype: "", amount: 0 }));
  backdrop.querySelectorAll("[data-close-dashboard-editor]").forEach((button) => button.addEventListener("click", () => backdrop.remove()));
  backdrop.addEventListener("click", (event) => { if (event.target === backdrop) backdrop.remove(); });
  backdrop.querySelector("#dashboard-editor-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const errorElement = backdrop.querySelector("#dashboard-editor-error");
    errorElement.textContent = "";
    try {
      const nextConfig = {
        capitalEntries: [...capitalRows.querySelectorAll("[data-capital-entry]")].map((row) => ({
          date: row.querySelector('[data-capital-field="date"]').value,
          type: row.querySelector('[data-capital-field="type"]').value.trim(),
          subtype: row.querySelector('[data-capital-field="subtype"]').value.trim(),
          amount: Number(row.querySelector('[data-capital-field="amount"]').value),
        })),
        manualValues: {
          companyMoneyWithVikas: {},
          bhagvanSirPayment: {},
          rent: {},
          salaries: {},
          power: {},
        },
      };
      backdrop.querySelectorAll("[data-dashboard-path]").forEach((input) => {
        const path = input.dataset.dashboardPath.split(".");
        let target = nextConfig.manualValues;
        path.slice(0, -1).forEach((key) => { target = target[key] ?? (target[key] = {}); });
        target[path[path.length - 1]] = Number(input.value);
      });
      if (nextConfig.capitalEntries.some((entry) => !entry.date || !entry.type || !entry.subtype || !Number.isFinite(entry.amount))) {
        throw new Error("Complete each capital entry with a date, type, particulars, and valid amount.");
      }
      await setDoc(doc(db, "app_settings", "dashboard"), nextConfig);
      state.dashboardConfig = nextConfig;
      renderFinanceDashboard();
      backdrop.remove();
      showToast("Dashboard values saved.");
    } catch (error) {
      errorElement.textContent = error.message;
    }
  });
}

function sumColumn(rows, headers, candidates) {
  const index = findColumn(headers, candidates);
  if (index < 0) return 0;
  return rows.reduce((total, row) => total + (Number(String(row.cells[index] ?? "").replace(/[^\d.-]/g, "")) || 0), 0);
}

function statusQuantity(value, unit = "") {
  if (value === null || value === undefined) return "Not available";
  return `${Number(value).toLocaleString("en-IN", { maximumFractionDigits: 3 })}${unit ? ` ${unit}` : ""}`;
}

function renderDailyStatusReport(report) {
  const page = document.querySelector("#page-content");
  if (!page) return;
  const reportDate = new Date(`${report.asOfDate}T00:00:00`).toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const reportTable = (headers, rows, emptyText, numericColumns = []) => `
    <div class="daily-status-table-wrap">
      <table class="daily-status-table">
        <thead><tr>${headers.map((header) => `<th scope="col">${escapeHtml(header)}</th>`).join("")}</tr></thead>
        <tbody>${rows.length
          ? rows.map((row) => `<tr>${row.map((value, index) =>
            `<td class="${numericColumns.includes(index) ? "numeric" : ""}">${escapeHtml(value)}</td>`,
          ).join("")}</tr>`).join("")
          : `<tr><td class="daily-status-empty" colspan="${headers.length}">${escapeHtml(emptyText)}</td></tr>`}</tbody>
      </table>
    </div>`;
  const balanceRows = [
    ...report.products.map((product) => [
      "Product stock",
      product.name,
      "—",
      statusQuantity(product.stock),
      product.unit || "—",
    ]),
    ...report.rawMaterials.map((material) => [
      "Raw material",
      material.material,
      material.category || "—",
      statusQuantity(material.stock),
      material.unit || "—",
    ]),
  ];
  page.innerHTML = `
    <div class="page-heading daily-status-heading">
      <div><p class="eyebrow">DAILY BUSINESS REPORT</p><h1>Daily Status</h1><p class="muted">Stocks are through the prior day; credits and liquidity use all current records.</p></div>
      <div class="daily-status-heading-actions">
        <div class="date-pill"><span>Report date</span><strong>${escapeHtml(reportDate)}</strong></div>
        <button id="daily-status-print" class="button button-secondary" type="button">Print / Save PDF (A4)</button>
      </div>
    </div>
    <section class="daily-status-overview" aria-labelledby="daily-status-overview-title">
      <div class="daily-status-overview-heading"><p class="eyebrow">KEY FIGURES</p><h2 id="daily-status-overview-title">Statistics summary</h2></div>
      ${reportTable(
    ["Statistic", "Value"],
    [
      ["Report date", reportDate],
      ["Finished products", `${report.products.length.toLocaleString("en-IN")} stock lines`],
      ["Raw materials", `${report.rawMaterials.length.toLocaleString("en-IN")} stock lines`],
      ["Total customer credits (live)", preciseMoney(report.totalCredits)],
      ["Liquidity (live)", report.liquidity === null ? "Not available before 1 December 2026" : preciseMoney(report.liquidity)],
    ],
    "No summary values are available.",
  )}
    </section>
    <section class="daily-status-section">
      <div class="daily-status-section-heading"><div><p class="eyebrow">DAILY BALANCES</p><h2>Product and raw-material stocks</h2></div><span>${balanceRows.length.toLocaleString("en-IN")} entries</span></div>
      ${reportTable(["Register", "Item", "Category", "Closing Stock", "Unit"], balanceRows, "No stock records are available.", [3])}
    </section>`;
  page.querySelector("#daily-status-print").addEventListener("click", () => window.print());
}

function cellByName(cells, headers, candidates) {
  const index = findColumn(headers, candidates);
  return index < 0 ? "" : cells[index] ?? "";
}

function findColumn(headers, candidates) {
  return headers.findIndex((header) => candidates.some((candidate) =>
    String(header).toLowerCase().replace(/[*_]/g, "").includes(candidate),
  ));
}

function normalizedHeader(header) {
  return String(header ?? "").toLowerCase().replace(/[*_]/g, " ").replace(/\s+/g, " ").trim();
}

function registerDateColumnIndex(sheetId, headers) {
  if (sheetId === "sales") return salesColumnIndices(headers).saleDate;
  if (sheetId === "Satistics") return 0;
  if (sheetId === "material_purchase") return purchaseColumnIndex(headers, ["date"]);
  if (sheetId === "expenses") {
    return headers.findIndex((header) => ["expense date", "date"].includes(normalizedHeader(header)));
  }
  if (sheetId === "material_usage") return purchaseColumnIndex(headers, ["usage_date", "usage date", "date"]);
  if (sheetId === "transport") return transportColumnIndices(headers).date;
  if (sheetId === "production") {
    return headers.findIndex((header) => ["date", "production date"].includes(normalizedHeader(header)));
  }
  return -1;
}

function salesColumnIndices(headers) {
  const saleDate = headers.findIndex((header) => normalizedHeader(header) === "sale date");
  const saleId = headers.findIndex((header) => normalizedHeader(header) === "sale id");
  let customer = findColumn(headers, ["customer name"]);
  if (customer < 0) customer = findColumn(headers, ["customer"]);
  return {
    saleDate,
    saleId,
    customer,
    quantity: findColumn(headers, ["quantity"]),
    pricePerCase: findColumn(headers, ["price per case"]),
    total: findColumn(headers, ["total"]),
    cash: findColumn(headers, ["cash"]),
    online: findColumn(headers, ["online"]),
    paidAmount: findColumn(headers, ["paid amount"]),
    remainingAmount: findColumn(headers, ["remaining amount"]),
    status: headers.findIndex((header) => normalizedHeader(header) === "status"),
    transport: headers.findIndex((header) => normalizedHeader(header) === "transport"),
  };
}

function withCalculatedSaleAmounts(cells, indexes) {
  const updatedCells = [...cells];
  const amountIndexes = [
    indexes.quantity,
    indexes.pricePerCase,
    indexes.total,
    indexes.cash,
    indexes.online,
    indexes.paidAmount,
    indexes.remainingAmount,
  ];
  if (amountIndexes.every((index) => index >= 0)) {
    const amounts = calculateSaleAmounts(
      updatedCells[indexes.quantity],
      updatedCells[indexes.pricePerCase],
      updatedCells[indexes.cash],
      updatedCells[indexes.online],
    );
    updatedCells[indexes.total] = amounts.total;
    updatedCells[indexes.paidAmount] = amounts.paidAmount;
    updatedCells[indexes.remainingAmount] = amounts.remainingAmount;
  }
  if (indexes.status >= 0 && indexes.remainingAmount >= 0) {
    updatedCells[indexes.status] = saleStatusForRemainingAmount(updatedCells[indexes.remainingAmount]);
  }
  if (indexes.transport >= 0) {
    updatedCells[indexes.transport] = saleTransportValue(updatedCells[indexes.transport]);
  }
  return updatedCells;
}

async function ensureSalesRegisterSchema(existingHeaders) {
  if (!existingHeaders.length) return existingHeaders;
  const dateIndex = existingHeaders.findIndex((header) =>
    ["sale date", "date"].includes(normalizedHeader(header)),
  );
  const saleIdIndex = existingHeaders.findIndex((header) => normalizedHeader(header) === "sale id");
  const firstHeader = normalizedHeader(existingHeaders[0]);
  const dateSourceIndex = dateIndex >= 0
    ? dateIndex
    : ["", "column 1"].includes(firstHeader)
      ? 0
      : -1;
  const rowsSnapshot = await getDocs(collection(db, "sheets", "sales", "rows"));
  if (rowsSnapshot.size > 499) {
    throw new Error("The Sales register has too many rows for the automatic column update.");
  }
  const headers = [
    "Sale Date *",
    "Sale ID",
    ...existingHeaders.filter((header, index) =>
      index !== dateSourceIndex
      && index !== saleIdIndex
      && normalizedHeader(header) !== "status"
      && normalizedHeader(header) !== "transport",
    ).map((header) => normalizedHeader(header) === "update date" ? "Update Date" : header),
  ];
  let salesPersonInsertIndex = -1;
  if (!headers.some((header) => normalizedHeader(header) === "sales person")) {
    const customerIndex = findColumn(headers, ["customer name", "customer"]);
    salesPersonInsertIndex = customerIndex >= 0 ? customerIndex + 1 : headers.length;
    headers.splice(salesPersonInsertIndex, 0, "Sales Person");
  }
  const remainingAmountIndex = findColumn(headers, ["remaining amount"]);
  const statusIndex = remainingAmountIndex >= 0 ? remainingAmountIndex + 1 : headers.length;
  headers.splice(statusIndex, 0, "Status");
  headers.splice(statusIndex + 1, 0, "Transport");
  const indexes = salesColumnIndices(headers);
  const headersChanged = JSON.stringify(headers) !== JSON.stringify(existingHeaders);
  const changedRows = [];
  rowsSnapshot.docs.forEach((row) => {
    const oldCells = row.data().cells ?? [];
    const dateValue = dateSourceIndex >= 0 ? saleDateInputValue(oldCells[dateSourceIndex]) : "";
    const remainingCells = oldCells.filter((_, index) =>
      index !== dateSourceIndex
      && index !== saleIdIndex
      && normalizedHeader(existingHeaders[index]) !== "status"
      && normalizedHeader(existingHeaders[index]) !== "transport",
    );
    const cells = [dateValue, "", ...remainingCells];
    if (salesPersonInsertIndex >= 0) cells.splice(salesPersonInsertIndex, 0, "");
    const oldTransportIndex = existingHeaders.findIndex((header) => normalizedHeader(header) === "transport");
    const transportValue = oldTransportIndex >= 0 ? saleTransportValue(oldCells[oldTransportIndex]) : "No";
    cells.splice(indexes.status, 0, "");
    cells.splice(indexes.transport, 0, transportValue);
    if (indexes.saleId >= 0) {
      cells[indexes.saleId] = generateSaleId(dateValue, indexes.customer >= 0 ? cells[indexes.customer] : "");
    }
    const updatedCells = withCalculatedSaleAmounts(cells, indexes);
    const saleId = String(updatedCells[indexes.saleId] ?? "").trim();
    if (JSON.stringify(updatedCells) !== JSON.stringify(oldCells) || row.data().saleId !== saleId) {
      changedRows.push({ ref: row.ref, cells: updatedCells, saleId });
    }
  });
  if (headersChanged || changedRows.length) {
    const batch = writeBatch(db);
    const updatedAt = new Date().toISOString();
    changedRows.forEach(({ ref, cells, saleId }) => batch.update(ref, { cells, saleId, updatedAt }));
    if (headersChanged) batch.set(doc(db, "sheets", "sales"), { headers, updatedAt }, { merge: true });
    await batch.commit();
  }
  return headers;
}

async function ensureProductionRegisterSchema(existingHeaders) {
  if (!existingHeaders.length) return existingHeaders;
  const headers = [...existingHeaders];
  let headersChanged = false;
  const dateIndex = headers.findIndex((header) => ["date", "production date"].includes(normalizedHeader(header)));
  if (dateIndex >= 0) {
    const updatedDateHeader = String(headers[dateIndex]).includes("*")
      ? "Production Date *"
      : "Production Date";
    if (headers[dateIndex] !== updatedDateHeader) {
      headers[dateIndex] = updatedDateHeader;
      headersChanged = true;
    }
  }
  const updateDateIndex = headers.findIndex((header) => normalizedHeader(header) === "update date");
  if (updateDateIndex >= 0 && headers[updateDateIndex] !== "Update Date") {
    headers[updateDateIndex] = "Update Date";
    headersChanged = true;
  }
  let shiftLeadIndex = -1;
  if (!headers.some((header) => normalizedHeader(header) === "shift lead")) {
    const productIndex = findColumn(headers, ["product name", "product"]);
    shiftLeadIndex = productIndex >= 0 ? productIndex + 1 : headers.length;
    headers.splice(shiftLeadIndex, 0, "Shift Lead");
    headersChanged = true;
  }
  if (!headersChanged) return headers;

  const rowsSnapshot = shiftLeadIndex >= 0
    ? await getDocs(collection(db, "sheets", "production", "rows"))
    : null;
  if (rowsSnapshot && rowsSnapshot.size > 499) {
    throw new Error("The Production register has too many rows for the automatic column update.");
  }
  const batch = writeBatch(db);
  const updatedAt = new Date().toISOString();
  if (rowsSnapshot) rowsSnapshot.docs.forEach((row) => {
    const cells = [...(row.data().cells ?? [])];
    cells.splice(shiftLeadIndex, 0, "");
    batch.update(row.ref, { cells, updatedAt });
  });
  batch.set(doc(db, "sheets", "production"), { headers, updatedAt }, { merge: true });
  await batch.commit();
  return headers;
}

async function ensureRawMaterialStockSchema(existingHeaders) {
  const { headers } = normalizeRawMaterialStockRow(existingHeaders, []);
  const rowsSnapshot = await getDocs(collection(db, "sheets", "rawmaterial_stock", "rows"));
  const indices = rawMaterialStockColumnIndices(headers);
  const changedRows = [];
  rowsSnapshot.docs.forEach((row) => {
    const oldCells = row.data().cells ?? [];
    const migrated = normalizeRawMaterialStockRow(existingHeaders, oldCells);
    migrated.cells[indices.value] = calculateRawMaterialValue(
      migrated.cells[indices.pricePerUnit],
      migrated.cells[indices.primaryClosingStock],
    );
    if (JSON.stringify(migrated.cells) !== JSON.stringify(oldCells)) {
      changedRows.push({ ref: row.ref, cells: migrated.cells });
    }
  });
  const headersChanged = JSON.stringify(headers) !== JSON.stringify(existingHeaders);
  if (!headersChanged && !changedRows.length) return headers;
  if (changedRows.length + Number(headersChanged) > 500) {
    throw new Error("Raw Material Stock has too many rows for the automatic column update.");
  }
  const batch = writeBatch(db);
  const updatedAt = new Date().toISOString();
  changedRows.forEach(({ ref, cells }) => batch.update(ref, { cells, updatedAt }));
  if (headersChanged) {
    batch.set(doc(db, "sheets", "rawmaterial_stock"), { headers, updatedAt }, { merge: true });
  }
  await batch.commit();
  return headers;
}

function transportColumnIndices(headers) {
  const date = headers.findIndex((header) => normalizedHeader(header) === "sale date");
  const saleId = headers.findIndex((header) => normalizedHeader(header) === "sale id");
  let party = findColumn(headers, ["party name"]);
  if (party < 0) party = findColumn(headers, ["customer"]);
  return {
    serial: findColumn(headers, ["s.no"]),
    date,
    saleId,
    party,
    amount: headers.findIndex((header) => normalizedHeader(header) === "transport amount"),
    paidAmount: headers.findIndex((header) => normalizedHeader(header) === "paid amount"),
    loadingCharge: headers.findIndex((header) => normalizedHeader(header) === "loading charge"),
    loadingPaidAmount: headers.findIndex((header) => normalizedHeader(header) === "loading paid amount"),
    status: headers.findIndex((header) => normalizedHeader(header) === "status"),
  };
}

function withCalculatedTransportStatus(cells, indexes) {
  if ([indexes.amount, indexes.paidAmount, indexes.status].some((index) => index < 0)) return cells;
  const updatedCells = [...cells];
  updatedCells[indexes.status] = calculateTransportStatus(
    updatedCells[indexes.amount],
    updatedCells[indexes.paidAmount],
  );
  return updatedCells;
}

function withCalculatedRawMaterialValue(cells, indexes) {
  if ([indexes.primaryClosingStock, indexes.pricePerUnit, indexes.value].some((index) => index < 0)) {
    throw new Error("Raw Material Stock is missing a Closing Stock, Price per Unit, or Value column.");
  }
  const updatedCells = [...cells];
  updatedCells[indexes.value] = calculateRawMaterialValue(
    updatedCells[indexes.pricePerUnit],
    updatedCells[indexes.primaryClosingStock],
  );
  return updatedCells;
}

async function ensureTransportRegisterSchema(existingHeaders) {
  const sourceHeaders = existingHeaders.length ? [...existingHeaders] : ["S.NO", "PARTY NAME"];
  const columns = sourceHeaders.map((header, sourceIndex) => ({ header: String(header ?? ""), sourceIndex }));
  if (!columns.some((column) => normalizedHeader(column.header) === "s.no")) {
    columns.unshift({ header: "S.NO", sourceIndex: -1 });
  }
  const takeColumn = (predicate) => {
    const index = columns.findIndex((column) => predicate(normalizedHeader(column.header)));
    return index < 0 ? null : columns.splice(index, 1)[0];
  };
  const saleIdColumn = takeColumn((header) => header === "sale id");
  let dateIndex = columns.findIndex((column) => ["sale date", "date", "column 2"].includes(normalizedHeader(column.header)));
  if (dateIndex < 0) {
    const serialIndex = columns.findIndex((column) => normalizedHeader(column.header) === "s.no");
    dateIndex = serialIndex >= 0 ? serialIndex + 1 : 0;
    columns.splice(dateIndex, 0, { header: "Sale Date", sourceIndex: -1 });
  } else {
    columns[dateIndex].header = "Sale Date";
  }
  columns.splice(dateIndex + 1, 0, saleIdColumn ?? { header: "Sale ID", sourceIndex: -1 });

  let amountIndex = columns.findIndex((column) => ["amount", "transport amount"].includes(normalizedHeader(column.header)));
  if (amountIndex < 0) {
    const transporterIndex = columns.findIndex((column) => normalizedHeader(column.header) === "transporter name");
    amountIndex = transporterIndex >= 0 ? transporterIndex + 1 : columns.length;
    columns.splice(amountIndex, 0, { header: "Transport Amount", sourceIndex: -1 });
  } else {
    columns[amountIndex].header = "Transport Amount";
  }
  const paidAmountColumn = takeColumn((header) => header === "paid amount")
    ?? { header: "Paid Amount", sourceIndex: -1 };
  amountIndex = columns.findIndex((column) => normalizedHeader(column.header) === "transport amount");
  columns.splice(amountIndex + 1, 0, paidAmountColumn);
  const statusColumn = takeColumn((header) => header === "status")
    ?? { header: "Status", sourceIndex: -1 };
  const paidAmountIndex = columns.findIndex((column) => normalizedHeader(column.header) === "paid amount");
  columns.splice(paidAmountIndex + 1, 0, statusColumn);
  const loadingChargeColumn = takeColumn((header) => header === "loading charge")
    ?? { header: "Loading Charge", sourceIndex: -1 };
  const loadingPaidAmountColumn = takeColumn((header) => header === "loading paid amount")
    ?? { header: "Loading Paid Amount", sourceIndex: -1 };
  const statusIndex = columns.findIndex((column) => normalizedHeader(column.header) === "status");
  columns.splice(statusIndex + 1, 0, loadingChargeColumn, loadingPaidAmountColumn);
  if (!columns.some((column) => normalizedHeader(column.header) === "party name")) {
    columns.push({ header: "PARTY NAME", sourceIndex: -1 });
  }
  const headers = columns.map((column) => column.header);
  const indexes = transportColumnIndices(headers);

  const snapshot = await getDocs(collection(db, "sheets", "transport", "rows"));
  if (snapshot.size > 499) {
    throw new Error("The Transport register has too many rows for the automatic column update.");
  }
  const serialByRowId = new Map(sequentialTransportSerials(snapshot.docs.map((row) => ({
    id: row.id,
    order: row.data().order,
  }))).map(({ id, serial }) => [id, serial]));
  const headersChanged = JSON.stringify(headers) !== JSON.stringify(existingHeaders);
  const changedRows = [];
  snapshot.docs.forEach((row) => {
    const oldCells = row.data().cells ?? [];
    const cells = columns.map((column) =>
      column.sourceIndex >= 0 ? oldCells[column.sourceIndex] ?? "" : "",
    );
    const originalStatus = statusColumn.sourceIndex >= 0
      ? String(oldCells[statusColumn.sourceIndex] ?? "").trim().toLowerCase()
      : "";
    if (!String(cells[indexes.paidAmount] ?? "").trim() && ["paid", "done"].includes(originalStatus)) {
      cells[indexes.paidAmount] = cells[indexes.amount] ?? "";
    }
    cells[indexes.serial] = serialByRowId.get(row.id);
    const updatedCells = withCalculatedTransportStatus(cells, indexes);
    if (JSON.stringify(updatedCells) !== JSON.stringify(oldCells)) changedRows.push({ ref: row.ref, cells: updatedCells });
  });
  if (headersChanged || changedRows.length) {
    const batch = writeBatch(db);
    const updatedAt = new Date().toISOString();
    changedRows.forEach(({ ref, cells }) => batch.update(ref, { cells, updatedAt }));
    batch.set(doc(db, "sheets", "transport"), { name: "Transport", headers, updatedAt }, { merge: true });
    await batch.commit();
  }
  return headers;
}

async function fetchRows(sheetId) {
  const snapshot = await getDocs(collection(db, "sheets", sheetId, "rows"));
  return snapshot.docs.map((item) => ({ id: item.id, ...item.data() })).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

async function fetchHeaders(sheetId) {
  const snapshot = await getDoc(doc(db, "sheets", sheetId));
  return snapshot.exists() ? snapshot.data().headers ?? [] : [];
}

async function backfillRegisterRecordDates(sheetId, headers) {
  if (!state.isOwner) return;
  const snapshot = await getDocs(collection(db, "sheets", sheetId, "rows"));
  const changed = [];
  snapshot.docs.forEach((row) => {
    const data = row.data();
    const recordDate = registerRecordDate(headers, data.cells ?? []);
    if (String(data.recordDate ?? "") !== recordDate) {
      changed.push({ ref: row.ref, recordDate });
    }
  });
  for (let offset = 0; offset < changed.length; offset += 400) {
    const batch = writeBatch(db);
    changed.slice(offset, offset + 400).forEach(({ ref, recordDate }) =>
      batch.update(ref, { recordDate, updatedAt: new Date().toISOString() }),
    );
    await batch.commit();
  }
}

async function reconcileRawMaterialStock() {
  const [stockHeaders, purchaseHeaders, usageHeaders, stockSnapshot, purchases, usages] = await Promise.all([
    fetchHeaders("rawmaterial_stock"),
    fetchHeaders("material_purchase"),
    fetchHeaders("material_usage"),
    getDocs(collection(db, "sheets", "rawmaterial_stock", "rows")),
    fetchRows("material_purchase"),
    fetchRows("material_usage"),
  ]);
  if (!stockHeaders.length || !stockSnapshot.size) return;

  const stockRows = stockSnapshot.docs.map((row) => row.data().cells ?? []);
  const closingStocks = calculateRawMaterialClosingStocks({
    stockHeaders,
    stockRows,
    purchaseHeaders,
    purchaseRows: purchases.map((row) => row.cells ?? []),
    usageHeaders,
    usageRows: usages.map((row) => row.cells ?? []),
  });
  const indices = rawMaterialStockColumnIndices(stockHeaders);
  const changedRows = [];
  stockSnapshot.docs.forEach((row, index) => {
    const cells = [...(row.data().cells ?? [])];
    const closingStock = closingStocks[index];
    if (closingStock === null) return;
    cells[indices.primaryClosingStock] = closingStock;
    const secondaryClosingStock = calculateSecondaryRawMaterialClosingStock(
      stockHeaders,
      cells,
      closingStock,
    );
    if (secondaryClosingStock !== null && indices.secondaryClosingStock >= 0) {
      cells[indices.secondaryClosingStock] = secondaryClosingStock;
    }
    if (indices.pricePerUnit >= 0 && indices.value >= 0) {
      cells[indices.value] = calculateRawMaterialValue(cells[indices.pricePerUnit], closingStock);
    }
    if (JSON.stringify(cells) !== JSON.stringify(row.data().cells ?? [])) {
      changedRows.push({ ref: row.ref, cells });
    }
  });
  for (let offset = 0; offset < changedRows.length; offset += 400) {
    const batch = writeBatch(db);
    const updatedAt = new Date().toISOString();
    changedRows.slice(offset, offset + 400).forEach(({ ref, cells }) => {
      batch.update(ref, { cells, updatedAt });
    });
    await batch.commit();
  }
}

async function renumberTransportRows() {
  const [headers, snapshot] = await Promise.all([
    fetchHeaders("transport"),
    getDocs(collection(db, "sheets", "transport", "rows")),
  ]);
  if (snapshot.size > 499) {
    throw new Error("The Transport register has too many rows to automatically number.");
  }
  const serialIndex = transportColumnIndices(headers).serial;
  if (serialIndex < 0) throw new Error("The Transport register is missing its S.NO column.");
  const serialByRowId = new Map(sequentialTransportSerials(snapshot.docs.map((row) => ({
    id: row.id,
    order: row.data().order,
  }))).map(({ id, serial }) => [id, serial]));
  const batch = writeBatch(db);
  const updatedAt = new Date().toISOString();
  let changedRows = 0;
  snapshot.docs.forEach((row) => {
    const cells = [...(row.data().cells ?? [])];
    const serial = serialByRowId.get(row.id);
    if (cells[serialIndex] === serial) return;
    cells[serialIndex] = serial;
    batch.update(row.ref, { cells, updatedAt });
    changedRows++;
  });
  if (changedRows) await batch.commit();
}

async function syncSalesTransportRows(saleIds) {
  const ids = [...new Set(saleIds.map((value) => String(value ?? "").trim()).filter(Boolean))];
  if (!ids.length) return;

  const salesHeaders = await fetchHeaders("sales");
  const salesIndexes = salesColumnIndices(salesHeaders);
  const transportHeaders = await ensureTransportRegisterSchema(await fetchHeaders("transport"));
  const transportIndexes = transportColumnIndices(transportHeaders);
  if ([salesIndexes.saleId, salesIndexes.saleDate, salesIndexes.customer, salesIndexes.transport].some((index) => index < 0)
    || [transportIndexes.date, transportIndexes.saleId, transportIndexes.party].some((index) => index < 0)) {
    throw new Error("Sales or Transport is missing a required Sale Date, Sale ID, Customer, or Transport column.");
  }

  const [sales, transportSnapshot] = await Promise.all([
    fetchRows("sales"),
    getDocs(collection(db, "sheets", "transport", "rows")),
  ]);
  let nextSerial = Math.max(0, ...transportSnapshot.docs.map((row) => numericValue(row.data().cells?.[transportIndexes.serial]))) + 1;
  let nextOrder = Math.max(-1, ...transportSnapshot.docs.map((row) => numericValue(row.data().order))) + 1;

  for (const saleId of ids) {
    const relatedSales = sales.filter((row) => String(row.cells?.[salesIndexes.saleId] ?? "").trim() === saleId);
    const shouldHaveTransport = saleGroupRequiresTransport(
      relatedSales,
      salesIndexes.saleId,
      salesIndexes.transport,
      saleId,
    );
    const relatedTransportRows = transportSnapshot.docs.filter((row) =>
      transportIsLinkedToSale(
        row.data().sourceSaleId,
        row.data().cells?.[transportIndexes.saleId],
        saleId,
      ),
    );
    const generatedRows = relatedTransportRows.filter((row) => row.data().sourceSaleId === saleId);
    if (!shouldHaveTransport) {
      await Promise.all(relatedTransportRows.map(async (row) => {
        await deleteTransportExpense(row.id);
        await deleteDoc(row.ref);
      }));
      continue;
    }

    const existing = generatedRows[0]
      ?? relatedTransportRows[0];
    const saleToTransport = relatedSales.find((row) =>
      saleTransportValue(row.cells?.[salesIndexes.transport]) === "Yes",
    );
    const existingData = existing?.data() ?? {};
    const cells = existing
      ? [...(existingData.cells ?? [])]
      : transportHeaders.map(() => "");
    while (cells.length < transportHeaders.length) cells.push("");
    if (transportIndexes.serial >= 0 && !existing) cells[transportIndexes.serial] = nextSerial++;
    cells[transportIndexes.date] = saleToTransport.cells[salesIndexes.saleDate] ?? "";
    cells[transportIndexes.saleId] = saleId;
    cells[transportIndexes.party] = saleToTransport.cells[salesIndexes.customer] ?? "";
    const updatedCells = withCalculatedTransportStatus(cells, transportIndexes);
    const row = {
      cells: updatedCells,
      order: existingData.order ?? nextOrder++,
      updatedAt: new Date().toISOString(),
      sourceSaleId: saleId,
    };
    if (existing) await setDoc(existing.ref, row, { merge: true });
    else await addDoc(collection(db, "sheets", "transport", "rows"), row);
    await Promise.all(relatedTransportRows.filter((item) => item.id !== existing?.id).map(async (item) => {
      await deleteTransportExpense(item.id);
      await deleteDoc(item.ref);
    }));
  }
  await renumberTransportRows();
}

async function syncTransportLinkedExpense({
  transportRowId,
  sourceField,
  enabled,
  amount,
  subtype,
  remarks,
  vendor,
  date,
  expenseHeaders,
  expenseIndexes,
  expenses,
  nextOrder,
}) {
  const linkedExpense = expenses.docs.find((row) => row.data()[sourceField] === transportRowId);
  if (!enabled) {
    if (linkedExpense) await deleteDoc(linkedExpense.ref);
    return false;
  }
  if (!date) throw new Error("A Sale Date is required before recording the transport expense.");
  if ([expenseIndexes.date, expenseIndexes.type, expenseIndexes.subtype, expenseIndexes.vendor, expenseIndexes.amount, expenseIndexes.remarks].some((index) => index < 0)) {
    throw new Error("The Expenses register is missing a required column for transport expenses.");
  }
  const expenseCells = expenseHeaders.map(() => "");
  expenseCells[expenseIndexes.date] = date;
  expenseCells[expenseIndexes.type] = "transport";
  expenseCells[expenseIndexes.subtype] = subtype;
  expenseCells[expenseIndexes.vendor] = vendor;
  expenseCells[expenseIndexes.amount] = amount;
  expenseCells[expenseIndexes.remarks] = remarks;
  const oldExpenseCells = linkedExpense?.data().cells ?? [];
  const expenseChanged = !linkedExpense || expenseCells.some((value, index) =>
    index !== expenseIndexes.updated
    && String(value ?? "") !== String(oldExpenseCells[index] ?? ""),
  );
  if (!expenseChanged) return false;
  if (expenseIndexes.updated >= 0) expenseCells[expenseIndexes.updated] = new Date().toISOString();
  const expenseRow = {
    cells: expenseCells,
    order: linkedExpense?.data().order ?? nextOrder,
    updatedAt: new Date().toISOString(),
    [sourceField]: transportRowId,
  };
  if (linkedExpense) await setDoc(linkedExpense.ref, expenseRow, { merge: true });
  else await addDoc(collection(db, "sheets", "expenses", "rows"), expenseRow);
  return !linkedExpense;
}

async function syncTransportExpense(transportRowId, initialCells) {
  const transportHeaders = await fetchHeaders("transport");
  const transportIndexes = transportColumnIndices(transportHeaders);
  if ([
    transportIndexes.date,
    transportIndexes.amount,
    transportIndexes.paidAmount,
    transportIndexes.loadingCharge,
    transportIndexes.loadingPaidAmount,
    transportIndexes.status,
  ].some((index) => index < 0)) {
    throw new Error("The Transport register is missing its date, payment, or loading charge columns.");
  }
  const cells = withCalculatedTransportStatus(initialCells, transportIndexes);
  const paidAmount = transportExpenseAmount(cells[transportIndexes.paidAmount]);
  const loadingExpenseAmount = transportLoadingExpenseAmount(
    cells[transportIndexes.loadingCharge],
    cells[transportIndexes.loadingPaidAmount],
  );
  const expenses = await getDocs(collection(db, "sheets", "expenses", "rows"));
  const hasManagedExpense = expenses.docs.some((row) =>
    row.data().sourceTransportId === transportRowId
      || row.data().sourceTransportLoadingId === transportRowId,
  );
  const transportExpenseNeeded = paidAmount > 0;
  const loadingExpenseNeeded = loadingExpenseAmount !== null;
  if (!transportExpenseNeeded && !loadingExpenseNeeded && !hasManagedExpense) return;

  const expenseHeaders = await fetchHeaders("expenses");
  const expenseIndexes = {
    date: findColumn(expenseHeaders, ["date"]),
    type: findColumn(expenseHeaders, ["type"]),
    subtype: findColumn(expenseHeaders, ["subtype"]),
    vendor: findColumn(expenseHeaders, ["vendor"]),
    amount: findColumn(expenseHeaders, ["amount"]),
    remarks: findColumn(expenseHeaders, ["remarks"]),
    updated: findColumn(expenseHeaders, ["update_date", "update date"]),
  };
  const date = String(cells[transportIndexes.date] ?? "").trim();
  const saleId = String(cells[transportIndexes.saleId] ?? "").trim();
  const party = String(cells[transportIndexes.party] ?? "").trim();
  const transporterIndex = findColumn(transportHeaders, ["transporter name"]);
  const transporter = transporterIndex >= 0 ? String(cells[transporterIndex] ?? "").trim() : "";
  const reference = saleId || party || transportRowId;
  let nextOrder = Math.max(-1, ...expenses.docs.map((row) => numericValue(row.data().order))) + 1;
  const transportCreated = await syncTransportLinkedExpense({
    transportRowId,
    sourceField: "sourceTransportId",
    enabled: transportExpenseNeeded,
    amount: paidAmount,
    subtype: `Transport for ${reference}`,
    remarks: `Transport record ${transportRowId}`,
    vendor: transporter || party,
    date,
    expenseHeaders,
    expenseIndexes,
    expenses,
    nextOrder,
  });
  if (transportCreated) nextOrder++;
  await syncTransportLinkedExpense({
    transportRowId,
    sourceField: "sourceTransportLoadingId",
    enabled: loadingExpenseNeeded,
    amount: loadingExpenseAmount ?? 0,
    subtype: `Loading Charge for ${reference}`,
    remarks: `Loading charge for Transport record ${transportRowId}`,
    vendor: transporter || party,
    date,
    expenseHeaders,
    expenseIndexes,
    expenses,
    nextOrder,
  });
}

async function reconcileTransportExpenses() {
  const rows = await fetchRows("transport");
  const failures = [];
  for (const row of rows) {
    try {
      await syncTransportExpense(row.id, row.cells ?? []);
    } catch (error) {
      failures.push(`${row.id}: ${error.message}`);
    }
  }
  const rowIds = new Set(rows.map((row) => row.id));
  const expenses = await getDocs(collection(db, "sheets", "expenses", "rows"));
  const orphanedExpenses = expenses.docs.filter((row) => {
    const data = row.data();
    return (data.sourceTransportId || data.sourceTransportLoadingId)
      && !rowIds.has(data.sourceTransportId || data.sourceTransportLoadingId);
  });
  for (const row of orphanedExpenses) {
    try {
      await deleteDoc(row.ref);
    } catch (error) {
      failures.push(`${row.id}: ${error.message}`);
    }
  }
  if (failures.length) {
    showToast(`Some Transport expenses could not be synchronized: ${failures.join("; ")}`, true);
  }
}

async function deleteTransportExpense(transportRowId) {
  const expenses = await getDocs(collection(db, "sheets", "expenses", "rows"));
  const linkedExpenses = expenses.docs.filter((row) =>
    row.data().sourceTransportId === transportRowId
      || row.data().sourceTransportLoadingId === transportRowId,
  );
  await Promise.all(linkedExpenses.map((row) => deleteDoc(row.ref)));
}

function uniqueMasterValues(rows, columnIndex) {
  const values = new Map();
  for (const row of rows) {
    const value = String(row.cells?.[columnIndex] ?? "").trim();
    const key = productKey(value);
    if (key && !values.has(key)) values.set(key, value);
  }
  return [...values.values()];
}

async function fetchProductMasterOptions() {
  const [products, productHeaders, productMetadata] = await Promise.all([
    fetchRows("product_master"),
    fetchHeaders("product_master"),
    getDoc(doc(db, "sheets", "product_master")),
  ]);
  const productNameColumn = findColumn(productHeaders, ["name"]);
  const productNameIndex = productNameColumn >= 0 ? productNameColumn : findColumn(productHeaders, ["product"]);
  if (productNameIndex < 0) throw new Error("Product Master is missing its name column.");

  const summaryRowId = productMetadata.exists() ? productMetadata.data().pinnedRowId : "";
  const productOptions = uniqueMasterValues(
    products.filter((row) =>
      row.id !== summaryRowId
      && productKey(row.cells?.[productNameIndex]) !== "total finished goods",
    ),
    productNameIndex,
  );
  if (!productOptions.length) throw new Error("Product Master has no available names.");
  return productOptions;
}

async function fetchCustomerMasterOptions() {
  const [customers, customerHeaders] = await Promise.all([
    fetchRows("customer_master"),
    fetchHeaders("customer_master"),
  ]);
  const customerNameColumn = findColumn(customerHeaders, ["name"]);
  const customerNameIndex = customerNameColumn >= 0 ? customerNameColumn : findColumn(customerHeaders, ["customer"]);
  if (customerNameIndex < 0) throw new Error("Customer Master is missing its name column.");
  const customerOptions = uniqueMasterValues(customers, customerNameIndex);
  if (!customerOptions.length) throw new Error("Customer Master has no available names.");
  return customerOptions;
}

async function fetchExpenseTypeOptions() {
  const [expenseTypes, headers] = await Promise.all([
    fetchRows("expensetype_master"),
    fetchHeaders("expensetype_master"),
  ]);
  const preferredColumns = new Set(["expense type", "type", "expense name", "name", "category"]);
  let expenseTypeIndex = headers.findIndex((header) => preferredColumns.has(normalizedHeader(header)));
  if (expenseTypeIndex < 0) {
    expenseTypeIndex = findColumn(headers, ["expense type", "expense name", "expense category", "name", "type"]);
  }
  if (expenseTypeIndex < 0) throw new Error("Expense Type Master is missing its type or name column.");
  const options = uniqueMasterValues(expenseTypes, expenseTypeIndex);
  if (!options.length) throw new Error("Expense Type Master has no available values.");
  return options;
}

async function fetchSalesMasterOptions() {
  const [products, customers] = await Promise.all([
    fetchProductMasterOptions(),
    fetchCustomerMasterOptions(),
  ]);
  return { products, customers };
}

function numericValue(value) {
  const parsed = Number(String(value ?? "").replace(/,/g, "").trim());
  return Number.isFinite(parsed) ? parsed : 0;
}

function productKey(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

function sortProductRows(rows) {
  const closingStockIndex = findColumn(state.headers, ["closing stock", "present stock"]);
  const pinnedRow = rows.find((row) => row.id === state.pinnedProductRowId);
  const sortableRows = rows.filter((row) => row.id !== state.pinnedProductRowId);
  sortableRows.sort((left, right) =>
    numericValue(right.cells?.[closingStockIndex]) - numericValue(left.cells?.[closingStockIndex])
      || numericValue(left.order) - numericValue(right.order),
  );
  return pinnedRow ? [...sortableRows, pinnedRow] : sortableRows;
}

function nextRowOrder() {
  const rows = state.sheetId === "product_master"
    ? state.rows.filter((row) => row.id !== state.pinnedProductRowId)
    : state.rows;
  return Math.max(-1, ...rows.map((row) => numericValue(row.order))) + 1;
}

async function loadSalesPrerequisites(saleDate) {
  const date = previousSalesPrerequisiteDate(saleDate);
  if (!date) throw new Error("Enter a valid Sale Date before checking prior-day records.");
  const [productionHeaders, productionRows, usageHeaders, usageRows] = await Promise.all([
    fetchHeaders("production"),
    fetchRows("production"),
    fetchHeaders("material_usage"),
    fetchRows("material_usage"),
  ]);
  return {
    date,
    missing: {
      production: !registerHasEntryForDate(
        productionHeaders,
        productionRows,
        date,
        ["production date", "date"],
      ),
      materialUsage: !registerHasEntryForDate(
        usageHeaders,
        usageRows,
        date,
        ["usage date", "date"],
      ),
    },
    productionHeaders,
    productionRows,
    usageHeaders,
    usageRows,
  };
}

function nextOrderForRows(rows) {
  return Math.max(-1, ...rows.map((row) => numericValue(row.order))) + 1;
}

function zeroPrerequisiteRow({
  headers,
  date,
  dateIndex,
  quantityIndex,
  entryIndex,
  entry,
  categoryIndex = -1,
  category = "",
  unitIndex = -1,
  unit = "",
  noteIndex = -1,
  type,
  order,
  updatedAt,
}) {
  const cells = headers.map(() => "");
  cells[dateIndex] = date;
  cells[quantityIndex] = 0;
  cells[entryIndex] = entry;
  if (categoryIndex >= 0) cells[categoryIndex] = category;
  if (unitIndex >= 0) cells[unitIndex] = unit;
  if (noteIndex >= 0) cells[noteIndex] = "Zero-quantity prerequisite placeholder";
  return {
    cells,
    order,
    recordDate: date,
    updatedAt,
    salesPrerequisitePlaceholder: true,
    placeholderType: type,
    placeholderEntry: entry,
    placeholderCategory: category,
    placeholderUnit: unit,
  };
}

async function createMissingSalesPrerequisites(saleDate) {
  const prerequisite = await loadSalesPrerequisites(saleDate);
  const { date, missing } = prerequisite;
  if (!missing.production && !missing.materialUsage) return;

  const batch = writeBatch(db);
  const updatedAt = new Date().toISOString();
  if (missing.production) {
    const productOptions = await fetchProductMasterOptions();
    const headers = prerequisite.productionHeaders;
    const dateIndex = salesRegisterDateColumnIndex(headers, ["production date", "date"]);
    const productIndex = findColumn(headers, ["product name", "product"]);
    const quantityIndex = findColumn(headers, ["quantity", "cases"]);
    if ([dateIndex, productIndex, quantityIndex].some((index) => index < 0)) {
      throw new Error("Production needs a date, product, and quantity column before a zero placeholder can be created.");
    }
    const row = zeroPrerequisiteRow({
      headers,
      date,
      dateIndex,
      quantityIndex,
      entryIndex: productIndex,
      entry: productOptions[0],
      noteIndex: findColumn(headers, ["shift lead", "remarks", "notes"]),
      type: "production",
      order: nextOrderForRows(prerequisite.productionRows),
      updatedAt,
    });
    batch.set(doc(collection(db, "sheets", "production", "rows")), row);
  }
  if (missing.materialUsage) {
    const headers = prerequisite.usageHeaders;
    const dateIndex = salesRegisterDateColumnIndex(headers, ["usage date", "date"]);
    const materialIndex = findColumn(headers, ["material"]);
    const categoryIndex = findColumn(headers, ["category"]);
    const quantityIndex = findColumn(headers, ["quantity", "material used", "material usage"]);
    if ([dateIndex, materialIndex, categoryIndex, quantityIndex].some((index) => index < 0)) {
      throw new Error("Material Usage needs a date, material, category, and quantity column before a zero placeholder can be created.");
    }
    const unitIndex = findColumn(headers, ["unit"]);
    const template = prerequisite.usageRows.find((row) =>
      row.salesPrerequisitePlaceholder !== true
      && String(row.cells?.[materialIndex] ?? "").trim()
      && String(row.cells?.[categoryIndex] ?? "").trim(),
    );
    const material = normalizeRawMaterialName(template?.cells?.[materialIndex] || "Zero-quantity placeholder");
    const category = String(template?.cells?.[categoryIndex] ?? "").trim() || "Zero-quantity placeholder";
    const unit = String(template?.cells?.[unitIndex] ?? "").trim();
    const row = zeroPrerequisiteRow({
      headers,
      date,
      dateIndex,
      quantityIndex,
      entryIndex: materialIndex,
      entry: material,
      categoryIndex,
      category,
      unitIndex,
      unit,
      noteIndex: findColumn(headers, ["remarks", "notes"]),
      type: "material_usage",
      order: nextOrderForRows(prerequisite.usageRows),
      updatedAt,
    });
    batch.set(doc(collection(db, "sheets", "material_usage", "rows")), row);
  }
  await batch.commit();

  const verified = await loadSalesPrerequisites(saleDate);
  if (verified.missing.production || verified.missing.materialUsage) {
    throw new Error("The zero-quantity records were created, but the prior-day check still finds a missing register entry. Refresh and retry.");
  }
}

function stopProductStockSync() {
  state.productStockUnsubscribes.forEach((unsubscribe) => unsubscribe());
  state.productStockUnsubscribes = [];
  if (state.productStockSyncTimer) clearTimeout(state.productStockSyncTimer);
  state.productStockSyncTimer = null;
}

function scheduleProductStockSync() {
  if (state.productStockSyncTimer) clearTimeout(state.productStockSyncTimer);
  state.productStockSyncTimer = setTimeout(() => {
    state.productStockSyncTimer = null;
    syncProductClosingStock().catch((error) => showToast(`Could not update product Closing Stock: ${error.message}`, true));
  }, 250);
}

function startProductStockSync() {
  stopProductStockSync();
  for (const sheetId of ["product_master", "sales", "production"]) {
    state.productStockUnsubscribes.push(onSnapshot(
      collection(db, "sheets", sheetId, "rows"),
      scheduleProductStockSync,
      (error) => showToast(`Inventory sync listener failed: ${error.message}`, true),
    ));
  }
  scheduleProductStockSync();
}

async function syncProductClosingStock() {
  const [products, sales, production, existingProductHeaders, salesHeaders, productionHeaders, productMetadata] = await Promise.all([
    fetchRows("product_master"),
    fetchRows("sales"),
    fetchRows("production"),
    fetchHeaders("product_master"),
    fetchHeaders("sales"),
    fetchHeaders("production"),
    getDoc(doc(db, "sheets", "product_master")),
  ]);
  if (!products.length) return;
  const productHeaders = await ensureProductMasterClosingStockSchema(existingProductHeaders);
  const pinnedRowId = productMetadata.exists()
    ? productMetadata.data().pinnedRowId
    : "";
  const summaryRowId = products.some((row) => row.id === pinnedRowId)
    ? pinnedRowId
    : products.at(-1)?.id;

  const indexes = {
    productName: findColumn(productHeaders, ["name", "product"]),
    currentStock: findColumn(productHeaders, ["current stock"]),
    closingStock: findColumn(productHeaders, ["closing stock"]),
    productValue: findColumn(productHeaders, ["value"]),
    pricePerCase: findColumn(productHeaders, ["price per case"]),
    salesProduct: findColumn(salesHeaders, ["product"]),
    salesQuantity: findColumn(salesHeaders, ["quantity", "cases"]),
    productionProduct: findColumn(productionHeaders, ["product name", "product"]),
    productionQuantity: findColumn(productionHeaders, ["quantity", "cases"]),
  };
  if (Object.values(indexes).some((index) => index < 0)) {
    throw new Error("Product, sales, or production columns are missing required stock fields.");
  }

  const sumQuantities = (rows, productIndex, quantityIndex) => {
    const totals = new Map();
    for (const row of rows) {
      const key = productKey(row.cells?.[productIndex]);
      if (key) totals.set(key, (totals.get(key) ?? 0) + numericValue(row.cells?.[quantityIndex]));
    }
    return totals;
  };
  const soldByProduct = sumQuantities(sales, indexes.salesProduct, indexes.salesQuantity);
  const producedByProduct = sumQuantities(production, indexes.productionProduct, indexes.productionQuantity);
  let batch = writeBatch(db);
  let pendingWrites = 0;
  for (const product of products) {
    if (product.id === summaryRowId) continue;
    const cells = [...(product.cells ?? [])];
    const key = productKey(cells[indexes.productName]);
    if (!key) continue;
    const currentStock = numericValue(cells[indexes.currentStock]);
    const previousValue = cells[indexes.closingStock];
    const currentSales = soldByProduct.get(key) ?? 0;
    const currentProduction = producedByProduct.get(key) ?? 0;
    const stock = calculateProductClosingStock({
      productKey: key,
      baselineProductKey: product.stockBaselineProductKey,
      stockFormulaVersion: product.stockFormulaVersion,
      currentStock,
      currentSales,
      currentProduction,
      existingClosingStock: String(previousValue ?? "").trim()
        ? numericValue(previousValue)
        : null,
      stockSalesBaseline: product.stockSalesBaseline,
      stockProductionBaseline: product.stockProductionBaseline,
    });
    const previousCurrentStock = cells[indexes.currentStock];
    const previousProductValue = indexes.productValue >= 0 ? cells[indexes.productValue] : null;
    cells[indexes.currentStock] = stock.currentStock;
    cells[indexes.closingStock] = stock.closingStock;
    if (indexes.pricePerCase >= 0 && indexes.productValue >= 0) {
      cells[indexes.productValue] = calculateProductValue(
        cells[indexes.pricePerCase],
        stock.closingStock,
      );
    }
    product.cells = cells;
    if (stock.hasBaseline && String(previousValue ?? "").trim()
      && String(previousCurrentStock ?? "").trim()
      && Math.abs(numericValue(previousValue) - stock.closingStock) < 1e-9
      && Math.abs(numericValue(previousCurrentStock) - stock.currentStock) < 1e-9
      && (indexes.productValue < 0
        || (String(previousProductValue ?? "").trim()
          && Math.abs(numericValue(previousProductValue) - numericValue(cells[indexes.productValue])) < 1e-9)
        || (!String(previousProductValue ?? "").trim() && cells[indexes.productValue] === ""))) continue;
    batch.update(doc(db, "sheets", "product_master", "rows", product.id), {
      cells,
      stockBaselineProductKey: stock.stockBaselineProductKey,
      stockFormulaVersion: stock.stockFormulaVersion,
      stockSalesBaseline: stock.stockSalesBaseline,
      stockProductionBaseline: stock.stockProductionBaseline,
      stockOpeningAdjustment: deleteField(),
      updatedAt: new Date().toISOString(),
    });
    pendingWrites++;
    if (pendingWrites === 400) {
      await batch.commit();
      batch = writeBatch(db);
      pendingWrites = 0;
    }
  }
  const summaryRow = products.find((row) => row.id === summaryRowId);
  if (summaryRow) {
    const cells = [...(summaryRow.cells ?? [])];
    const totalStock = sumProductColumn(products, indexes.productName, indexes.closingStock, summaryRowId);
    const previousStock = cells[indexes.closingStock];
    const stockChanged = !String(previousStock ?? "").trim()
      || Math.abs(numericValue(previousStock) - totalStock) >= 1e-9;
    const totalValue = indexes.productValue >= 0
      ? sumProductColumn(products, indexes.productName, indexes.productValue, summaryRowId)
      : null;
    const valueChanged = indexes.productValue >= 0
      && (!String(cells[indexes.productValue] ?? "").trim()
        || Math.abs(numericValue(cells[indexes.productValue]) - totalValue) >= 1e-9);
    const labelChanged = cells[indexes.productName] !== "Total Finished Goods";
    if (stockChanged || valueChanged || labelChanged) {
      cells[indexes.productName] = "Total Finished Goods";
      cells[indexes.closingStock] = totalStock;
      if (totalValue !== null) cells[indexes.productValue] = totalValue;
      batch.update(doc(db, "sheets", "product_master", "rows", summaryRow.id), {
        cells,
        updatedAt: new Date().toISOString(),
      });
      pendingWrites++;
    }
  }
  if (pendingWrites) await batch.commit();
}

async function getPageHeaders(sheetId, ensureSchema) {
  const headers = await fetchHeaders(sheetId);
  return state.isOwner ? ensureSchema(headers) : headers;
}

async function openStatisticsView() {
  state.headers = [...DAILY_STATISTICS_HEADERS];
  document.querySelector("#add-row-button").hidden = true;
  document.querySelector("#page-content .sheet-heading .muted").textContent =
    "Daily values are calculated from Production, Sales, Material Usage, Raw Material Stock, Product Master, and Transport.";

  const [transportHeaders, usageHeaders] = await Promise.all([
    getPageHeaders("transport", ensureTransportRegisterSchema),
    getPageHeaders("material_usage", ensureMaterialUsageSchema),
  ]);
  const [productionHeaders, salesHeaders, stockHeaders, productHeaders] = await Promise.all([
    fetchHeaders("production"),
    fetchHeaders("sales"),
    fetchHeaders("rawmaterial_stock"),
    fetchHeaders("product_master"),
  ]);
  const sourceData = {
    productionHeaders,
    salesHeaders,
    usageHeaders,
    stockHeaders,
    productHeaders,
    transportHeaders,
  };
  const sourceRows = await Promise.all([
    fetchRows("production"),
    fetchRows("sales"),
    fetchRows("material_usage"),
    fetchRows("rawmaterial_stock"),
    fetchRows("product_master"),
    fetchRows("transport"),
  ]);
  [
    sourceData.productionRows,
    sourceData.salesRows,
    sourceData.usageRows,
    sourceData.stockRows,
    sourceData.productRows,
    sourceData.transportRows,
  ] = sourceRows;
  if (state.sheetId !== "Satistics") return;

  const refreshStatistics = () => {
    if (state.sheetId !== "Satistics") return;
    try {
      state.rows = buildDailyStatistics(sourceData);
      renderTable();
    } catch (error) {
      state.rows = [];
      renderTable();
      showToast(`Could not calculate Statistics: ${error.message}`, true);
    }
  };
  refreshStatistics();
  const sourceCollections = [
    ["production", "productionRows"],
    ["sales", "salesRows"],
    ["material_usage", "usageRows"],
    ["rawmaterial_stock", "stockRows"],
    ["product_master", "productRows"],
    ["transport", "transportRows"],
  ];
  state.statisticsViewUnsubscribes = sourceCollections.map(([sheetId, key]) =>
    onSnapshot(
      collection(db, "sheets", sheetId, "rows"),
      (snapshot) => {
        if (state.sheetId !== "Satistics") return;
        sourceData[key] = snapshot.docs
          .map((item) => ({ id: item.id, ...item.data() }))
          .sort((left, right) => (left.order ?? 0) - (right.order ?? 0));
        refreshStatistics();
      },
      (error) => showToast(`Statistics could not refresh ${sheetNameFor(sheetId)}: ${error.message}`, true),
    ),
  );
}

async function openDailyStatusView() {
  const page = document.querySelector("#page-content");
  const asOfDate = previousDateString();
  page.innerHTML = '<div class="daily-status-loading"><span class="spinner"></span>Preparing the prior-day report…</div>';
  try {
    const [
      productHeaders,
      salesHeaders,
      productionHeaders,
      stockHeaders,
      purchaseHeaders,
      usageHeaders,
      oldCreditHeaders,
      customerHeaders,
      expenseHeaders,
    ] = await Promise.all([
      getPageHeaders("product_master", ensureProductMasterClosingStockSchema),
      getPageHeaders("sales", ensureSalesRegisterSchema),
      getPageHeaders("production", ensureProductionRegisterSchema),
      getPageHeaders("rawmaterial_stock", ensureRawMaterialStockSchema),
      getPageHeaders("material_purchase", ensurePurchaseRegisterSchema),
      getPageHeaders("material_usage", ensureMaterialUsageSchema),
      getPageHeaders("old_credits", ensureOldCreditsSchema),
      fetchHeaders("customer_master"),
      getPageHeaders("expenses", ensureExpenseRegisterSchema),
    ]);
    if (state.sheetId !== "Day_status") return;
    if (state.isOwner || state.allowedPages.includes("product_master")) await syncProductClosingStock();
    const [
      productRows,
      salesRows,
      productionRows,
      stockRows,
      purchaseRows,
      usageRows,
      customerRows,
      oldCreditRows,
      expenseRows,
      productMetadata,
    ] = await Promise.all([
      fetchRows("product_master"),
      fetchRows("sales"),
      fetchRows("production"),
      fetchRows("rawmaterial_stock"),
      fetchRows("material_purchase"),
      fetchRows("material_usage"),
      fetchRows("customer_master"),
      fetchRows("old_credits"),
      fetchRows("expenses"),
      getDoc(doc(db, "sheets", "product_master")),
    ]);
    if (state.sheetId !== "Day_status") return;
    const sourceData = {
      productHeaders,
      productRows,
      salesHeaders,
      salesRows,
      productionHeaders,
      productionRows,
      stockHeaders,
      stockRows,
      purchaseHeaders,
      purchaseRows,
      usageHeaders,
      usageRows,
      customerHeaders,
      customerRows,
      oldCreditHeaders,
      oldCreditRows,
      expenseHeaders,
      expenseRows,
      pinnedProductRowId: productMetadata.exists() ? productMetadata.data().pinnedRowId ?? "" : "",
    };
    const refresh = () => {
      if (state.sheetId !== "Day_status") return;
      try {
        renderDailyStatusReport(buildDailyStatusReport({ ...sourceData, asOfDate }));
      } catch (error) {
        page.innerHTML = `<section class="panel daily-status-error"><h2>Daily Status could not be calculated</h2><p>${escapeHtml(error.message)}</p></section>`;
        showToast(`Could not calculate Daily Status: ${error.message}`, true);
      }
    };
    refresh();
    state.dailyStatusUnsubscribes = [
      ["product_master", "productRows"],
      ["sales", "salesRows"],
      ["production", "productionRows"],
      ["rawmaterial_stock", "stockRows"],
      ["material_purchase", "purchaseRows"],
      ["material_usage", "usageRows"],
      ["customer_master", "customerRows"],
      ["old_credits", "oldCreditRows"],
      ["expenses", "expenseRows"],
    ].map(([sheetId, key]) => onSnapshot(
      collection(db, "sheets", sheetId, "rows"),
      (snapshot) => {
        if (state.sheetId !== "Day_status") return;
        sourceData[key] = snapshot.docs
          .map((item) => ({ id: item.id, ...item.data() }))
          .sort((left, right) => (left.order ?? 0) - (right.order ?? 0));
        refresh();
      },
      (error) => showToast(`Daily Status could not refresh ${sheetNameFor(sheetId)}: ${error.message}`, true),
    ));
  } catch (error) {
    if (state.sheetId !== "Day_status") return;
    page.innerHTML = `<section class="panel daily-status-error"><h2>Daily Status could not be loaded</h2><p>${escapeHtml(error.message)}</p></section>`;
    showToast(`Could not load Daily Status: ${error.message}`, true);
  }
}

function isStaffSheet() {
  return ["salary_attendance", "attendance", "salary"].includes(state.sheetId);
}

function staffEmployeesCollection() {
  return collection(db, "sheets", "salary_attendance", "employees");
}

function staffMonthDocument(month) {
  return doc(db, "sheets", "salary_attendance", "months", month);
}

function staffMonthEmployeeDocument(month, employeeId) {
  return doc(db, "sheets", "salary_attendance", "months", month, "employees", employeeId);
}

function staffExpenseDocument(month, employeeId) {
  return doc(db, "sheets", "expenses", "rows", payrollExpenseRowId(month, employeeId));
}

function staffExpenseColumnIndexes(headers) {
  const exactIndex = (names) => headers.findIndex((header) => names.includes(normalizedHeader(header)));
  return {
    date: exactIndex(["date", "expense date"]),
    type: exactIndex(["type", "expense type"]),
    subtype: exactIndex(["subtype"]),
    vendor: exactIndex(["vendor"]),
    amount: exactIndex(["amount"]),
    remarks: exactIndex(["remarks"]),
    updated: exactIndex(["update date", "updated date"]),
  };
}

async function openStaffRegisterView(view = "attendance") {
  state.staffView = view;
  const [headers, legacyRows, rawExpenseHeaders] = await Promise.all([
    fetchHeaders("salary_attendance"),
    fetchRows("salary_attendance"),
    fetchHeaders("expenses"),
  ]);
  if (!isStaffSheet()) return;

  const expenseHeaders = state.isOwner
    ? await ensureExpenseRegisterSchema(rawExpenseHeaders)
    : rawExpenseHeaders;
  const expenseIndexes = staffExpenseColumnIndexes(expenseHeaders);
  const missingExpenseFields = ["date", "type", "vendor", "amount", "remarks"]
    .filter((field) => expenseIndexes[field] < 0);
  if (missingExpenseFields.length) {
    throw new Error(`Expenses is missing payroll fields: ${missingExpenseFields.join(", ")}. Ask the owner to open Expenses and repair its columns.`);
  }

  state.headers = headers;
  state.staffExpenseHeaders = expenseHeaders;
  state.staffExpenseIndexes = expenseIndexes;
  await migrateLegacyStaffEmployees(headers, legacyRows);
  state.staffLegacyAdvance = await migrateLegacyStaffMonth(legacyRows);
  if (!isStaffSheet()) return;

  state.staffEmployees = [];
  state.staffPayrollRecords = new Map();
  state.staffRosterLoaded = false;
  state.staffPeriodLoaded = false;
  state.staffError = "";
  state.staffMonth = localBusinessDate().slice(0, 7);
  state.staffMonthSettings = { perDayDivisor: daysInStaffMonth(state.staffMonth) };

  const currentMonth = localBusinessDate().slice(0, 7);
  const isSalaryView = state.staffView === "salary";
  document.querySelector("#page-content").innerHTML = `
    <div class="staff-page">
      <header class="page-heading staff-heading">
        <div>
          <p class="eyebrow">${isSalaryView ? "PEOPLE · MONTHLY PAYROLL" : "PEOPLE · MONTHLY ATTENDANCE"}</p>
          <h1>${isSalaryView ? "Salary" : "Attendance"}</h1>
          <p class="muted">${isSalaryView ? "Salary is calculated from the selected month's attendance and employee pay setup." : "Choose a month and mark P, A, or H for each employee."}</p>
        </div>
        <div class="staff-controls">
          <label>${isSalaryView ? "Salary month" : "Attendance month"}<input id="staff-month-picker" type="month" min="2026-12" max="${escapeHtml(currentMonth)}" value="${escapeHtml(state.staffMonth)}"></label>
          ${isSalaryView ? "" : '<button id="staff-add-employee" class="button button-primary" type="button">＋ Add employee</button>'}
        </div>
      </header>
      <section id="staff-summary" class="staff-report-summary" aria-label="${isSalaryView ? "Monthly payroll totals" : "Monthly attendance totals"}"></section>
      <div id="staff-notice" class="staff-notice" role="status" aria-live="polite"></div>
      <section class="panel staff-panel">
        <div class="staff-toolbar">
          <div class="staff-toolbar-copy"><strong id="staff-period-title"></strong><span id="staff-row-count">Loading staff…</span></div>
          <div class="staff-toolbar-actions">
            <label class="search-box"><span>⌕</span><input id="staff-search" type="search" placeholder="Search staff…" autocomplete="off"></label>
            <label class="staff-inactive-filter"><input id="staff-show-inactive" type="checkbox"><span>Show inactive</span></label>
          </div>
        </div>
        ${isSalaryView ? "" : '<p class="staff-attendance-help">P = present · A = absent · H = half day · — = not marked.</p>'}
        <div id="staff-table-wrap" class="staff-table-wrap"><div class="table-loading"><span class="spinner"></span>Loading staff records…</div></div>
      </section>
    </div>`;

  document.querySelector("#staff-add-employee")?.addEventListener("click", () => openStaffEmployeeEditor());
  document.querySelector("#staff-month-picker").addEventListener("change", (event) => {
    const input = event.currentTarget;
    const month = input.value;
    try {
      daysInStaffMonth(month);
      if (month < "2026-12" || month > localBusinessDate().slice(0, 7)) {
        throw new Error("Choose a month from December 2026 through the current month.");
      }
      state.search = "";
      document.querySelector("#staff-search").value = "";
      listenToStaffMonth(month);
    } catch (error) {
      input.value = state.staffMonth;
      showToast(error.message, true);
    }
  });
  document.querySelector("#staff-save-divisor")?.addEventListener("click", saveStaffMonthDivisor);
  document.querySelector("#staff-search").addEventListener("input", (event) => {
    state.search = event.currentTarget.value.trim().toLowerCase();
    renderStaffRegister();
  });
  document.querySelector("#staff-show-inactive").addEventListener("change", (event) => {
    state.showInactiveStaff = event.currentTarget.checked;
    renderStaffRegister();
  });

  state.staffUnsubscribes.push(onSnapshot(
    staffEmployeesCollection(),
    (snapshot) => {
      if (!isStaffSheet()) return;
      state.staffEmployees = snapshot.docs
        .map((item) => ({ id: item.id, ...item.data() }))
        .sort((left, right) => numericValue(left.order) - numericValue(right.order)
          || String(left.name ?? "").localeCompare(String(right.name ?? "")));
      state.staffRosterLoaded = true;
      renderStaffRegister();
    },
    (error) => {
      state.staffError = `Staff records could not be loaded: ${error.message}`;
      state.staffRosterLoaded = true;
      renderStaffRegister();
      showToast(state.staffError, true);
    },
  ));
  listenToStaffMonth(state.staffMonth);
}

async function migrateLegacyStaffEmployees(headers, rows) {
  if (!rows.length) return;
  const employeesRef = staffEmployeesCollection();
  const existing = await getDocs(employeesRef);
  const existingIds = new Set(existing.docs.map((item) => item.id));
  const existingNames = new Set(existing.docs.map((item) =>
    String(item.data().name ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase(),
  ).filter(Boolean));
  const headerIndex = (name, fallback) => {
    const index = headers.findIndex((header) => normalizedHeader(header) === name);
    return index >= 0 ? index : fallback;
  };
  const indexes = {
    name: headerIndex("employee name", 0),
    type: headerIndex("type", 1),
    salary: headerIndex("monthly salary", 2),
  };
  const timestamp = new Date().toISOString();
  let batch = writeBatch(db);
  let writes = 0;
  for (const [order, row] of rows.entries()) {
    const cells = row.cells ?? [];
    const name = String(cells[indexes.name] ?? "").trim();
    const nameKey = name.replace(/\s+/g, " ").toLocaleLowerCase();
    if (!name || LEGACY_STAFF_NON_EMPLOYEE_LABELS.has(nameKey)
      || existingIds.has(row.id) || existingNames.has(nameKey)) continue;
    batch.set(doc(employeesRef, row.id), {
      name,
      type: String(cells[indexes.type] ?? "").trim(),
      monthlySalary: cells[indexes.salary] ?? "",
      active: true,
      order: row.order ?? order,
      sourceRowId: row.id,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    existingIds.add(row.id);
    existingNames.add(nameKey);
    writes++;
    if (writes === 400) {
      await batch.commit();
      batch = writeBatch(db);
      writes = 0;
    }
  }
  if (writes) await batch.commit();
}

async function migrateLegacyStaffMonth(rows) {
  const monthRow = rows.find((row) => normalizedHeader(row.cells?.[0]) === "month start date");
  const dateMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(monthRow?.cells?.[2] ?? "").trim());
  if (!dateMatch) return null;
  const month = `${dateMatch[1]}-${String(Number(dateMatch[2])).padStart(2, "0")}`;
  const days = daysInStaffMonth(month);
  const divisorRow = rows.find((row) => normalizedHeader(row.cells?.[0]) === "per-day divisor (days)");
  const sourceDivisor = Number(String(divisorRow?.cells?.[2] ?? "").replace(/,/g, "").trim());
  const divisor = Number.isFinite(sourceDivisor) && sourceDivisor > 0 ? sourceDivisor : days;
  const [employeesSnapshot, existingPeriodSnapshot, monthSnapshot] = await Promise.all([
    getDocs(staffEmployeesCollection()),
    getDocs(collection(db, "sheets", "salary_attendance", "months", month, "employees")),
    getDoc(staffMonthDocument(month)),
  ]);
  const employeesBySourceRow = new Map();
  const employeesByName = new Map();
  employeesSnapshot.docs.forEach((item) => {
    const employee = { id: item.id, ...item.data() };
    if (employee.sourceRowId) employeesBySourceRow.set(employee.sourceRowId, employee);
    employeesByName.set(String(employee.name ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase(), employee);
  });
  const existingIds = new Set(existingPeriodSnapshot.docs.map((item) => item.id));
  let batch = writeBatch(db);
  let writes = 0;
  let legacyAdvanceCount = existingPeriodSnapshot.docs.filter((item) =>
    numericValue(item.data().legacyAdvanceAmount) > 0,
  ).length;
  const timestamp = new Date().toISOString();
  for (const row of rows) {
    const cells = row.cells ?? [];
    const name = String(cells[0] ?? "").trim();
    const nameKey = name.replace(/\s+/g, " ").toLocaleLowerCase();
    if (!name || LEGACY_STAFF_NON_EMPLOYEE_LABELS.has(nameKey)) continue;
    const employee = employeesBySourceRow.get(row.id) ?? employeesByName.get(nameKey);
    if (!employee || existingIds.has(employee.id)) continue;
    const attendance = {};
    for (let day = 1; day <= days; day++) {
      const mark = String(cells[day + 3] ?? "").trim().toUpperCase();
      if (STAFF_ATTENDANCE_CODES.includes(mark)) attendance[day] = mark;
    }
    const legacyAdvance = Number(String(cells[39] ?? "").replace(/,/g, "").trim()) || 0;
    if (legacyAdvance > 0) legacyAdvanceCount++;
    batch.set(staffMonthEmployeeDocument(month, employee.id), {
      employeeId: employee.id,
      month,
      employeeName: employee.name,
      type: employee.type ?? "",
      monthlySalary: employee.monthlySalary ?? "",
      attendance,
      payments: [],
      legacyAdvanceAmount: legacyAdvance > 0 ? legacyAdvance : 0,
      importedFromLegacyWorkbook: true,
      updatedAt: timestamp,
    });
    existingIds.add(employee.id);
    writes++;
    if (writes === 400) {
      await batch.commit();
      batch = writeBatch(db);
      writes = 0;
    }
  }
  if (writes) await batch.commit();
  const savedDivisor = monthSnapshot.exists() ? monthSnapshot.data().perDayDivisor : undefined;
  if (savedDivisor === undefined) {
    await setDoc(staffMonthDocument(month), {
      perDayDivisor: divisor,
      updatedAt: timestamp,
    }, { merge: true });
  }
  return legacyAdvanceCount ? { month, employeeCount: legacyAdvanceCount } : null;
}

function stopStaffListeners() {
  state.staffUnsubscribes.forEach((unsubscribe) => unsubscribe());
  state.staffUnsubscribes = [];
  state.staffMonthUnsubscribes.forEach((unsubscribe) => unsubscribe());
  state.staffMonthUnsubscribes = [];
}

async function ensureSundayAttendance(month) {
  for (const employee of state.staffEmployees) {
    const record = state.staffPayrollRecords.get(employee.id);
    const attendance = { ...(record?.attendance ?? {}) };
    let changed = false;
    const days = daysInStaffMonth(month);
    for (let day = 1; day <= days; day++) {
      if (defaultAttendanceValue(month, day) === "H" && !attendance[day]) {
        attendance[day] = "H";
        changed = true;
      }
    }
    if (changed) {
      await updateStaffMonthlyRecord(employee, (current) => ({
        ...current,
        attendance,
      }));
    }
  }
}

async function loadStaffBacklogs(month) {
  const map = new Map();
  const months = [];
  let year = 2026;
  let monthNumber = 12;
  const target = Number(month.replace("-", ""));
  while (year * 100 + monthNumber < target) {
    months.push(`${year}-${String(monthNumber).padStart(2, "0")}`);
    monthNumber++;
    if (monthNumber > 12) {
      monthNumber = 1;
      year++;
    }
  }
  for (const priorMonth of months) {
    const snapshot = await getDocs(collection(db, "sheets", "salary_attendance", "months", priorMonth, "employees"));
    snapshot.docs.forEach((item) => {
      const record = item.data();
      const employee = state.staffEmployees.find((entry) => entry.id === item.id);
      if (!employee) return;
      const days = daysInStaffMonth(priorMonth);
      const attendance = Object.fromEntries(
        Object.entries(record.attendance ?? {}).filter(([, value]) => ["P", "A", "H"].includes(value)),
      );
      const payroll = calculateStaffPayroll({
        type: record.type ?? employee.type,
        monthlySalary: record.monthlySalary ?? employee.monthlySalary,
        attendance,
        daysInMonth: days,
        divisor: days,
        paidAmount: sumStaffPayments(record.payments),
      });
      if (payroll.ready) {
        map.set(employee.id, (map.get(employee.id) ?? 0) + payroll.balanceDue);
      }
    });
  }
  state.staffBacklogRecords = map;
  renderStaffRegister();
}

function listenToStaffMonth(month) {
  stopStaffMonthListeners();
  state.staffMonth = month;
  state.staffPayrollRecords = new Map();
  state.staffPeriodLoaded = false;
  state.staffMonthSettings = { perDayDivisor: daysInStaffMonth(month) };
  renderStaffRegister();

  state.staffMonthUnsubscribes.push(onSnapshot(
    staffMonthDocument(month),
    (snapshot) => {
      if (!isStaffSheet() || state.staffMonth !== month) return;
      const settings = snapshot.exists() ? snapshot.data() : {};
      state.staffMonthSettings = {
        ...settings,
        perDayDivisor: settings.perDayDivisor ?? daysInStaffMonth(month),
      };
      renderStaffRegister();
    },
    (error) => {
      state.staffError = `Payroll settings could not be loaded: ${error.message}`;
      renderStaffRegister();
      showToast(state.staffError, true);
    },
  ));
  state.staffMonthUnsubscribes.push(onSnapshot(
    collection(db, "sheets", "salary_attendance", "months", month, "employees"),
    (snapshot) => {
      if (!isStaffSheet() || state.staffMonth !== month) return;
      state.staffPayrollRecords = new Map(snapshot.docs.map((item) => [item.id, item.data()]));
      state.staffPeriodLoaded = true;
      state.staffError = "";
      ensureSundayAttendance(month).catch((error) =>
        showToast(`Could not initialize Sunday attendance: ${error.message}`, true),
      );
      if (state.staffView === "salary") {
        loadStaffBacklogs(month).catch((error) =>
          showToast(`Could not calculate salary backlog: ${error.message}`, true),
        );
      }
      renderStaffRegister();
    },
    (error) => {
      state.staffError = `Monthly attendance could not be loaded: ${error.message}`;
      state.staffPeriodLoaded = true;
      renderStaffRegister();
      showToast(state.staffError, true);
    },
  ));
}

function stopStaffMonthListeners() {
  state.staffMonthUnsubscribes.forEach((unsubscribe) => unsubscribe());
  state.staffMonthUnsubscribes = [];
}

function staffPeriodValue(record, employee, field) {
  const value = record?.[field];
  return value === undefined || value === null || value === "" ? employee[field] ?? "" : value;
}

function staffMonthDate(month, day) {
  return `${month}-${String(day).padStart(2, "0")}`;
}

function staffMonthLabel(month) {
  return new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric" })
    .format(new Date(`${month}-01T00:00:00`));
}

function renderStaffRegister() {
  if (state.staffView === "salary") {
    renderStaffSalary();
    return;
  }
  renderStaffAttendance();
}

function renderStaffAttendance() {
  const tableWrap = document.querySelector("#staff-table-wrap");
  if (!tableWrap || !isStaffSheet()) return;
  const month = state.staffMonth;
  const days = daysInStaffMonth(month);
  const search = state.search;
  const employees = state.staffEmployees.filter((employee) =>
    (state.showInactiveStaff || employee.active !== false)
      && String(employee.name ?? "").toLocaleLowerCase().includes(search),
  );
  const summary = document.querySelector("#staff-summary");
  if (summary) {
    let present = 0, absent = 0, half = 0;
    employees.forEach((employee) => {
      const attendance = state.staffPayrollRecords.get(employee.id)?.attendance ?? {};
      for (let day = 1; day <= days; day++) {
        const value = attendance[day] ?? defaultAttendanceValue(month, day);
        if (value === "P") present++;
        if (value === "A") absent++;
        if (value === "H") half++;
      }
    });
    summary.innerHTML = `<div class="staff-report-table-wrap"><table class="staff-report-table"><thead><tr><th>Employees</th><th>P marks</th><th>A marks</th><th>H marks</th></tr></thead><tbody><tr><td>${employees.length}</td><td>${present}</td><td>${absent}</td><td>${half}</td></tr></tbody></table></div>`;
  }
  document.querySelector("#staff-period-title").textContent = `${staffMonthLabel(month)} attendance`;
  document.querySelector("#staff-row-count").textContent = `${employees.length} ${employees.length === 1 ? "employee" : "employees"}`;
  const notice = document.querySelector("#staff-notice");
  if (notice) notice.innerHTML = state.staffError
    ? `<p class="staff-error-message">${escapeHtml(state.staffError)}</p>`
    : "";
  if (!state.staffRosterLoaded || !state.staffPeriodLoaded) {
    tableWrap.innerHTML = '<div class="table-loading"><span class="spinner"></span>Loading attendance records…</div>';
    return;
  }
  if (!employees.length) {
    tableWrap.innerHTML = `<div class="staff-empty-state"><span class="empty-icon">♧</span><h3>No employees found</h3><p>Add employees to build this month's attendance sheet.</p><button class="button button-primary" type="button" id="staff-empty-add">＋ Add employee</button></div>`;
    tableWrap.querySelector("#staff-empty-add")?.addEventListener("click", () => openStaffEmployeeEditor());
    return;
  }
  const dayHeaders = Array.from({ length: days }, (_, index) => {
    const day = index + 1;
    const weekday = new Date(`${staffMonthDate(month, day)}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short" });
    return `<th class="staff-day-header"><span>${day}</span><small>${escapeHtml(weekday)}</small></th>`;
  }).join("");
  const employeeRows = employees.map((employee) => {
    const attendance = state.staffPayrollRecords.get(employee.id)?.attendance ?? {};
    const attendanceCells = Array.from({ length: days }, (_, index) => {
      const day = index + 1;
      const value = attendance[day] ?? defaultAttendanceValue(month, day);
      const cellClass = `staff-attendance-${value.toLowerCase()}`;
      return `<td class="staff-day-cell ${cellClass}"><select data-staff-attendance="${escapeHtml(employee.id)}" data-day="${day}" aria-label="${escapeHtml(employee.name)} attendance on ${escapeHtml(staffMonthDate(month, day))}"><option value="" ${value ? "" : "selected"}>—</option>${STAFF_ATTENDANCE_CODES.map((code) => `<option value="${code}" ${value === code ? "selected" : ""}>${code}</option>`).join("")}</select></td>`;
    }).join("");
    return `<tr><td class="staff-employee-cell"><strong>${escapeHtml(employee.name || "Unnamed employee")}</strong><small>${employee.active === false ? "Inactive" : "Employee"}</small></td>${attendanceCells}<td class="staff-actions-cell"><button class="text-button" type="button" data-staff-edit="${escapeHtml(employee.id)}">Edit</button></td></tr>`;
  }).join("");
  tableWrap.innerHTML = `<table class="staff-table"><thead><tr><th class="staff-employee-heading">Name</th>${dayHeaders}<th>Actions</th></tr></thead><tbody>${employeeRows}</tbody></table>`;
  tableWrap.querySelectorAll("[data-staff-attendance]").forEach((select) => {
    select.addEventListener("change", async (event) => {
      const target = event.currentTarget;
      const employee = state.staffEmployees.find((item) => item.id === target.dataset.staffAttendance);
      if (!employee) return;
      const day = target.dataset.day;
      const code = target.value;
      try {
        const next = await updateStaffMonthlyRecord(employee, (record) => {
          const attendance = { ...record.attendance };
          if (code) attendance[day] = code;
          else delete attendance[day];
          return { ...record, attendance };
        });
        state.staffPayrollRecords.set(employee.id, next);
        renderStaffRegister();
      } catch (error) {
        showToast(`Could not save attendance: ${error.message}`, true);
        renderStaffRegister();
      }
    });
  });
  tableWrap.querySelectorAll("[data-staff-edit]").forEach((button) =>
    button.addEventListener("click", () => openStaffEmployeeEditor(button.dataset.staffEdit)),
  );
}

function renderStaffSalary() {
  const tableWrap = document.querySelector("#staff-table-wrap");
  if (!tableWrap || !isStaffSheet()) return;
  const month = state.staffMonth;
  const days = daysInStaffMonth(month);
  const divisor = days;
  const search = state.search;
  const employees = state.staffEmployees.filter((employee) =>
    (state.showInactiveStaff || employee.active !== false)
      && String(employee.name ?? "").toLocaleLowerCase().includes(search),
  );
  const rows = employees.map((employee) => {
    const record = state.staffPayrollRecords.get(employee.id);
    const type = staffPeriodValue(record, employee, "type") || "Not set";
    const monthlySalary = Number(staffPeriodValue(record, employee, "monthlySalary") || 0);
    const attendance = record?.attendance ?? {};
    let absentDays = 0;
    for (let day = 1; day <= days; day++) {
      const value = attendance[day] ?? defaultAttendanceValue(month, day);
      if (value === "A") absentDays++;
      if (value === "H") absentDays += 0.5;
    }
    const payroll = calculateStaffPayroll({
      type,
      monthlySalary,
      attendance: Object.fromEntries(Array.from({ length: days }, (_, i) => {
        const value = attendance[i + 1] ?? defaultAttendanceValue(month, i + 1);
        return ["P", "A", "H"].includes(value) ? [i + 1, value] : [i + 1, ""];
      }).filter(([, value]) => ["P", "A", "H"].includes(value))),
      daysInMonth: days,
      divisor,
      paidAmount: sumStaffPayments(record?.payments),
    });
    const backlog = Number(state.staffBacklogRecords.get(employee.id) ?? 0);
    return { employee, type, monthlySalary, absentDays, payroll, backlog };
  });
  const summary = document.querySelector("#staff-summary");
  if (summary) {
    const monthly = rows.reduce((n, row) => n + (row.payroll.ready ? row.payroll.projectedSalary : 0), 0);
    const paid = rows.reduce((n, row) => n + row.payroll.paidAmount, 0);
    const backlog = rows.reduce((n, row) => n + row.backlog, 0);
    summary.innerHTML = `<div class="staff-report-table-wrap"><table class="staff-report-table"><thead><tr><th>Actual salary</th><th>Salary paid</th><th>Salary backlog</th><th>Remaining salary</th></tr></thead><tbody><tr><td>${escapeHtml(preciseMoney(monthly))}</td><td>${escapeHtml(preciseMoney(paid))}</td><td>${escapeHtml(preciseMoney(backlog))}</td><td>${escapeHtml(preciseMoney(Math.max(0, monthly - paid) + backlog))}</td></tr></tbody></table></div>`;
  }
  document.querySelector("#staff-period-title").textContent = `${staffMonthLabel(month)} salary`;
  document.querySelector("#staff-row-count").textContent = `${employees.length} ${employees.length === 1 ? "employee" : "employees"}`;
  const employeeRows = rows.map(({ employee, type, monthlySalary, absentDays, payroll, backlog }) => `<tr>
    <td class="staff-employee-cell"><strong>${escapeHtml(employee.name || "Unnamed employee")}</strong><small>${employee.active === false ? "Inactive" : "Employee"}</small></td>
    <td>${escapeHtml(type)}</td>
    <td class="staff-number-cell">${payroll.ready ? absentDays.toLocaleString("en-IN", { maximumFractionDigits: 1 }) : "—"}</td>
    <td class="staff-money-cell">${payroll.ready ? escapeHtml(preciseMoney(payroll.projectedSalary)) : "—"}</td>
    <td class="staff-money-cell">${escapeHtml(preciseMoney(payroll.paidAmount))}</td>
    <td class="staff-money-cell">${escapeHtml(preciseMoney(backlog))}</td>
    <td class="staff-money-cell">${payroll.ready ? escapeHtml(preciseMoney(Math.max(0, payroll.projectedSalary - payroll.paidAmount) + backlog)) : "—"}</td>
    <td class="staff-actions-cell"><button class="text-button" type="button" data-staff-edit="${escapeHtml(employee.id)}">Edit</button><button class="text-button" type="button" data-staff-payments="${escapeHtml(employee.id)}">Payments (${(state.staffPayrollRecords.get(employee.id)?.payments?.length ?? 0)})</button></td>
  </tr>`).join("");
  tableWrap.innerHTML = `<table class="staff-table"><thead><tr><th class="staff-employee-heading">Name</th><th>Type</th><th>Absent days</th><th>Actual salary</th><th>Salary paid</th><th>Salary backlog</th><th>Remaining salary</th><th>Actions</th></tr></thead><tbody>${employeeRows}</tbody></table>`;
  tableWrap.querySelectorAll("[data-staff-payments]").forEach((button) =>
    button.addEventListener("click", () => openStaffPayments(button.dataset.staffPayments)),
  );
  tableWrap.querySelectorAll("[data-staff-edit]").forEach((button) =>
    button.addEventListener("click", () => openStaffEmployeeEditor(button.dataset.staffEdit)),
  );
}

function defaultAttendanceValue(month, day) {
  const date = new Date(`${month}-${String(day).padStart(2, "0")}T00:00:00`);
  return date.getDay() === 0 ? "H" : "";
}

function renderStaffAttendanceSplit() {
  const tableWrap = document.querySelector("#staff-table-wrap");
  if (!tableWrap || !isStaffSheet()) return;
  const month = state.staffMonth;
  const days = daysInStaffMonth(month);
  const divisor = Number(state.staffMonthSettings?.perDayDivisor ?? days);
  const search = state.search;
  const activeEmployees = state.staffEmployees.filter((employee) => employee.active !== false);
  const employees = state.staffEmployees.filter((employee) =>
    (state.showInactiveStaff || employee.active !== false)
      && String(employee.name ?? "").toLocaleLowerCase().includes(search),
  );
  const calculateEmployeeRow = (employee) => {
    const record = state.staffPayrollRecords.get(employee.id);
    const payrollType = staffPeriodValue(record, employee, "type");
    const monthlySalary = staffPeriodValue(record, employee, "monthlySalary");
    let paidAmount = 0;
    try {
      paidAmount = sumStaffPayments(record?.payments);
      return {
        employee,
        record,
        payroll: calculateStaffPayroll({
          type: payrollType,
          monthlySalary,
          attendance: record?.attendance ?? {},
          daysInMonth: days,
          divisor,
          paidAmount,
        }),
        paidAmount,
        calculationError: "",
      };
    } catch (error) {
      return {
        employee,
        record,
        payroll: null,
        paidAmount: error.message.includes("Payroll payment") ? null : paidAmount,
        calculationError: error.message,
      };
    }
  };
  const payrollRows = employees.map(calculateEmployeeRow);
  const summaryRows = activeEmployees.map(calculateEmployeeRow);
  const paymentDataError = summaryRows.some(({ paidAmount }) => paidAmount === null);
  const payrollsForSummary = summaryRows.map(({ payroll, paidAmount }) => payroll ?? ({
    ready: false,
    paidAmount: paidAmount ?? 0,
  }));
  const totals = summarizeStaffPayroll(payrollsForSummary);
  const summary = document.querySelector("#staff-summary");
  if (summary) {
    summary.innerHTML = `
      <div class="staff-report-table-wrap">
        <table class="staff-report-table">
          <thead><tr><th>Monthly salary</th><th>Attendance deductions</th><th>Projected payroll</th><th>Paid this month</th><th>Balance due</th></tr></thead>
          <tbody><tr>
            <td>${escapeHtml(preciseMoney(totals.monthlySalary))}</td>
            <td>${escapeHtml(preciseMoney(totals.deduction))}</td>
            <td>${escapeHtml(preciseMoney(totals.projectedSalary))}</td>
            <td>${paymentDataError ? "Check history" : escapeHtml(preciseMoney(totals.paidAmount))}</td>
            <td>${escapeHtml(preciseMoney(totals.balanceDue))}</td>
          </tr></tbody>
        </table>
      </div>`;
  }
  document.querySelector("#staff-period-title").textContent = `${staffMonthLabel(month)} payroll`;
  document.querySelector("#staff-row-count").textContent = `${employees.length} ${employees.length === 1 ? "employee" : "employees"}`;
  const divisorInput = document.querySelector("#staff-divisor");
  if (divisorInput && document.activeElement !== divisorInput) divisorInput.value = String(state.staffMonthSettings?.perDayDivisor ?? days);
  const notice = document.querySelector("#staff-notice");
  const incompleteCount = summaryRows.filter(({ payroll }) => !payroll?.ready).length;
  const invalidDivisor = !Number.isFinite(divisor) || divisor <= 0;
  const noticeMessages = [];
  if (state.staffError) {
    noticeMessages.push(`<p class="staff-error-message">${escapeHtml(state.staffError)}</p>`);
  } else {
    if (paymentDataError) {
      noticeMessages.push('<p class="staff-error-message">At least one payroll payment history is invalid. Review the affected employee records before relying on the paid total.</p>');
    }
    if (invalidDivisor) {
      noticeMessages.push('<p class="staff-warning-message">The per-day divisor must be greater than zero before Wage payroll can be calculated.</p>');
    }
    if (state.staffLegacyAdvance?.month === month) {
      const count = state.staffLegacyAdvance.employeeCount;
      noticeMessages.push(`<p class="staff-warning-message">${count} imported employee row${count === 1 ? " has" : "s have"} a legacy salary advance without payment dates or methods. It was not posted to Expenses; record it in Payments only if it has not already been entered as an expense.</p>`);
    }
    if (incompleteCount) {
      noticeMessages.push(`<p class="staff-warning-message">${incompleteCount} employee${incompleteCount === 1 ? " needs" : "s need"} a valid pay type and monthly salary before payroll can be calculated. No missing type is assumed.</p>`);
    }
  }
  notice.innerHTML = noticeMessages.join("");

  if (!state.staffRosterLoaded || !state.staffPeriodLoaded) {
    tableWrap.innerHTML = '<div class="table-loading"><span class="spinner"></span>Loading payroll records…</div>';
    return;
  }
  if (!employees.length) {
    tableWrap.innerHTML = `<div class="staff-empty-state"><span class="empty-icon">♧</span><h3>${state.staffEmployees.length ? "No employees match this view" : "No staff records yet"}</h3><p>${state.staffEmployees.length ? "Try another search or show inactive employees." : "Add employees here, or import the Staff & Attendance rows from your workbook."}</p>${state.staffEmployees.length ? "" : '<button class="button button-primary" type="button" id="staff-empty-add">＋ Add employee</button>'}</div>`;
    tableWrap.querySelector("#staff-empty-add")?.addEventListener("click", () => openStaffEmployeeEditor());
    return;
  }

  const dayHeaders = Array.from({ length: days }, (_, index) => {
    const day = index + 1;
    const weekday = new Date(`${staffMonthDate(month, day)}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short" });
    return `<th class="staff-day-header"><span>${day}</span><small>${escapeHtml(weekday)}</small></th>`;
  }).join("");
  const employeeRows = payrollRows.map(({ employee, record, payroll, calculationError, paidAmount }) => {
    const type = staffPeriodValue(record, employee, "type");
    const salary = staffPeriodValue(record, employee, "monthlySalary");
    const attendance = record?.attendance ?? {};
    const attendanceCells = Array.from({ length: days }, (_, index) => {
      const day = index + 1;
      const value = attendance[day] ?? "";
      const cellClass = value ? `staff-attendance-${value.toLowerCase()}` : "";
      return `<td class="staff-day-cell ${cellClass}"><select data-staff-attendance="${escapeHtml(employee.id)}" data-day="${day}" aria-label="${escapeHtml(employee.name)} attendance on ${escapeHtml(staffMonthDate(month, day))}"><option value="" ${value ? "" : "selected"}>—</option>${STAFF_ATTENDANCE_CODES.map((code) => `<option value="${code}" ${value === code ? "selected" : ""}>${code}</option>`).join("")}</select></td>`;
    }).join("");
    const payrollState = calculationError
      ? `<span class="staff-payroll-status staff-payroll-status-error" title="${escapeHtml(calculationError)}">${calculationError.includes("divisor") ? "Check divisor" : "Check data"}</span>`
      : !payroll?.ready
        ? `<span class="staff-payroll-status staff-payroll-status-warning">${escapeHtml(payroll?.missing.join(" · ") ?? "Incomplete")}</span>`
        : payroll.overpaidAmount > 0
          ? '<span class="staff-payroll-status staff-payroll-status-advance">Advance</span>'
          : payroll.balanceDue === 0
            ? '<span class="staff-payroll-status staff-payroll-status-paid">Paid</span>'
            : payroll.paidAmount > 0
              ? '<span class="staff-payroll-status staff-payroll-status-partial">Part-paid</span>'
              : '<span class="staff-payroll-status">Unpaid</span>';
    return `<tr>
      <td class="staff-employee-cell"><strong>${escapeHtml(employee.name || "Unnamed employee")}</strong><small>${employee.active === false ? "Inactive" : "Employee"}</small></td>
      <td>${escapeHtml(type || "Not set")}</td>
      <td class="staff-money-cell">${salary === "" ? "—" : escapeHtml(preciseMoney(salary))}</td>
      <td class="staff-money-cell">${payroll?.perDaySalary === null || payroll?.perDaySalary === undefined ? "—" : escapeHtml(preciseMoney(payroll.perDaySalary))}</td>
      ${attendanceCells}
      <td class="staff-number-cell">${payroll?.ready ? payroll.presentDays.toLocaleString("en-IN", { maximumFractionDigits: 1 }) : "—"}</td>
      <td class="staff-number-cell">${payroll?.ready ? payroll.absentDays.toLocaleString("en-IN", { maximumFractionDigits: 1 }) : "—"}</td>
      <td class="staff-money-cell">${payroll?.ready ? escapeHtml(preciseMoney(payroll.deduction)) : "—"}</td>
      <td class="staff-money-cell">${payroll?.ready ? escapeHtml(preciseMoney(payroll.projectedSalary)) : "—"}</td>
      <td class="staff-money-cell">${paidAmount === null ? "Check" : escapeHtml(preciseMoney(paidAmount))}</td>
      <td class="staff-money-cell">${payroll?.ready ? escapeHtml(preciseMoney(payroll.balanceDue)) : "—"}</td>
      <td>${payrollState}</td>
      <td class="staff-actions-cell"><button class="text-button" type="button" data-staff-edit="${escapeHtml(employee.id)}">Edit</button><button class="text-button" type="button" data-staff-payments="${escapeHtml(employee.id)}">Payments (${record?.payments?.length ?? 0})</button></td>
    </tr>`;
  }).join("");
  tableWrap.innerHTML = `
    <table class="staff-table">
      <thead><tr><th class="staff-employee-heading">Employee</th><th>Type</th><th>Monthly salary</th><th>Per-day</th>${dayHeaders}<th>Present</th><th>Absent</th><th>Deduction</th><th>Projected</th><th>Paid</th><th>Balance</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>${employeeRows}</tbody>
    </table>`;

  tableWrap.querySelectorAll("[data-staff-attendance]").forEach((select) => {
    select.addEventListener("change", async (event) => {
      const target = event.currentTarget;
      const employee = state.staffEmployees.find((item) => item.id === target.dataset.staffAttendance);
      if (!employee) return;
      const selectedDay = target.dataset.day;
      const selectedCode = target.value;
      try {
        const next = await updateStaffMonthlyRecord(employee, (record) => {
          const attendance = { ...record.attendance };
          if (selectedCode) attendance[selectedDay] = selectedCode;
          else delete attendance[selectedDay];
          return { ...record, attendance };
        });
        if (state.staffMonth === month) state.staffPayrollRecords.set(employee.id, next);
        renderStaffRegister();
      } catch (error) {
        showToast(`Could not save attendance: ${error.message}`, true);
        renderStaffRegister();
      }
    });
  });
  tableWrap.querySelectorAll("[data-staff-edit]").forEach((button) =>
    button.addEventListener("click", () => openStaffEmployeeEditor(button.dataset.staffEdit)),
  );
  tableWrap.querySelectorAll("[data-staff-payments]").forEach((button) =>
    button.addEventListener("click", () => openStaffPayments(button.dataset.staffPayments)),
  );
}

async function saveStaffMonthDivisor() {
  const month = state.staffMonth;
  const input = document.querySelector("#staff-divisor");
  const divisor = Number(input?.value);
  if (!Number.isFinite(divisor) || divisor <= 0) {
    showToast("The per-day divisor must be greater than zero.", true);
    return;
  }
  const button = document.querySelector("#staff-save-divisor");
  button.disabled = true;
  try {
    await setDoc(staffMonthDocument(month), {
      perDayDivisor: divisor,
      updatedAt: new Date().toISOString(),
    }, { merge: true });
    showToast(`Per-day divisor saved for ${staffMonthLabel(month)}.`);
  } catch (error) {
    showToast(`Could not save the per-day divisor: ${error.message}`, true);
  } finally {
    button.disabled = false;
  }
}

function staffPayrollRecord(employee, existing, month) {
  return {
    ...existing,
    employeeId: employee.id,
    month,
    employeeName: existing.employeeName || employee.name,
    type: existing.type ?? employee.type ?? "",
    monthlySalary: existing.monthlySalary ?? employee.monthlySalary ?? "",
    attendance: existing.attendance ?? {},
    payments: Array.isArray(existing.payments) ? existing.payments : [],
  };
}

async function updateStaffMonthlyRecord(employee, updateRecord, syncExpense = false, month = state.staffMonth) {
  const monthRef = staffMonthEmployeeDocument(month, employee.id);
  const expenseRef = staffExpenseDocument(month, employee.id);
  const expenseHeaders = [...state.staffExpenseHeaders];
  const expenseIndexes = state.staffExpenseIndexes;
  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(monthRef);
    const existing = snapshot.exists() ? snapshot.data() : {};
    const current = staffPayrollRecord(employee, existing, month);
    const updated = updateRecord(current);
    const next = {
      ...updated,
      employeeId: employee.id,
      month,
      updatedAt: new Date().toISOString(),
    };
    transaction.set(monthRef, next);
    if (syncExpense) {
      if (next.payments.length) {
        transaction.set(expenseRef, buildStaffExpenseRecord({
          month,
          employeeId: employee.id,
          employeeName: next.employeeName || employee.name,
          payments: next.payments,
          headers: expenseHeaders,
          indexes: expenseIndexes,
        }));
      } else if (existing.payments?.length) {
        transaction.delete(expenseRef);
      }
    }
    return next;
  });
}

async function applyStaffProfileToMonth(employee, profile, month) {
  const monthRef = staffMonthEmployeeDocument(month, employee.id);
  const expenseRef = staffExpenseDocument(month, employee.id);
  const expenseHeaders = [...state.staffExpenseHeaders];
  const expenseIndexes = state.staffExpenseIndexes;
  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(monthRef);
    if (!snapshot.exists()) return null;
    const existing = snapshot.data();
    const next = {
      ...existing,
      employeeId: employee.id,
      month,
      employeeName: profile.name,
      type: profile.type,
      monthlySalary: profile.monthlySalary,
      updatedAt: new Date().toISOString(),
    };
    transaction.set(monthRef, next);
    if (next.payments?.length) {
      transaction.set(expenseRef, buildStaffExpenseRecord({
        month,
        employeeId: employee.id,
        employeeName: profile.name,
        payments: next.payments,
        headers: expenseHeaders,
        indexes: expenseIndexes,
      }));
    }
    return next;
  });
}

async function openStaffEmployeeEditor(employeeId = "") {
  const employee = state.staffEmployees.find((item) => item.id === employeeId);
  if (employeeId && !employee) return;
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  const appliesToSelectedMonth = state.staffMonth === localBusinessDate().slice(0, 7);
  backdrop.innerHTML = `
    <section class="import-dialog staff-editor-dialog" role="dialog" aria-modal="true" aria-labelledby="staff-editor-title">
      <header class="import-dialog-heading">
        <p class="eyebrow">STAFF PROFILE</p>
        <h2 id="staff-editor-title">${employee ? "Edit employee" : "Add employee"}</h2>
        <p>These defaults are used when a new monthly payroll record is created.</p>
      </header>
      <form id="staff-editor-form">
        <div class="row-editor-fields">
          <label class="row-field"><span>Employee name</span><input name="name" maxlength="100" required value="${escapeHtml(employee?.name ?? "")}"></label>
          <label class="row-field"><span>Pay type</span><select name="type" required><option value="">Choose type</option>${STAFF_TYPES.map((type) => `<option value="${type}" ${employee?.type === type ? "selected" : ""}>${type}</option>`).join("")}</select></label>
          <label class="row-field"><span>Monthly salary (₹)</span><input name="monthlySalary" type="number" min="0" step="0.01" required value="${escapeHtml(employee?.monthlySalary ?? "")}"></label>
          <label class="row-field"><span>Status</span><select name="active"><option value="true" ${employee?.active === false ? "" : "selected"}>Active</option><option value="false" ${employee?.active === false ? "selected" : ""}>Inactive</option></select></label>
        </div>
        ${employee ? `<label class="staff-apply-month"><input name="applyToMonth" type="checkbox" ${appliesToSelectedMonth ? "checked" : ""}><span>Also update the saved ${escapeHtml(staffMonthLabel(state.staffMonth))} pay type and salary</span></label>` : ""}
        <p class="staff-editor-note">Saved month records keep their own pay details unless you choose to update the selected month. Inactive employees remain available in past payrolls.</p>
        <p id="staff-editor-error" class="error-message" role="alert"></p>
        <div class="modal-actions"><button class="button button-secondary" type="button" id="staff-editor-cancel">Cancel</button><button class="button button-primary" type="submit">Save employee</button></div>
      </form>
    </section>`;
  document.body.append(backdrop);
  const close = () => backdrop.remove();
  backdrop.querySelector("#staff-editor-cancel").addEventListener("click", close);
  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop) close();
  });
  backdrop.querySelector("#staff-editor-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const name = String(data.get("name") ?? "").trim().replace(/\s+/g, " ");
    const type = String(data.get("type") ?? "");
    const monthlySalary = Number(data.get("monthlySalary"));
    const active = data.get("active") === "true";
    if (!name || !STAFF_TYPES.includes(type) || !Number.isFinite(monthlySalary) || monthlySalary < 0) {
      backdrop.querySelector("#staff-editor-error").textContent = "Enter a name, a pay type, and a valid non-negative monthly salary.";
      return;
    }
    const saveButton = form.querySelector('[type="submit"]');
    saveButton.disabled = true;
    saveButton.textContent = "Saving…";
    let profileSaved = false;
    try {
      const employeeRef = employee
        ? doc(db, "sheets", "salary_attendance", "employees", employee.id)
        : doc(staffEmployeesCollection());
      const profile = {
        name,
        type,
        monthlySalary,
        active,
        order: employee?.order ?? Math.max(-1, ...state.staffEmployees.map((item) => numericValue(item.order))) + 1,
        sourceRowId: employee?.sourceRowId ?? "",
        updatedAt: new Date().toISOString(),
      };
      await setDoc(employeeRef, profile, { merge: true });
      profileSaved = true;
      if (employee && data.get("applyToMonth") === "on") {
        const targetMonth = state.staffMonth;
        const updatedPeriod = await applyStaffProfileToMonth(employee, profile, targetMonth);
        if (updatedPeriod && state.staffMonth === targetMonth) {
          state.staffPayrollRecords.set(employee.id, updatedPeriod);
        }
      }
      close();
      renderStaffRegister();
      showToast(employee ? "Employee updated." : "Employee added.");
    } catch (error) {
      saveButton.disabled = false;
      saveButton.textContent = "Save employee";
      backdrop.querySelector("#staff-editor-error").textContent = profileSaved
        ? `Profile saved, but this month's payroll could not be updated: ${error.message}`
        : `Could not save employee: ${error.message}`;
    }
  });
}

function defaultStaffPaymentDate(month) {
  const today = localBusinessDate();
  return today.startsWith(`${month}-`) ? today : `${month}-01`;
}

function validateStaffPayment(payment, month) {
  const amount = Number(payment.amount);
  const date = String(payment.date ?? "");
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("Enter a payment amount greater than zero.");
  if (!date.startsWith(`${month}-`)) throw new Error(`Payment date must be within ${staffMonthLabel(month)}.`);
  const day = Number(date.slice(-2));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || day < 1 || day > daysInStaffMonth(month)) {
    throw new Error("Enter a valid payment date within the selected month.");
  }
  return {
    ...payment,
    amount: Math.round((amount + Number.EPSILON) * 100) / 100,
    date,
    method: String(payment.method ?? "Cash"),
    note: String(payment.note ?? "").trim().slice(0, 120),
  };
}

function openStaffPayments(employeeId) {
  const employee = state.staffEmployees.find((item) => item.id === employeeId);
  if (!employee) return;
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  document.body.append(backdrop);
  try {
    renderStaffPaymentDialog(backdrop, employee);
  } catch (error) {
    backdrop.remove();
    showToast(`Could not read this employee's payment history: ${error.message}`, true);
  }
}

function renderStaffPaymentDialog(backdrop, employee) {
  const month = state.staffMonth;
  const record = state.staffPayrollRecords.get(employee.id) ?? {};
  const payments = Array.isArray(record.payments) ? [...record.payments] : [];
  payments.sort((left, right) => String(right.date ?? "").localeCompare(String(left.date ?? "")));
  const totalPaid = sumStaffPayments(payments);
  backdrop.innerHTML = `
    <section class="import-dialog staff-payment-dialog" role="dialog" aria-modal="true" aria-labelledby="staff-payment-title">
      <header class="import-dialog-heading">
        <p class="eyebrow">PAYROLL PAYMENTS · ${escapeHtml(staffMonthLabel(month).toUpperCase())}</p>
        <h2 id="staff-payment-title">${escapeHtml(employee.name)}</h2>
        <p>Record each payment or advance. The monthly Expenses entry is automatically updated to the cumulative amount paid.</p>
      </header>
      <div class="staff-payment-summary"><span>Paid this month</span><strong>${escapeHtml(preciseMoney(totalPaid))}</strong><span>${payments.length} ${payments.length === 1 ? "payment" : "payments"}</span></div>
      <div class="staff-payment-history">
        <h3>Payment history</h3>
        ${payments.length ? `<ul>${payments.map((payment) => `
          <li><div><strong>${escapeHtml(preciseMoney(payment.amount))}</strong><span>${escapeHtml(payment.date)} · ${escapeHtml(payment.method || "Other")}${payment.note ? ` · ${escapeHtml(payment.note)}` : ""}</span></div><div class="staff-payment-actions"><button class="text-button" type="button" data-edit-staff-payment="${escapeHtml(payment.id)}">Edit</button><button class="text-button user-delete-button" type="button" data-remove-staff-payment="${escapeHtml(payment.id)}">Remove</button></div></li>
        `).join("")}</ul>` : '<p class="muted">No salary payments recorded for this month.</p>'}
      </div>
      <form id="staff-payment-form" class="staff-payment-form">
        <h3 id="staff-payment-form-title">Record payment or advance</h3>
        <input name="paymentId" type="hidden">
        <label class="row-field"><span>Date</span><input name="date" type="date" required value="${escapeHtml(defaultStaffPaymentDate(month))}"></label>
        <label class="row-field"><span>Amount (₹)</span><input name="amount" type="number" min="0.01" step="0.01" required></label>
        <label class="row-field"><span>Method</span><select name="method"><option>Cash</option><option>Online</option><option>Bank transfer</option><option>Other</option></select></label>
        <label class="row-field"><span>Note (optional)</span><input name="note" maxlength="120" placeholder="Advance, salary installment…"></label>
        <p id="staff-payment-error" class="error-message" role="alert"></p>
        <div class="modal-actions"><button id="staff-payment-cancel" class="button button-secondary" type="button">Close</button><button id="staff-payment-cancel-edit" class="button button-secondary" type="button" hidden>Cancel edit</button><button class="button button-primary" type="submit">Save payment</button></div>
      </form>
    </section>`;
  const close = () => backdrop.remove();
  backdrop.querySelector("#staff-payment-cancel").addEventListener("click", close);
  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop) close();
  });
  backdrop.querySelectorAll("[data-edit-staff-payment]").forEach((button) => {
    button.addEventListener("click", () => {
      const payment = payments.find((item) => item.id === button.dataset.editStaffPayment);
      if (!payment) return;
      const form = backdrop.querySelector("#staff-payment-form");
      form.elements.paymentId.value = payment.id;
      form.elements.date.value = payment.date;
      form.elements.amount.value = payment.amount;
      form.elements.method.value = payment.method || "Other";
      form.elements.note.value = payment.note ?? "";
      backdrop.querySelector("#staff-payment-form-title").textContent = "Edit payment";
      backdrop.querySelector("#staff-payment-cancel-edit").hidden = false;
      form.querySelector('[type="submit"]').textContent = "Update payment";
      form.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  });
  backdrop.querySelector("#staff-payment-cancel-edit").addEventListener("click", () =>
    renderStaffPaymentDialog(backdrop, employee),
  );
  backdrop.querySelectorAll("[data-remove-staff-payment]").forEach((button) => {
    button.addEventListener("click", async () => {
      const payment = payments.find((item) => item.id === button.dataset.removeStaffPayment);
      if (!payment || !window.confirm(`Remove the ${preciseMoney(payment.amount)} payment dated ${payment.date}? The monthly expense will be recalculated.`)) return;
      button.disabled = true;
      try {
        const next = await updateStaffMonthlyRecord(employee, (current) => ({
          ...current,
          employeeName: employee.name,
          payments: current.payments.filter((item) => item.id !== payment.id),
        }), true, month);
        if (state.staffMonth === month) state.staffPayrollRecords.set(employee.id, next);
        renderStaffRegister();
        renderStaffPaymentDialog(backdrop, employee);
        showToast("Payment removed and the monthly expense updated.");
      } catch (error) {
        showToast(`Could not remove payment: ${error.message}`, true);
        button.disabled = false;
      }
    });
  });
  backdrop.querySelector("#staff-payment-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const editingId = String(data.get("paymentId") ?? "");
    const payment = {
      id: editingId || doc(collection(db, "sheets", "salary_attendance", "months", month, "paymentIds")).id,
      date: String(data.get("date") ?? ""),
      amount: String(data.get("amount") ?? ""),
      method: String(data.get("method") ?? "Cash"),
      note: String(data.get("note") ?? ""),
    };
    const submitButton = form.querySelector('[type="submit"]');
    submitButton.disabled = true;
    submitButton.textContent = editingId ? "Updating…" : "Saving…";
    try {
      const validPayment = validateStaffPayment(payment, month);
      const next = await updateStaffMonthlyRecord(employee, (current) => {
        const nextPayments = editingId
          ? current.payments.map((item) => item.id === editingId ? validPayment : item)
          : [...current.payments, validPayment];
        return {
          ...current,
          employeeName: employee.name,
          payments: nextPayments,
        };
      }, true, month);
      if (state.staffMonth === month) state.staffPayrollRecords.set(employee.id, next);
      renderStaffRegister();
      renderStaffPaymentDialog(backdrop, employee);
      showToast(editingId ? "Payment updated; the monthly expense was updated." : "Payment saved; the monthly expense was updated.");
    } catch (error) {
      backdrop.querySelector("#staff-payment-error").textContent = error.message;
      submitButton.disabled = false;
      submitButton.textContent = editingId ? "Update payment" : "Save payment";
    }
  });
}

async function loadRegisterFreezeDates() {
  try {
    const snapshot = await getDoc(doc(db, "app_settings", "register_freezes"));
    state.registerFreezeDates = snapshot.exists() ? snapshot.data().freezeDates ?? {} : {};
  } catch (error) {
    state.registerFreezeDates = {};
  }
}

async function saveRegisterFreezeDate(sheetId, freezeDate) {
  const cutoff = normalizedIsoDate(freezeDate);
  const next = { ...state.registerFreezeDates };
  if (cutoff) next[sheetId] = cutoff;
  else delete next[sheetId];
  await setDoc(doc(db, "app_settings", "register_freezes"), { freezeDates: next, updatedAt: new Date().toISOString() }, { merge: true });
  state.registerFreezeDates = next;
  renderCurrentFreezeControl();
  showToast(cutoff ? `DML frozen through ${cutoff}.` : "Register freeze removed.");
  await openSheet(sheetId);
}

function currentFreezeDate(sheetId = state.sheetId) {
  return String(state.registerFreezeDates?.[sheetId] ?? "").trim();
}

function renderCurrentFreezeControl() {
  const cutoff = currentFreezeDate();
  const dateInput = document.querySelector("#freeze-through-date");
  const status = document.querySelector("#freeze-status");
  if (dateInput) dateInput.value = cutoff;
  if (status) status.textContent = cutoff
    ? `Frozen through ${cutoff}. Records on or before this date are locked.`
    : "No freeze date set.";
}

const REPORT_OPTIONS = {
  sales: ["Sales by date", "Sales by product", "Sales by customer", "Sales by sales person", "Top 5 sales"],
  production: ["Production by product", "Production by shift lead"],
  material_usage: ["Preform efficiency by month", "Material usage by material", "Material usage by category"],
  expenses: ["Expenses by type", "Expenses by vendor"],
  material_purchase: ["Purchases by material", "Purchases by vendor"],
  credits: [
    "Top 5 credits",
    "Credit, no sale in 10 days",
    "Credit above average sale value",
    "Red-flagged: no sale in 30 days",
  ],
};

const EXPORT_SHEET_IDS = [
  ["sales", "Sales"],
  ["material_purchase", "Purchases"],
  ["expenses", "Expenses"],
  ["production", "Production"],
  ["material_usage", "Material Usage"],
  ["transport", "Transport"],
  ["credits", "Credits"],
  ["old_credits", "Old Credits"],
  ["customer_master", "Customers"],
  ["product_master", "Products"],
  ["rawmaterial_stock", "Inventory"],
];

function exportDateInRange(recordDate, dateFrom, dateTo) {
  const date = normalizedIsoDate(recordDate);
  if (!date) return true;
  if (dateFrom && date < dateFrom) return false;
  if (dateTo && date > dateTo) return false;
  return true;
}

async function exportRegistersWorkbook(dateFrom, dateTo) {
  const { utils, writeFile } = await import("xlsx");
  const workbook = utils.book_new();
  let exportedSheetCount = 0;

  for (const [sheetId, sheetName] of EXPORT_SHEET_IDS) {
    const [headers, rows] = await Promise.all([fetchHeaders(sheetId), fetchRows(sheetId)]);
    if (!headers.length) continue;
    const filteredRows = rows.filter((row) => {
      const recordDate = registerRecordDate(headers, row.cells ?? []);
      return exportDateInRange(recordDate, dateFrom, dateTo);
    });
    const matrix = [headers, ...filteredRows.map((row) => row.cells ?? [])];
    const sheet = utils.aoa_to_sheet(matrix);
    sheet["!autofilter"] = { ref: matrix.length ? `${utils.encode_col(0)}1:${utils.encode_col(headers.length - 1)}${matrix.length}` : "" };
    utils.book_append_sheet(workbook, sheet, sheetName);
    exportedSheetCount++;
  }

  const employeesSnapshot = await getDocs(staffEmployeesCollection());
  const employeeRows = [];
  const attendanceRows = [["Month", "Employee", "Day", "Attendance"]];
  const start = dateFrom ? dateFrom.slice(0, 7) : dateFrom;
  const end = dateTo ? dateTo.slice(0, 7) : dateTo;
  const monthSet = new Set();
  if (start && end) {
    let [year, month] = start.split("-").map(Number);
    const [endYear, endMonth] = end.split("-").map(Number);
    while (year * 100 + month <= endYear * 100 + endMonth) {
      monthSet.add(`${year}-${String(month).padStart(2, "0")}`);
      month++;
      if (month > 12) { month = 1; year++; }
    }
  } else if (localBusinessDate) {
    monthSet.add(localBusinessDate().slice(0, 7));
  }
  for (const month of monthSet) {
    const snapshot = await getDocs(collection(db, "sheets", "salary_attendance", "months", month, "employees"));
    snapshot.docs.forEach((row) => {
      const employee = employeesSnapshot.docs.find((item) => item.id === row.id);
      const employeeName = employee?.data()?.name || row.data()?.employeeName || row.id;
      const record = row.data();
      const attendance = record.attendance ?? {};
      for (let day = 1; day <= daysInStaffMonth(month); day++) {
        attendanceRows.push([month, employeeName, day, attendance[day] ?? ""]);
      }
      employeeRows.push([
        month,
        employeeName,
        record.type ?? employee?.data()?.type ?? "",
        record.monthlySalary ?? employee?.data()?.monthlySalary ?? "",
        sumStaffPayments(record.payments),
      ]);
    });
  }
  if (attendanceRows.length) {
    const sheet = utils.aoa_to_sheet(attendanceRows);
    utils.book_append_sheet(workbook, sheet, "Attendance");
    exportedSheetCount++;
  }
  if (employeeRows.length) {
    const sheet = utils.aoa_to_sheet([["Month", "Employee", "Type", "Monthly salary", "Salary paid"], ...employeeRows]);
    utils.book_append_sheet(workbook, sheet, "Salary");
    exportedSheetCount++;
  }

  if (!exportedSheetCount) throw new Error("No report sheets are available.");
  writeFile(workbook, `Nakshatra_Report_${dateFrom || "from"}_${dateTo || "to"}.xlsx`);
}

async function openReportsView() {
  stopSheetListener();
  state.sheetId = "reports";
  state.sheetName = "Reports";
  setActiveNav("reports");
  document.querySelector("#crumb-current").textContent = "Reports";
  const page = document.querySelector("#page-content");
  const currentDate = localBusinessDate();
  const currentMonth = currentDate.slice(0, 7);
  const reportFrom = `${currentMonth}-01`;
  const reportTo = currentDate;
  page.innerHTML = `
    <div class="page-heading sheet-heading"><div><p class="eyebrow">CROSS-LINKED ANALYSIS</p><h1>Reports</h1><p class="muted">Build live reports across Sales, Production, Usage, Purchases, Expenses, and Credits.</p></div><div class="report-heading-actions"><button id="export-report-csv" class="button button-secondary" type="button">Export report CSV</button><button id="export-workbook" class="button button-primary" type="button">Export to workbook</button></div></div>
    <section class="panel report-panel">
      <div class="table-toolbar report-toolbar">
        <div class="report-filter-grid">
          <label>From date<input id="report-from" type="date" value="${escapeHtml(reportFrom)}"></label>
          <label>To date<input id="report-to" type="date" value="${escapeHtml(reportTo)}"></label>
          <label>Page<select id="report-page"><option value="sales">Sales</option><option value="production">Production</option><option value="material_usage">Material Usage</option><option value="expenses">Expenses</option><option value="material_purchase">Purchases</option><option value="credits">Credits</option></select></label>
          <label>Report<select id="report-type"></select></label>
          <label class="search-box"><span>⌕</span><input id="report-search" type="search" placeholder="Search report…"></label>
        </div>
      </div>
      <div class="report-sort-controls">
        <label>Sort by<select id="report-sort-column"><option value="">Report order</option></select></label>
        <label>Direction<select id="report-sort-direction"><option value="desc" selected>Descending</option><option value="asc">Ascending</option></select></label>
      </div>
      <div id="report-results" class="report-results"><div class="table-loading"><span class="spinner"></span>Preparing report…</div></div>
    </section>`;

  page.querySelector("#export-workbook").addEventListener("click", async () => {
    const button = page.querySelector("#export-workbook");
    const dateFrom = page.querySelector("#report-from").value;
    const dateTo = page.querySelector("#report-to").value;
    if (!normalizedIsoDate(dateFrom) || !normalizedIsoDate(dateTo) || dateFrom > dateTo) {
      showToast("Choose a valid From and To date.", true);
      return;
    }
    button.disabled = true;
    button.textContent = "Exporting…";
    try {
      await exportRegistersWorkbook(dateFrom, dateTo);
      showToast("Workbook exported.");
    } catch (error) {
      showToast(`Workbook export failed: ${error.message}`, true);
    } finally {
      button.disabled = false;
      button.textContent = "Export to workbook";
    }
  });
  page.querySelector("#export-report-csv").addEventListener("click", () => {
    if (!currentReportOutput) {
      showToast("Wait for the report to finish loading.", true);
      return;
    }
    const csvCell = (value) => {
      let text = String(value ?? "");
      const trimmed = text.trimStart();
      if (/^[=+@]/.test(trimmed) || (/^-/.test(trimmed) && !/^-\d+(?:\.\d+)?$/.test(trimmed))) {
        text = `'${text}`;
      }
      return `"${text.replace(/"/g, '""')}"`;
    };
    const lines = [
      currentReportOutput.headers,
      ...currentReportOutput.rows,
    ];
    const csv = "\uFEFF" + lines.map((line) => line.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    const slug = currentReportOutput.reportType
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    anchor.href = url;
    anchor.download = `${slug || "report"}_${currentReportOutput.dateFrom}_${currentReportOutput.dateTo}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  });
  const pageSelect = page.querySelector("#report-page");
  const typeSelect = page.querySelector("#report-type");
  const sortColumnSelect = page.querySelector("#report-sort-column");
  const sortDirectionSelect = page.querySelector("#report-sort-direction");
  let currentReportOutput = null;
  let currentReportData = null;
  const renderReport = () => {
    if (!currentReportData) return;
    const columnValue = sortColumnSelect.value;
    const rows = columnValue === ""
      ? currentReportData.rows
      : sortReportRows(currentReportData, Number(columnValue), sortDirectionSelect.value);
    currentReportOutput = { ...currentReportData, rows };
    const numeric = new Set(currentReportData.numericColumns);
    page.querySelector("#report-results").innerHTML = `
      <div class="report-table-wrap"><table class="report-table">
        <thead><tr>${currentReportData.headers.map((header) => `<th>${escapeHtml(header)}</th>`).join("")}</tr></thead>
        <tbody>${rows.length ? rows.map((row) => `<tr>${row.map((value, index) => `<td class="${[numeric.has(index) ? "numeric-cell" : "", value === "RED FLAG" ? "report-risk-flag" : ""].filter(Boolean).join(" ")}">${escapeHtml(numeric.has(index) && typeof value === "number" ? value.toLocaleString("en-IN", { maximumFractionDigits: 3 }) : value)}</td>`).join("")}</tr>`).join("") : `<tr><td colspan="${currentReportData.headers.length}">No report rows found.</td></tr>`}</tbody>
      </table></div>`;
  };
  const updateSortColumns = (headers) => {
    const selectedOption = sortColumnSelect.selectedOptions[0];
    const selectedHeader = sortColumnSelect.value === "" ? "" : selectedOption?.textContent ?? "";
    const selectedIndex = selectedHeader ? headers.indexOf(selectedHeader) : -1;
    sortColumnSelect.innerHTML = `<option value="">Report order</option>${headers.map((header, index) => `<option value="${index}">${escapeHtml(header)}</option>`).join("")}`;
    sortColumnSelect.value = selectedIndex >= 0 ? String(selectedIndex) : "";
  };
  const updateReportTypes = () => {
    const options = REPORT_OPTIONS[pageSelect.value] ?? [];
    typeSelect.innerHTML = options.map((option) => `<option value="${escapeHtml(option)}">${escapeHtml(option)}</option>`).join("");
    refreshReport();
  };
  const refreshReport = async () => {
    const dateFrom = page.querySelector("#report-from").value;
    const dateTo = page.querySelector("#report-to").value;
    const search = page.querySelector("#report-search").value;
    const selectedPage = pageSelect.value;
    const reportType = typeSelect.value;
    try {
      const [salesHeaders, productionHeaders, usageHeaders, purchaseHeaders, expenseHeaders] = await Promise.all([
        fetchHeaders("sales"),
        fetchHeaders("production"),
        fetchHeaders("material_usage"),
        fetchHeaders("material_purchase"),
        fetchHeaders("expenses"),
      ]);
      const [salesRows, productionRows, usageRows, purchaseRows, expenseRows] = await Promise.all([
        fetchRows("sales"),
        fetchRows("production"),
        fetchRows("material_usage"),
        fetchRows("material_purchase"),
        fetchRows("expenses"),
      ]);
      let creditHeaders = [];
      let creditRows = [];
      if (selectedPage === "credits") {
        const [customerHeaders, customerRows, oldCreditHeaders, oldCreditRows] = await Promise.all([
          fetchHeaders("customer_master"),
          fetchRows("customer_master"),
          fetchHeaders("old_credits"),
          fetchRows("old_credits"),
        ]);
        const oldCreditMigration = normalizeOldCreditsHeaders(oldCreditHeaders);
        const normalizedOldCreditRows = oldCreditRows.map((row) => ({
          ...row,
          cells: withCalculatedRemainingCredit(
            oldCreditMigration.sourceIndexes.map((index) =>
              index < 0 ? "" : row.cells?.[index] ?? "",
            ),
            { totalCredit: 1, receivedAmount: 2, remainingCredit: 3 },
          ),
        }));
        creditHeaders = ["Customer", "Old Credit", "New Credit", "Total Credit", "Credit Status"];
        creditRows = buildCreditsSummary({
          customerHeaders,
          customerRows,
          salesHeaders,
          salesRows,
          oldCreditHeaders: oldCreditMigration.headers,
          oldCreditRows: normalizedOldCreditRows,
        });
      }
      const report = buildCrossLinkedReport({
        page: selectedPage,
        reportType,
        dateFrom,
        dateTo,
        asOfDate: localBusinessDate(),
        search,
        salesHeaders,
        salesRows,
        productionHeaders,
        productionRows,
        usageHeaders,
        usageRows,
        purchaseHeaders,
        purchaseRows,
        expenseHeaders,
        expenseRows,
        creditHeaders,
        creditRows,
      });
      currentReportData = {
        ...report,
        page: selectedPage,
        reportType,
        dateFrom,
        dateTo,
      };
      updateSortColumns(report.headers);
      renderReport();
    } catch (error) {
      page.querySelector("#report-results").innerHTML = `<div class="empty-state"><h3>Report unavailable</h3><p>${escapeHtml(error.message)}</p></div>`;
    }
  };
  pageSelect.addEventListener("change", updateReportTypes);
  ["report-from", "report-to", "report-search"].forEach((id) =>
    page.querySelector(`#${id}`).addEventListener("input", refreshReport),
  );
  typeSelect.addEventListener("change", refreshReport);
  sortColumnSelect.addEventListener("change", renderReport);
  sortDirectionSelect.addEventListener("change", renderReport);
  updateReportTypes();
}

function currentOrderUserEmail() {
  return String(state.user?.email ?? "").trim().toLowerCase();
}

function orderPageHeading(id, label, description) {
  state.sheetId = id;
  state.sheetName = label;
  setActiveNav(id);
  document.querySelector("#crumb-current").textContent = label;
  document.querySelector("#add-row-button").hidden = true;
  document.querySelector("#page-content").innerHTML = `
    <div class="page-heading sheet-heading">
      <div><p class="eyebrow">CUSTOMER ORDERS</p><h1>${escapeHtml(label)}</h1><p class="muted">${escapeHtml(description)}</p></div>
    </div>`;
  return document.querySelector("#page-content");
}

function orderLineSummary(order) {
  return (Array.isArray(order.lines) ? order.lines : [])
    .map((line) => `${escapeHtml(line.product)} × ${escapeHtml(line.quantity)} @ ${numericValue(line.pricePerCase).toLocaleString("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 })}/case`)
    .join("<br>");
}

function orderTotal(order) {
  return (Array.isArray(order.lines) ? order.lines : [])
    .reduce((total, line) => total + numericValue(line.quantity) * numericValue(line.pricePerCase), 0);
}

function orderSort(left, right) {
  return String(left.deliveryDate ?? "").localeCompare(String(right.deliveryDate ?? ""))
    || String(left.orderDate ?? "").localeCompare(String(right.orderDate ?? ""))
    || left.id.localeCompare(right.id);
}

function renderOrderTable(orders, actions, emptyMessage) {
  if (!orders.length) return `<div class="order-empty-state">${escapeHtml(emptyMessage)}</div>`;
  return `<div class="order-table-wrap"><table class="order-table">
    <thead><tr><th>Order</th><th>Customer</th><th>Products · quantity · rate</th><th>Sales person</th><th>Order date</th><th>Delivery date</th><th>Order value</th><th>Status</th><th>Action</th></tr></thead>
    <tbody>${orders.map((order) => {
      const orderId = escapeHtml(order.id.slice(0, 8).toUpperCase());
      const status = String(order.status ?? "pending");
      const action = actions(order);
      return `<tr>
        <td><strong>${orderId}</strong></td>
        <td>${escapeHtml(order.customer)}</td>
        <td>${orderLineSummary(order)}</td>
        <td>${escapeHtml(order.createdByName ?? order.createdBy)}</td>
        <td>${escapeHtml(order.orderDate)}</td>
        <td>${escapeHtml(order.deliveryDate)}</td>
        <td class="order-value">${orderTotal(order).toLocaleString("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 })}</td>
        <td><span class="order-status order-status-${escapeHtml(status)}">${escapeHtml(status)}</span></td>
        <td class="order-actions">${action || "—"}</td>
      </tr>`;
    }).join("")}</tbody>
  </table></div>`;
}

function renderOrderEntryList(container, orders) {
  const canEdit = (order) => order.status === "pending"
    && order.createdBy === currentOrderUserEmail();
  container.innerHTML = renderOrderTable(
    [...orders].sort((left, right) => String(right.orderDate).localeCompare(String(left.orderDate))),
    (order) => canEdit(order)
      ? `<button class="text-button" type="button" data-edit-order="${escapeHtml(order.id)}">Edit</button><button class="text-button order-delete-action" type="button" data-delete-order="${escapeHtml(order.id)}">Delete</button>`
      : "",
    "No orders created yet.",
  );
  container.querySelectorAll("[data-edit-order]").forEach((button) => {
    button.addEventListener("click", () => {
      const order = orders.find((item) => item.id === button.dataset.editOrder);
      if (order) openOrderEditor(order);
    });
  });
  container.querySelectorAll("[data-delete-order]").forEach((button) => {
    button.addEventListener("click", () => deletePendingOrder(button.dataset.deleteOrder));
  });
}

async function openOrderEntryPage() {
  stopSheetListener();
  const canSeeAllOrders = state.isOwner || state.allowedPages.includes("view_all_orders");
  const page = orderPageHeading("order_entry", "Create Orders", "Create and track your orders. Submitted orders can be changed only until they are accepted.");
  page.querySelector(".page-heading").insertAdjacentHTML("beforeend", '<button id="create-order" class="button button-primary" type="button">＋ Create order</button>');
  page.insertAdjacentHTML("beforeend", `
    <section class="panel order-panel">
      <div class="order-section-heading"><div><p class="eyebrow">${canSeeAllOrders ? "ALL ORDERS" : "MY ORDERS"}</p><h2>${canSeeAllOrders ? "Orders visible to you" : "Orders created"}</h2></div><span class="muted">Pending orders can be edited or deleted by their creator before acceptance.</span></div>
      <div id="my-order-list" class="order-list-content"><div class="table-loading"><span class="spinner"></span>Loading orders…</div></div>
    </section>`);
  page.querySelector("#create-order").addEventListener("click", () => openOrderEditor());

  const orderQuery = canSeeAllOrders
    ? collection(db, "orders")
    : query(collection(db, "orders"), where("createdBy", "==", currentOrderUserEmail()));
  state.unsubscribe = onSnapshot(orderQuery, (snapshot) => {
    if (state.sheetId !== "order_entry") return;
    const orders = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
    renderOrderEntryList(page.querySelector("#my-order-list"), orders);
  }, (error) => {
    const container = page.querySelector("#my-order-list");
    if (container) container.innerHTML = `<div class="order-error">Orders could not be loaded: ${escapeHtml(error.message)}</div>`;
  });
}

function renderOrderManagement(page, orders) {
  const dateField = page.querySelector("#order-date-field").value;
  const dateFrom = page.querySelector("#order-date-from").value;
  const dateTo = page.querySelector("#order-date-to").value;
  let filteredOrders;
  try {
    filteredOrders = filterOrdersByDate(orders, dateField, dateFrom, dateTo);
  } catch (error) {
    page.querySelector("#order-management-content").innerHTML =
      `<div class="order-error">${escapeHtml(error.message)}</div>`;
    return;
  }
  const today = localBusinessDate();
  const dueToday = orders.filter((order) =>
    ["pending", "accepted"].includes(order.status) && order.deliveryDate === today,
  ).sort(orderSort);
  const dueTodayIds = new Set(dueToday.map((order) => order.id));
  const pending = filteredOrders.filter((order) =>
    order.status === "pending" && !dueTodayIds.has(order.id),
  ).sort(orderSort);
  const scheduled = filteredOrders.filter((order) =>
    order.status === "accepted" && !dueTodayIds.has(order.id),
  ).sort(orderSort);
  const history = filteredOrders.filter((order) => ["cancelled", "dispatched"].includes(order.status))
    .sort((left, right) => String(right.updatedAt ?? "").localeCompare(String(left.updatedAt ?? "")));
  page.querySelector("#order-management-content").innerHTML = `
    <section class="panel order-panel">
      <div class="order-section-heading"><div><p class="eyebrow">TODAY</p><h2>Orders due today</h2></div><span class="muted">${dueToday.length} due today</span></div>
      ${renderOrderTable(dueToday, (order) => order.status === "pending"
        ? `<button class="button button-secondary order-action-button" type="button" data-accept-order="${escapeHtml(order.id)}">Accept</button><button class="text-button order-delete-action" type="button" data-cancel-order="${escapeHtml(order.id)}">Cancel</button>`
        : `<span class="order-due-label">Due today</span><button class="button button-primary order-action-button" type="button" data-dispatch-order="${escapeHtml(order.id)}">Dispatch</button><button class="text-button order-delete-action" type="button" data-cancel-order="${escapeHtml(order.id)}">Cancel</button>`,
      "No orders are due today.")}
    </section>
    <section class="panel order-panel">
      <div class="order-section-heading"><div><p class="eyebrow">REVIEW</p><h2>Awaiting acceptance</h2></div><span class="muted">${pending.length} pending</span></div>
      ${renderOrderTable(pending, (order) =>
        `<button class="button button-secondary order-action-button" type="button" data-accept-order="${escapeHtml(order.id)}">Accept</button><button class="text-button order-delete-action" type="button" data-cancel-order="${escapeHtml(order.id)}">Cancel</button>`,
      "No orders are waiting for acceptance.")}
    </section>
    <section class="panel order-panel">
      <div class="order-section-heading"><div><p class="eyebrow">DELIVERY SCHEDULE</p><h2>Accepted orders</h2></div><span class="muted">Due dates are highlighted; overdue orders remain dispatchable.</span></div>
      ${renderOrderTable(scheduled, (order) => {
        const due = String(order.deliveryDate ?? "") <= today;
        const deliveryStatus = String(order.deliveryDate ?? "") < today ? "Overdue" : "Due today";
        return `${due ? `<span class="order-due-label">${deliveryStatus}</span><button class="button button-primary order-action-button" type="button" data-dispatch-order="${escapeHtml(order.id)}">Dispatch</button>` : '<span class="order-upcoming-label">Scheduled</span>'}<button class="text-button order-delete-action" type="button" data-cancel-order="${escapeHtml(order.id)}">Cancel</button>`;
      }, "No accepted orders are scheduled.")}
    </section>
    <section class="panel order-panel">
      <div class="order-section-heading"><div><p class="eyebrow">HISTORY</p><h2>Dispatched and cancelled</h2></div></div>
      ${renderOrderTable(history, () => "", "No completed or cancelled orders yet.")}
    </section>`;
  page.querySelectorAll("[data-accept-order]").forEach((button) => {
    button.addEventListener("click", () => updateOrderStatus(button.dataset.acceptOrder, "accepted"));
  });
  page.querySelectorAll("[data-cancel-order]").forEach((button) => {
    button.addEventListener("click", () => cancelOrder(button.dataset.cancelOrder));
  });
  page.querySelectorAll("[data-dispatch-order]").forEach((button) => {
    button.addEventListener("click", () => {
      const order = orders.find((item) => item.id === button.dataset.dispatchOrder);
      if (order) openOrderDispatchForm(order);
    });
  });
}

async function openOrderManagementPage() {
  stopSheetListener();
  const page = orderPageHeading("order_management", "Order Management", "Accept orders, cancel when necessary, and dispatch accepted orders on their delivery date.");
  page.insertAdjacentHTML("beforeend", `
    <section class="panel order-filter-panel" aria-label="Order date filters">
      <label>Date field<select id="order-date-field"><option value="deliveryDate">Delivery date</option><option value="orderDate">Order date</option></select></label>
      <label>From date<input id="order-date-from" type="date"></label>
      <label>To date<input id="order-date-to" type="date"></label>
      <button id="clear-order-dates" class="button button-secondary" type="button">Clear dates</button>
      <span class="muted">The due-today block always shows today’s active deliveries.</span>
    </section>
    <div id="order-management-content" class="order-management-content"><div class="table-loading"><span class="spinner"></span>Loading orders…</div></div>`);
  const ordersQuery = state.isOwner || state.allowedPages.includes("view_all_orders")
    ? collection(db, "orders")
    : query(collection(db, "orders"), where("createdBy", "==", currentOrderUserEmail()));
  let currentOrders = [];
  const refreshOrders = () => renderOrderManagement(page, currentOrders);
  page.querySelector("#order-date-field").addEventListener("change", refreshOrders);
  ["order-date-from", "order-date-to"].forEach((id) =>
    page.querySelector(`#${id}`).addEventListener("input", refreshOrders),
  );
  page.querySelector("#clear-order-dates").addEventListener("click", () => {
    page.querySelector("#order-date-field").value = "deliveryDate";
    page.querySelector("#order-date-from").value = "";
    page.querySelector("#order-date-to").value = "";
    refreshOrders();
  });
  state.unsubscribe = onSnapshot(ordersQuery, (snapshot) => {
    if (state.sheetId !== "order_management") return;
    currentOrders = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
    refreshOrders();
  }, (error) => {
    const container = page.querySelector("#order-management-content");
    if (container) container.innerHTML = `<div class="order-error">Orders could not be loaded: ${escapeHtml(error.message)}</div>`;
  });
}

async function fetchOrderFormData() {
  const [customerHeaders, customerRows, productHeaders, productRows, productMetadata] = await Promise.all([
    fetchHeaders("customer_master"),
    fetchRows("customer_master"),
    fetchHeaders("product_master"),
    fetchRows("product_master"),
    getDoc(doc(db, "sheets", "product_master")),
  ]);
  const customerNameIndex = findColumn(customerHeaders, ["name", "customer"]);
  const productNameIndex = findColumn(productHeaders, ["name", "product"]);
  if (customerNameIndex < 0) throw new Error("Customer Master is missing its customer name column.");
  if (productNameIndex < 0) throw new Error("Product Master is missing its product name column.");
  const summaryRowId = productMetadata.exists() ? productMetadata.data().pinnedRowId : "";
  const validProducts = productRows.filter((row) =>
    row.id !== summaryRowId && productKey(row.cells?.[productNameIndex]) !== "total finished goods",
  );
  const products = uniqueMasterValues(validProducts, productNameIndex).map((name) => ({ name }));
  if (!products.length) throw new Error("Product Master has no available products.");
  return {
    customerHeaders,
    customerRows,
    customerNameIndex,
    customers: uniqueMasterValues(customerRows, customerNameIndex),
    products,
  };
}

function renderOrderLines(lines) {
  return lines.map((line, index) => `
    <div class="order-line" data-order-line="${index}">
      <label class="order-product-field">Product
        <input type="search" list="order-product-options" data-order-product="${index}" value="${escapeHtml(line.product ?? "")}" required autocomplete="off" placeholder="Search products">
      </label>
      <label>Quantity (cases)
        <input type="number" min="0.01" step="any" data-order-quantity="${index}" value="${escapeHtml(line.quantity ?? "")}" required>
      </label>
      <label>Price per case
        <input type="number" min="0" step="any" data-order-price="${index}" value="${escapeHtml(line.pricePerCase ?? "")}" required>
      </label>
      <button class="icon-button order-remove-line" type="button" data-remove-order-line="${index}" aria-label="Remove product line" ${lines.length <= 1 ? "disabled" : ""}>×</button>
    </div>`).join("");
}

async function openOrderEditor(existingOrder = null) {
  let catalog;
  try {
    catalog = await fetchOrderFormData();
  } catch (error) {
    showToast(`Could not load order choices: ${error.message}`, true);
    return;
  }
  if (state.sheetId !== "order_entry") return;
  const today = localBusinessDate();
  const lines = existingOrder?.lines?.length
    ? existingOrder.lines.map((line) => ({ ...line }))
    : [{ product: "", quantity: "", pricePerCase: "" }];
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop order-modal-backdrop";
  backdrop.innerHTML = `
    <section class="modal-card order-editor-modal" role="dialog" aria-modal="true" aria-labelledby="order-editor-title">
      <div class="modal-heading"><div><p class="eyebrow">ORDER ENTRY</p><h2 id="order-editor-title">${existingOrder ? "Edit pending order" : "Create customer order"}</h2><p class="muted">Each product line has its own quantity and price per case.</p></div><button type="button" class="icon-button" data-close-order aria-label="Close">×</button></div>
      <form id="order-editor-form">
        <div class="order-editor-topline">
          <label>Order date<input type="date" value="${escapeHtml(existingOrder?.orderDate ?? today)}" readonly></label>
          <label>Delivery date<input name="deliveryDate" type="date" min="${escapeHtml(existingOrder?.orderDate ?? today)}" value="${escapeHtml(existingOrder?.deliveryDate ?? "")}" required></label>
          <label class="order-customer-field">Customer<input name="customer" type="search" list="order-customer-options" value="${escapeHtml(existingOrder?.customer ?? "")}" required autocomplete="off" placeholder="Search customers"><datalist id="order-customer-options">${catalog.customers.map((name) => `<option value="${escapeHtml(name)}"></option>`).join("")}</datalist></label>
          <button id="order-add-customer" class="button button-secondary" type="button">＋ Add customer</button>
        </div>
        <datalist id="order-product-options">${catalog.products.map(({ name }) => `<option value="${escapeHtml(name)}"></option>`).join("")}</datalist>
        <div class="order-lines-heading"><h3>Products</h3><button id="add-order-line" class="button button-secondary" type="button">＋ Add product</button></div>
        <div class="order-line-headers" aria-hidden="true"><span>Product</span><span>Quantity (cases)</span><span>Price per case (₹)</span><span></span></div>
        <div id="order-lines">${renderOrderLines(lines)}</div>
        <p id="order-form-error" class="error-message" role="alert"></p>
        <div class="modal-actions"><button type="button" class="button button-secondary" data-close-order>Cancel</button><button type="submit" class="button button-primary">${existingOrder ? "Save changes" : "Submit order"}</button></div>
      </form>
    </section>`;
  document.body.appendChild(backdrop);
  const form = backdrop.querySelector("#order-editor-form");
  const productOptions = catalog.products;
  const lineValues = () => [...backdrop.querySelectorAll("[data-order-line]")].map((line) => ({
    product: line.querySelector("[data-order-product]").value,
    quantity: line.querySelector("[data-order-quantity]").value,
    pricePerCase: line.querySelector("[data-order-price]").value,
  }));
  const renderLines = (values) => {
    backdrop.querySelector("#order-lines").innerHTML = renderOrderLines(values);
    backdrop.querySelectorAll("[data-remove-order-line]").forEach((button) => {
      button.addEventListener("click", () => {
        const current = lineValues();
        current.splice(Number(button.dataset.removeOrderLine), 1);
        renderLines(current);
      });
    });
  };
  renderLines(lines);
  backdrop.querySelectorAll("[data-close-order]").forEach((button) => button.addEventListener("click", () => backdrop.remove()));
  backdrop.addEventListener("click", (event) => { if (event.target === backdrop) backdrop.remove(); });
  backdrop.querySelector("#add-order-line").addEventListener("click", () => {
    renderLines([...lineValues(), { product: "", quantity: "", pricePerCase: "" }]);
  });
  backdrop.querySelector("#order-add-customer").addEventListener("click", () =>
    openCustomerFromOrder(catalog, backdrop.querySelector('[name="customer"]')),
  );
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = form.querySelector('[type="submit"]');
    const error = backdrop.querySelector("#order-form-error");
    error.textContent = "";
    submit.disabled = true;
    submit.textContent = existingOrder ? "Saving…" : "Submitting…";
    try {
      const customer = form.querySelector('[name="customer"]').value.trim();
      const selectedCustomer = catalog.customers.find((name) => productKey(name) === productKey(customer));
      if (!selectedCustomer) throw new Error("Select an existing customer or add them from the customer popup.");
      const normalizedLines = validateOrderLines(lineValues()).map((line) => {
        const product = productOptions.find((option) => productKey(option.name) === productKey(line.product));
        if (!product) throw new Error(`Select a Product Master item for "${line.product}".`);
        return { ...line, product: product.name };
      });
      const orderDate = existingOrder?.orderDate ?? today;
      const deliveryDate = saleDateInputValue(form.querySelector('[name="deliveryDate"]').value);
      if (!deliveryDate || deliveryDate < orderDate) {
        throw new Error("Delivery date must be on or after the order date.");
      }
      const update = {
        customer: selectedCustomer,
        lines: normalizedLines,
        deliveryDate,
        updatedAt: serverTimestamp(),
      };
      if (existingOrder) {
        await updateDoc(doc(db, "orders", existingOrder.id), update);
        showToast("Pending order updated.");
      } else {
        await addDoc(collection(db, "orders"), {
          ...update,
          orderDate,
          status: "pending",
          createdBy: currentOrderUserEmail(),
          createdByName: String(state.user?.displayName ?? "").trim() || currentOrderUserEmail(),
          createdAt: serverTimestamp(),
        });
        showToast("Order submitted for acceptance.");
      }
      backdrop.remove();
    } catch (reason) {
      error.textContent = reason.message;
      submit.disabled = false;
      submit.textContent = existingOrder ? "Save changes" : "Submit order";
    }
  });
}

async function openCustomerFromOrder(catalog, customerInput) {
  const { customerHeaders, customerRows, customerNameIndex } = catalog;
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop order-customer-backdrop";
  backdrop.innerHTML = `
    <section class="modal-card order-customer-modal" role="dialog" aria-modal="true" aria-labelledby="order-customer-title">
      <div class="modal-heading"><div><p class="eyebrow">CUSTOMER MASTER</p><h2 id="order-customer-title">Add customer</h2><p class="muted">This creates a Customer Master entry only; it does not grant access to the Customers page.</p></div><button type="button" class="icon-button" data-close-customer aria-label="Close">×</button></div>
      <form id="order-customer-form"><div class="order-customer-fields">
        ${customerHeaders.map((header, index) => {
          const label = String(header || `Column ${index + 1}`);
          const normalized = normalizedHeader(label);
          const type = normalized.includes("date") ? "date" : normalized.includes("email") ? "email" : normalized.includes("phone") || normalized.includes("mobile") ? "tel" : "text";
          const required = index === customerNameIndex || label.includes("*");
          return `<label>${escapeHtml(label)}<input type="${type}" data-customer-field="${index}" ${required ? "required" : ""}></label>`;
        }).join("")}
      </div><p id="order-customer-error" class="error-message" role="alert"></p>
      <div class="modal-actions"><button type="button" class="button button-secondary" data-close-customer>Cancel</button><button type="submit" class="button button-primary">Create customer</button></div></form>
    </section>`;
  document.body.appendChild(backdrop);
  backdrop.querySelectorAll("[data-close-customer]").forEach((button) => button.addEventListener("click", () => backdrop.remove()));
  backdrop.addEventListener("click", (event) => { if (event.target === backdrop) backdrop.remove(); });
  backdrop.querySelector("#order-customer-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('[type="submit"]');
    const error = backdrop.querySelector("#order-customer-error");
    const cells = customerHeaders.map((_, index) =>
      form.querySelector(`[data-customer-field="${index}"]`).value.trim(),
    );
    const name = cells[customerNameIndex];
    if (!name) {
      error.textContent = "Customer name is required.";
      return;
    }
    submit.disabled = true;
    error.textContent = "";
    try {
      const duplicate = customerRows.some((row) =>
        productKey(row.cells?.[customerNameIndex]) === productKey(name),
      );
      if (duplicate) throw new Error("That customer already exists in Customer Master. Select them from the order form.");
      const order = nextOrderForRows(customerRows);
      const created = await addDoc(collection(db, "sheets", "customer_master", "rows"), {
        cells,
        order,
        recordDate: "",
        updatedAt: new Date().toISOString(),
        orderEntryCreatedBy: currentOrderUserEmail(),
      });
      catalog.customers.push(name);
      catalog.customerRows.push({ id: created.id, cells, order });
      customerInput.nextElementSibling.innerHTML = catalog.customers
        .map((customer) => `<option value="${escapeHtml(customer)}"></option>`)
        .join("");
      customerInput.value = name;
      showToast("Customer added to Customer Master.");
      backdrop.remove();
    } catch (reason) {
      error.textContent = reason.message;
      submit.disabled = false;
    }
  });
}

async function deletePendingOrder(orderId) {
  if (!window.confirm("Delete this pending order? This cannot be undone.")) return;
  try {
    await deleteDoc(doc(db, "orders", orderId));
    showToast("Pending order deleted.");
  } catch (error) {
    showToast(`Could not delete the pending order: ${error.message}`, true);
  }
}

async function updateOrderStatus(orderId, status) {
  try {
    if (status !== "accepted") throw new Error("Unsupported order status transition.");
    await updateDoc(doc(db, "orders", orderId), {
      status,
      acceptedBy: currentOrderUserEmail(),
      acceptedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    showToast("Order accepted.");
  } catch (error) {
    showToast(`Could not accept the order: ${error.message}`, true);
  }
}

async function cancelOrder(orderId) {
  if (!window.confirm("Cancel this order? The order record will remain in history.")) return;
  try {
    await updateDoc(doc(db, "orders", orderId), {
      status: "cancelled",
      cancelledBy: currentOrderUserEmail(),
      cancelledAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    showToast("Order cancelled.");
  } catch (error) {
    showToast(`Could not cancel the order: ${error.message}`, true);
  }
}

function dispatchExtraSalesFields(headers, indexes) {
  const known = new Set([
    ...Object.values(indexes),
    findColumn(headers, ["product"]),
    findColumn(headers, ["sales person"]),
  ].filter((index) => index >= 0));
  return headers.flatMap((header, index) =>
    String(header).includes("*") && !known.has(index)
      ? [{ header: String(header), index }]
      : [],
  );
}

async function openOrderDispatchForm(order) {
  let salesHeaders;
  try {
    salesHeaders = await fetchHeaders("sales");
    if (!salesHeaders.length) throw new Error("Sales is not initialized. Ask the owner to open Sales before dispatching orders.");
  } catch (error) {
    showToast(`Could not prepare Sales fields: ${error.message}`, true);
    return;
  }
  if (state.sheetId !== "order_management") return;
  const indexes = salesColumnIndices(salesHeaders);
  const productIndex = findColumn(salesHeaders, ["product"]);
  const salespersonIndex = findColumn(salesHeaders, ["sales person"]);
  const requiredIndexes = [
    indexes.saleDate, indexes.saleId, indexes.customer, productIndex, indexes.quantity,
    indexes.pricePerCase, indexes.total, indexes.cash, indexes.online, indexes.paidAmount,
    indexes.remainingAmount, indexes.status, indexes.transport,
  ];
  if (requiredIndexes.some((index) => index < 0) || indexes.saleId !== 1) {
    showToast("Sales is missing required columns or its generated Sale ID is not in column two. Ask the owner to open Sales and verify its schema.", true);
    return;
  }
  const extras = dispatchExtraSalesFields(salesHeaders, indexes);
  const dispatchDate = localBusinessDate();
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop order-modal-backdrop";
  backdrop.innerHTML = `
    <section class="modal-card order-dispatch-modal" role="dialog" aria-modal="true" aria-labelledby="order-dispatch-title">
      <div class="modal-heading"><div><p class="eyebrow">DISPATCH ORDER</p><h2 id="order-dispatch-title">Create Sales records</h2><p class="muted">This will create one Sales row for each product line.</p></div><button type="button" class="icon-button" data-close-dispatch aria-label="Close">×</button></div>
      <div class="order-dispatch-summary"><strong>${escapeHtml(order.customer)}</strong><span>Delivery date: ${escapeHtml(order.deliveryDate)}</span><span>Sale Date: ${escapeHtml(dispatchDate)}</span></div>
      <form id="order-dispatch-form">
        <div class="order-dispatch-payment-fields">
          <label>Cash received for order<input name="cash" type="number" min="0" step="0.01" value="0" required></label>
          <label>Online received for order<input name="online" type="number" min="0" step="0.01" value="0" required></label>
          <label>Transport<select name="transport"><option value="No" selected>No</option><option value="Yes">Yes</option></select></label>
        </div>
        ${extras.length ? `<div class="order-customer-fields">${extras.map(({ header, index }) => {
          const normalized = normalizedHeader(header);
          const type = normalized.includes("date") ? "date" : normalized.includes("amount") || normalized.includes("quantity") ? "number" : "text";
          return `<label>${escapeHtml(header)}<input data-dispatch-extra="${index}" type="${type}" ${type === "number" ? 'min="0" step="any"' : ""} required></label>`;
        }).join("")}</div>` : ""}
        <p class="order-dispatch-note">Cash and Online totals are allocated proportionally across product lines. Sales Person is copied from the order creator; totals, balance, and payment status are calculated.</p>
        <p id="order-dispatch-error" class="error-message" role="alert"></p>
        <div class="modal-actions"><button type="button" class="button button-secondary" data-close-dispatch>Cancel</button><button type="submit" class="button button-primary">Dispatch and create Sales</button></div>
      </form>
    </section>`;
  document.body.appendChild(backdrop);
  backdrop.querySelectorAll("[data-close-dispatch]").forEach((button) => button.addEventListener("click", () => backdrop.remove()));
  backdrop.addEventListener("click", (event) => { if (event.target === backdrop) backdrop.remove(); });
  backdrop.querySelector("#order-dispatch-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('[type="submit"]');
    const error = backdrop.querySelector("#order-dispatch-error");
    submit.disabled = true;
    submit.textContent = "Checking records…";
    error.textContent = "";
    try {
      await dispatchAcceptedOrder({
        order,
        dispatchDate,
        salesHeaders,
        indexes,
        productIndex,
        salespersonIndex,
        extras,
        cash: form.querySelector('[name="cash"]').value,
        online: form.querySelector('[name="online"]').value,
        transport: form.querySelector('[name="transport"]').value,
        extraValues: extras.map(({ index }) => form.querySelector(`[data-dispatch-extra="${index}"]`).value),
      });
      backdrop.remove();
      showToast("Order dispatched and Sales records created.");
    } catch (reason) {
      error.textContent = reason.message;
      submit.disabled = false;
      submit.textContent = "Dispatch and create Sales";
    }
  });
}

async function dispatchAcceptedOrder({
  order,
  dispatchDate,
  salesHeaders,
  indexes,
  productIndex,
  salespersonIndex,
  extras,
  cash,
  online,
  transport,
  extraValues,
}) {
  const lines = validateOrderLines(order.lines);
  const payments = allocateOrderPayments(lines, cash, online);
  const prerequisite = await loadSalesPrerequisites(dispatchDate);
  if (prerequisite.missing.production || prerequisite.missing.materialUsage) {
    const missing = [
      prerequisite.missing.production ? "Production" : "",
      prerequisite.missing.materialUsage ? "Material Usage" : "",
    ].filter(Boolean).join(" and ");
    if (!window.confirm(`Yesterday's ${missing} record is missing. Create the required zero-quantity placeholder${missing.includes(" and ") ? "s" : ""} before dispatching?`)) {
      throw new Error("Dispatch cancelled because the previous-day Sales prerequisites are missing.");
    }
    await createMissingSalesPrerequisites(dispatchDate);
  }

  const saleId = generateSaleId(dispatchDate, order.customer);
  if (!saleId) throw new Error("A valid dispatch date and customer are required to create the Sale ID.");
  const lockRef = doc(db, "invoice_locks", saleId);
  const salesRowRefs = lines.map(() => doc(collection(db, "sheets", "sales", "rows")));
  const transportValue = saleTransportValue(transport);
  let transportHeaders = [];
  let transportIndexes = null;
  if (transportValue === "Yes") {
    transportHeaders = await fetchHeaders("transport");
    transportIndexes = transportColumnIndices(transportHeaders);
    if (!transportHeaders.length || [transportIndexes.date, transportIndexes.saleId, transportIndexes.party].some((index) => index < 0)) {
      throw new Error("Transport is not initialized with Sale Date, Sale ID, and Party Name columns.");
    }
  }
  const transportRowRef = transportValue === "Yes"
    ? doc(collection(db, "sheets", "transport", "rows"))
    : null;
  const saleCells = payments.map((line, lineIndex) => {
    const cells = salesHeaders.map(() => "");
    cells[indexes.saleDate] = dispatchDate;
    cells[indexes.saleId] = saleId;
    cells[indexes.customer] = order.customer;
    cells[productIndex] = line.product;
    cells[indexes.quantity] = line.quantity;
    cells[indexes.pricePerCase] = line.pricePerCase;
    cells[indexes.cash] = line.cash;
    cells[indexes.online] = line.online;
    cells[indexes.transport] = transportValue;
    if (salespersonIndex >= 0) cells[salespersonIndex] = order.createdByName ?? order.createdBy ?? "";
    extras.forEach(({ index }, extraIndex) => { cells[index] = extraValues[extraIndex]; });
    return withCalculatedSaleAmounts(cells, indexes);
  });
  const recordDate = dispatchDate;
  const updatedAt = new Date().toISOString();
  const rowOrderStart = Date.now() * 100;
  const saleRows = saleCells.map((cells, index) => ({
    ref: salesRowRefs[index],
    row: {
      cells,
      order: rowOrderStart + index,
      recordDate,
      updatedAt,
      saleId,
      invoiceLocked: false,
      orderId: order.id,
    },
  }));

  await runTransaction(db, async (transaction) => {
    const orderRef = doc(db, "orders", order.id);
    const orderSnapshot = await transaction.get(orderRef);
    const lockSnapshot = await transaction.get(lockRef);
    if (!orderSnapshot.exists() || orderSnapshot.data().status !== "accepted") {
      throw new Error("This order is no longer accepted for dispatch.");
    }
    if (lockSnapshot.exists()) throw new Error("The generated Sale ID is already invoice-locked and cannot receive new rows.");

    let transportRowId = "";
    let shouldCreateTransport = Boolean(transportRowRef);
    let transportQuerySnapshot = null;
    if (transportRowRef) {
      transportQuerySnapshot = await transaction.get(collection(db, "sheets", "transport", "rows"));
      const relatedTransport = transportQuerySnapshot.docs.find((item) =>
        transportIsLinkedToSale(
          item.data().sourceSaleId,
          item.data().cells?.[transportIndexes.saleId],
          saleId,
        ),
      );
      if (relatedTransport) {
        transportRowId = relatedTransport.id;
        shouldCreateTransport = false;
      } else {
        transportRowId = transportRowRef.id;
      }
    }
    const currentOrder = orderSnapshot.data();
    transaction.update(orderRef, {
      status: "dispatched",
      dispatchedBy: currentOrderUserEmail(),
      dispatchedAt: serverTimestamp(),
      saleId,
      salesRowIds: salesRowRefs.map((ref) => ref.id),
      transportRowId,
      updatedAt: serverTimestamp(),
    });
    saleRows.forEach(({ ref, row }) => transaction.set(ref, row));
    if (shouldCreateTransport && transportRowRef && transportIndexes) {
      const cells = transportHeaders.map(() => "");
      cells[transportIndexes.date] = dispatchDate;
      cells[transportIndexes.saleId] = saleId;
      cells[transportIndexes.party] = currentOrder.customer;
      if (transportIndexes.serial >= 0) {
        cells[transportIndexes.serial] = Math.max(0, ...transportQuerySnapshot.docs.map((row) =>
          numericValue(row.data().cells?.[transportIndexes.serial]),
        )) + 1;
      }
      const nextTransportOrder = Math.max(-1, ...transportQuerySnapshot.docs.map((row) => numericValue(row.data().order))) + 1;
      transaction.set(transportRowRef, {
        cells: withCalculatedTransportStatus(cells, transportIndexes),
        order: nextTransportOrder,
        recordDate: dispatchDate,
        updatedAt,
        sourceSaleId: saleId,
        orderId: currentOrder.id,
      });
    }
  });
}

async function openSheet(sheetId) {
  stopSheetListener();
  state.sheetId = sheetId;
  state.sheetName = sheetNameFor(sheetId);
  await loadRegisterFreezeDates();
  if (sheetId === "reports") {
    await openReportsView();
    return;
  }
  state.search = "";
  state.page = 0;
  const dateRange = DATE_FILTER_SHEET_IDS.has(sheetId)
    ? defaultRegisterDateRange()
    : { from: "", to: "" };
  state.dateFrom = dateRange.from;
  state.dateTo = dateRange.to;
  state.rows = [];
  if (sheetId === "credits") {
    state.showActiveCreditsOnly = true;
    state.creditSortOrder = "desc";
  }
  setActiveNav(sheetId);
  document.querySelector("#crumb-current").textContent = state.sheetName;
    const isStaffPage = ["salary_attendance", "attendance", "salary"].includes(sheetId);
  document.querySelector("#add-row-button").hidden = isStaffPage || sheetId === "credits" || sheetId === "Satistics" || sheetId === "Day_status";
  document.querySelector("#page-content").innerHTML = isStaffPage
    ? '<div class="staff-page-loading"><span class="spinner"></span>Opening Staff &amp; Attendance…</div>'
    : `
    <div class="page-heading sheet-heading"><div><p class="eyebrow">OPERATIONS REGISTER</p><h1>${escapeHtml(state.sheetName)}</h1><p class="muted">Review, edit and manage entries in this register.</p></div>
      ${state.isOwner ? `
        <div class="freeze-control" aria-label="Register freeze control">
          <label>Freeze through <input id="freeze-through-date" type="date" value="${escapeHtml(currentFreezeDate(sheetId))}"></label>
          <button id="freeze-register" class="button button-secondary" type="button">Freeze</button>
          <button id="unfreeze-register" class="button button-secondary" type="button">Unfreeze</button>
          <small id="freeze-status"></small>
        </div>` : currentFreezeDate(sheetId) ? `
        <div class="freeze-control freeze-control-readonly"><strong>Frozen through ${escapeHtml(currentFreezeDate(sheetId))}</strong><span>Older records cannot be added, edited, or deleted.</span></div>` : ""}
    </div>
    <section class="panel table-panel">
      ${sheetId === "credits" ? '<div class="credit-summary-grid" id="credit-summary" aria-label="Credit totals" aria-live="polite"></div>' : ""}
      <div class="table-toolbar"><div class="table-meta"><strong>${escapeHtml(state.sheetName)} register</strong><span id="row-count">Connecting…</span></div>
        <div class="table-toolbar-actions">
          ${DATE_FILTER_SHEET_IDS.has(sheetId) ? `<div class="date-range-filter" role="group" aria-label="Filter by date">
            <label>From<input id="date-from" type="date" value="${escapeHtml(state.dateFrom)}" aria-label="From date"></label>
            <label>To<input id="date-to" type="date" value="${escapeHtml(state.dateTo)}" aria-label="To date"></label>
          </div>` : ""}
          ${sheetId === "credits" ? '<label class="active-credit-filter"><input id="active-credit-filter" type="checkbox" checked><span>Active credits only</span></label>' : ""}
          ${sheetId === "credits" ? '<label class="credit-sort-filter">Sort by credit<select id="credit-sort-order" aria-label="Sort credits by amount"><option value="desc" selected>Highest first</option><option value="asc">Lowest first</option></select></label>' : ""}
          <label class="search-box"><span>⌕</span><input id="table-search" type="search" placeholder="Search this register…" autocomplete="off"></label>
          ${sheetId === "sales" ? '<button id="generate-sales-invoice" class="button button-secondary" type="button">Generate invoice</button>' : ""}
          ${CSV_EXPORT_SHEET_IDS.has(sheetId) ? '<button id="export-csv" class="button button-secondary" type="button">↓ Export CSV</button>' : ""}
        </div>
      </div>
      ${SUMMARY_REGISTER_IDS.has(sheetId) ? '<div class="register-summary-grid" id="register-summary" aria-label="Register totals" aria-live="polite"></div>' : ""}
      <div class="table-wrap" id="table-wrap"><div class="table-loading"><span class="spinner"></span>Loading your records…</div></div>
      <div id="table-footer" class="table-footer"></div>
    </section>`;
  if (!isStaffPage) {
    renderCurrentFreezeControl();
    document.querySelector("#freeze-register")?.addEventListener("click", () => {
      const freezeDate = document.querySelector("#freeze-through-date")?.value;
      if (!normalizedIsoDate(freezeDate)) {
        showToast("Choose a valid freeze date.", true);
        return;
      }
      saveRegisterFreezeDate(sheetId, freezeDate).catch((error) =>
        showToast(`Could not freeze register: ${error.message}`, true),
      );
    });
    document.querySelector("#unfreeze-register")?.addEventListener("click", () => {
      saveRegisterFreezeDate(sheetId, "").catch((error) =>
        showToast(`Could not remove freeze: ${error.message}`, true),
      );
    });
    document.querySelector("#table-search").addEventListener("input", (event) => {
      state.search = event.target.value.toLowerCase();
      state.page = 0;
      renderTable();
    });
    document.querySelector("#date-from")?.addEventListener("input", (event) => {
      state.dateFrom = event.target.value;
      state.page = 0;
      renderTable();
    });
    document.querySelector("#date-to")?.addEventListener("input", (event) => {
      state.dateTo = event.target.value;
      state.page = 0;
      renderTable();
    });
    document.querySelector("#active-credit-filter")?.addEventListener("change", (event) => {
      state.showActiveCreditsOnly = event.target.checked;
      state.page = 0;
      renderTable();
    });
    document.querySelector("#credit-sort-order")?.addEventListener("change", (event) => {
      state.creditSortOrder = event.target.value;
      state.page = 0;
      renderTable();
    });
    document.querySelector("#generate-sales-invoice")?.addEventListener("click", openSalesInvoicePicker);
  }
  try {
    if (["salary_attendance", "attendance", "salary"].includes(sheetId)) {
      await openStaffRegisterView(sheetId === "salary" ? "salary" : "attendance");
      return;
    }
    if (sheetId === "credits") {
      await openCreditsView();
      return;
    }
    if (sheetId === "Satistics") {
      await openStatisticsView();
      return;
    }
    if (sheetId === "Day_status") {
      await openDailyStatusView();
      return;
    }
    const meta = await getDoc(doc(db, "sheets", sheetId));
    const metadata = meta.exists() ? meta.data() : {};
    state.headers = metadata.headers ?? [];
    if (!meta.exists()) await setDoc(doc(db, "sheets", sheetId), { name: state.sheetName, headers: [] });
    if (sheetId === "sales") state.headers = await ensureSalesRegisterSchema(state.headers);
    if (sheetId === "production") state.headers = await ensureProductionRegisterSchema(state.headers);
    if (sheetId === "transport") state.headers = await ensureTransportRegisterSchema(state.headers);
    if (sheetId === "expenses") state.headers = await ensureExpenseRegisterSchema(state.headers);
    if (sheetId === "material_purchase") state.headers = await ensurePurchaseRegisterSchema(state.headers);
    if (sheetId === "material_usage") state.headers = await ensureMaterialUsageSchema(state.headers);
    if (sheetId === "rawmaterial_stock") {
      state.headers = await ensureRawMaterialStockSchema(state.headers);
      await reconcileRawMaterialStock();
    }
    if (sheetId === "product_master") {
      state.headers = await ensureProductMasterClosingStockSchema(state.headers);
    }
    if (sheetId === "old_credits") state.headers = await ensureOldCreditsSchema(state.headers);
    await backfillRegisterRecordDates(sheetId, state.headers);
    if (["material_purchase", "material_usage"].includes(sheetId)) {
      const [stockHeaders, stockRows] = await Promise.all([
        fetchHeaders("rawmaterial_stock"),
        fetchRows("rawmaterial_stock"),
      ]);
      if (state.sheetId !== sheetId) return;
      state.materialStockHeaders = stockHeaders;
      state.materialStockRows = stockRows;
      state.summaryUnsubscribe = onSnapshot(
        collection(db, "sheets", "rawmaterial_stock", "rows"),
        (snapshot) => {
          if (state.sheetId !== sheetId) return;
          state.materialStockRows = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
          renderTable();
        },
        (error) => showToast(`Material summary unit update failed: ${error.message}`, true),
      );
    }
    if (sheetId === "product_master") {
      const productRows = (await getDocs(collection(db, "sheets", sheetId, "rows"))).docs
        .map((item) => ({ id: item.id, ...item.data() }))
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      const pinnedRow = productRows.find((row) => row.id === metadata.pinnedRowId) ?? productRows.at(-1);
      state.pinnedProductRowId = pinnedRow?.id ?? "";
      if (pinnedRow && metadata.pinnedRowId !== pinnedRow.id) {
        await setDoc(doc(db, "sheets", sheetId), { pinnedRowId: pinnedRow.id }, { merge: true });
      }
    }
    state.unsubscribe = onSnapshot(collection(db, "sheets", sheetId, "rows"), (snapshot) => {
      const rows = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
      state.rows = sheetId === "product_master" ? sortProductRows(rows) : rows.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      renderTable();
    }, (error) => showToast(`Register update failed: ${error.message}`, true));
    if (sheetId === "transport") {
      reconcileTransportExpenses().catch((error) =>
        showToast(`Could not synchronize Transport expenses: ${error.message}`, true),
      );
    }
    if (sheetId === "material_purchase") {
      reconcilePurchaseExpenses().catch((error) =>
        showToast(`Could not synchronize purchase expenses: ${error.message}`, true),
      );
    }
  } catch (error) {
    if (["salary_attendance", "attendance", "salary"].includes(sheetId) && isStaffSheet()) {
      document.querySelector("#page-content").innerHTML = `<section class="panel staff-open-error"><h2>Staff &amp; Attendance could not be opened</h2><p>${escapeHtml(error.message)}</p></section>`;
    }
    showToast(`Could not open register: ${error.message}`, true);
  }
}

async function lockSalesInvoice(invoice) {
  const saleIdIndex = salesColumnIndices(state.headers).saleId;
  const sourceRows = invoice.sourceRows.filter((row) => typeof row.id === "string" && row.id);
  if (saleIdIndex < 0 || !sourceRows.length || sourceRows.length !== invoice.sourceRows.length) {
    throw new Error("The invoice does not contain valid Sales row references.");
  }
  if (sourceRows.length > 499) {
    throw new Error("This invoice has too many Sales rows to lock in one safe operation.");
  }
  const currentUser = auth.currentUser;
  if (!currentUser?.email) throw new Error("Sign in again before issuing this invoice.");

  const lockRef = doc(db, "invoice_locks", invoice.saleId);
  const rowsCollection = collection(db, "sheets", "sales", "rows");
  const matchingRows = query(rowsCollection, where("saleId", "==", invoice.saleId));
  const expectedIds = new Set(sourceRows.map((row) => row.id));

  await runTransaction(db, async (transaction) => {
    const [lockSnapshot, matchingSnapshot, rowSnapshots] = await Promise.all([
      transaction.get(lockRef),
      transaction.get(matchingRows),
      Promise.all(sourceRows.map((row) =>
        transaction.get(doc(db, "sheets", "sales", "rows", row.id)),
      )),
    ]);
    if (matchingSnapshot.docs.some((row) => !expectedIds.has(row.id))) {
      throw new Error("The Sales rows changed after this preview opened. Reopen the invoice before printing.");
    }

    rowSnapshots.forEach((snapshot, index) => {
      const current = snapshot.data();
      const source = sourceRows[index];
      const currentSaleId = String(current?.cells?.[saleIdIndex] ?? "").trim();
      if (!snapshot.exists()
        || JSON.stringify(current.cells ?? []) !== JSON.stringify(source.cells)
        || currentSaleId !== invoice.saleId
        || (current.saleId && current.saleId !== invoice.saleId)) {
        throw new Error("The Sales rows changed after this preview opened. Reopen the invoice before printing.");
      }
    });

    if (!lockSnapshot.exists()) {
      transaction.set(lockRef, {
        saleId: invoice.saleId,
        generatedBy: currentUser.email.trim().toLowerCase(),
        generatedAt: serverTimestamp(),
      });
    }
    rowSnapshots.forEach((snapshot) => {
      const current = snapshot.data();
      if (current.saleId !== invoice.saleId || current.invoiceLocked !== true) {
        transaction.update(snapshot.ref, {
          saleId: invoice.saleId,
          invoiceLocked: true,
        });
      }
    });
  });
}

function openSalesInvoicePicker() {
  if (state.sheetId !== "sales") return;
  let invoices;
  try {
    invoices = buildSalesInvoices(state.headers, state.rows);
  } catch (error) {
    showToast(`Could not prepare sales invoices: ${error.message}`, true);
    return;
  }
  const invoiceIndexes = new Map(invoices.map((invoice, index) => [invoice.saleId, index]));

  const backdrop = document.createElement("div");
  backdrop.id = "sales-invoice-backdrop";
  backdrop.className = "modal-backdrop sales-invoice-backdrop";
  const originalTitle = document.title;
  let searchTerm = "";
  let selectedDate = "";
  let selectedInvoice = null;

  const close = () => {
    backdrop.remove();
    document.body.classList.remove("printing-sales-invoice");
    document.title = originalTitle;
  };

  const renderPicker = () => {
    const matches = filterSalesInvoices(invoices, { date: selectedDate, search: searchTerm })
      .map((invoice) => ({ invoice, index: invoiceIndexes.get(invoice.saleId) }));
    const emptyMessage = !invoices.length
      ? "No sales are available to invoice."
      : selectedDate
        ? `No sales match ${formatInvoiceDate(selectedDate)}${searchTerm ? " and the current search." : "."}`
        : "No sales match this search.";
    backdrop.innerHTML = `
      <section class="sales-invoice-dialog invoice-picker-dialog" role="dialog" aria-modal="true" aria-labelledby="sales-invoice-picker-title">
        <header class="sales-invoice-dialog-header">
          <div><p class="eyebrow">SALES REGISTER</p><h2 id="sales-invoice-picker-title">Select a sale</h2><p>Printing locks the sale against staff edits. The owner can still edit it.</p></div>
          <button class="icon-button" type="button" data-close-sales-invoice aria-label="Close invoice selection">×</button>
        </header>
        <div class="sales-invoice-picker-tools">
          <label class="search-box"><span>⌕</span><input type="search" id="sales-invoice-search" placeholder="Search customer, product or Sale ID…" value="${escapeHtml(searchTerm)}" autocomplete="off"></label>
          <label class="sales-invoice-date-filter">Sale date<input type="date" id="sales-invoice-date" value="${escapeHtml(selectedDate)}"></label>
          <button class="text-button" type="button" data-clear-invoice-date>All dates</button>
          <span>${matches.length.toLocaleString("en-IN")} ${matches.length === 1 ? "sale" : "sales"}</span>
        </div>
        <div class="sales-invoice-picker-table-wrap">
          <table class="sales-invoice-picker-table">
            <thead><tr><th>Date</th><th>Sale ID</th><th>Customer</th><th>Products</th><th class="numeric-cell">Total value</th><th></th></tr></thead>
            <tbody>${matches.length ? matches.map(({ invoice, index }) => `
              <tr>
                <td>${escapeHtml(formatInvoiceDate(invoice.saleDate))}</td>
                <td class="invoice-picker-sale-id">${escapeHtml(formatInvoiceNumber(invoice.saleId))}</td>
                <td>${escapeHtml(invoice.customer)}</td>
                <td>${invoice.items.map((item) => escapeHtml(item.product)).join(", ")}</td>
                <td class="numeric-cell">${escapeHtml(money(invoice.total))}</td>
                <td>${invoice.locked ? '<span class="pinned-row-label" title="Printed invoice; only the owner can edit this sale">Issued</span> ' : ""}<button class="button button-secondary" type="button" data-select-invoice="${index}">${invoice.locked ? "Reprint" : "Select"}</button></td>
              </tr>`).join("") : `<tr><td colspan="6" class="invoice-picker-empty">${escapeHtml(emptyMessage)}</td></tr>`}</tbody>
          </table>
        </div>
      </section>`;
    backdrop.querySelector("#sales-invoice-search").addEventListener("input", (event) => {
      searchTerm = event.target.value;
      renderPicker();
      const search = backdrop.querySelector("#sales-invoice-search");
      search.focus();
      search.setSelectionRange(search.value.length, search.value.length);
    });
    backdrop.querySelector("#sales-invoice-date").addEventListener("change", (event) => {
      selectedDate = event.target.value;
      renderPicker();
    });
  };

  const renderInvoiceCopy = (invoice, copyLabel) => `
    <article class="sales-invoice-copy">
      <header class="sales-invoice-brand">
        <div><h1>Nakshatra Beverages</h1><p>Thatipaka, Palagummi, Razole</p><p>Phone: 9121275587 · Email: nakshathrabeverages@gmail.com</p></div>
        <span>${escapeHtml(copyLabel)}</span>
      </header>
      <div class="sales-invoice-document-title"><strong>SALES INVOICE</strong><span>Invoice No. <b>${escapeHtml(formatInvoiceNumber(invoice.saleId))}</b></span></div>
      <div class="sales-invoice-parties">
        <div><span>Customer</span><strong>${escapeHtml(invoice.customer)}</strong></div>
        <div><span>Invoice date</span><strong>${escapeHtml(formatInvoiceDate(invoice.saleDate))}</strong></div>
      </div>
      <table class="sales-invoice-items">
        <thead><tr><th>#</th><th>Product</th><th class="numeric-cell">Qty / Cases</th><th class="numeric-cell">Price / Case</th><th class="numeric-cell">Amount</th></tr></thead>
        <tbody>${invoice.items.map((item, index) => `
          <tr><td>${index + 1}</td><td>${escapeHtml(item.product)}</td><td class="numeric-cell">${escapeHtml(Number(item.quantity).toLocaleString("en-IN", { maximumFractionDigits: 3 }))}</td><td class="numeric-cell">${escapeHtml(money(item.pricePerCase))}</td><td class="numeric-cell">${escapeHtml(money(item.total))}</td></tr>
        `).join("")}</tbody>
      </table>
      <section class="sales-invoice-totals" aria-label="Invoice totals">
        <div><span>Total value</span><strong>${escapeHtml(money(invoice.total))}</strong></div>
        <div><span>Paid</span><strong>${escapeHtml(money(invoice.paid))}</strong></div>
        <div class="sales-invoice-balance"><span>Balance due</span><strong>${escapeHtml(money(invoice.remaining))}</strong></div>
      </section>
      <footer class="sales-invoice-footer"><span>Thank you for your business.</span><span class="invoice-signature">Authorized signatory</span></footer>
    </article>`;

  const renderPreview = (invoice) => {
    selectedInvoice = invoice;
    const safeId = invoice.saleId.replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "");
    document.title = `Invoice-${safeId || "Sales"}`;
    document.body.classList.add("printing-sales-invoice");
    backdrop.innerHTML = `
      <section class="sales-invoice-dialog invoice-preview-dialog" role="dialog" aria-modal="true" aria-labelledby="sales-invoice-preview-title">
        <header class="invoice-preview-toolbar">
          <button class="button button-secondary" type="button" data-back-to-sales-invoices>← All sales</button>
          <h2 id="sales-invoice-preview-title">A4 invoice · two copies</h2>
          <div><button class="button button-secondary" type="button" data-close-sales-invoice>Close</button><button class="button button-primary" type="button" data-print-sales-invoice>Print / Save PDF</button></div>
        </header>
        <div class="invoice-preview-stage">
          <main class="invoice-print-page">
            ${renderInvoiceCopy(invoice, "CUSTOMER COPY")}
            <div class="invoice-cut-separator" aria-label="Cut along dotted line"><span>✂</span><span></span><small>Cut here</small><span></span></div>
            ${renderInvoiceCopy(invoice, "PLANT COPY")}
          </main>
        </div>
      </section>`;
  };

  backdrop.addEventListener("click", async (event) => {
    if (event.target === backdrop) {
      close();
      return;
    }
    const button = event.target.closest("button");
    if (!button) return;
    if (button.hasAttribute("data-close-sales-invoice")) {
      close();
    } else if (button.hasAttribute("data-clear-invoice-date")) {
      selectedDate = "";
      renderPicker();
    } else if (button.hasAttribute("data-back-to-sales-invoices")) {
      selectedInvoice = null;
      document.body.classList.remove("printing-sales-invoice");
      document.title = originalTitle;
      renderPicker();
    } else if (button.hasAttribute("data-print-sales-invoice")) {
      if (!selectedInvoice) return;
      button.disabled = true;
      button.textContent = "Locking sale…";
      try {
        await lockSalesInvoice(selectedInvoice);
        window.print();
      } catch (error) {
        showToast(`Could not lock and print the invoice: ${error.message}`, true);
      } finally {
        if (button.isConnected) {
          button.disabled = false;
          button.textContent = "Print / Save PDF";
        }
      }
    } else if (button.dataset.selectInvoice !== undefined) {
      const invoice = invoices[Number(button.dataset.selectInvoice)];
      if (invoice) renderPreview(invoice);
    }
  });

  document.body.append(backdrop);
  renderPicker();
}

function stopSheetListener() {
  stopStaffListeners();
  state.dashboardUnsubscribes.forEach((unsubscribe) => unsubscribe());
  state.dashboardUnsubscribes = [];
  if (state.unsubscribe) state.unsubscribe();
  state.unsubscribe = null;
  if (state.summaryUnsubscribe) state.summaryUnsubscribe();
  state.summaryUnsubscribe = null;
  state.statisticsViewUnsubscribes.forEach((unsubscribe) => unsubscribe());
  state.statisticsViewUnsubscribes = [];
  state.dailyStatusUnsubscribes.forEach((unsubscribe) => unsubscribe());
  state.dailyStatusUnsubscribes = [];
  state.materialStockHeaders = [];
  state.materialStockRows = [];
  state.creditViewUnsubscribes.forEach((unsubscribe) => unsubscribe());
  state.creditViewUnsubscribes = [];
  state.creditDetailsByCustomer = new Map();
  state.creditSourceData = null;
}

function stopUserAccessListener() {
  if (state.userAccessUnsubscribe) state.userAccessUnsubscribe();
  state.userAccessUnsubscribe = null;
}

async function openCreditsView() {
  const [customerHeaders, salesHeaders, oldCreditHeaders] = await Promise.all([
    fetchHeaders("customer_master"),
    fetchHeaders("sales"),
    fetchHeaders("old_credits"),
  ]);
  if (state.sheetId !== "credits") return;
  const normalizedOldCreditHeaders = state.isOwner
    ? await ensureOldCreditsSchema(oldCreditHeaders)
    : oldCreditHeaders;
  const sourceData = {
    customerRows: await fetchRows("customer_master"),
    salesRows: await fetchRows("sales"),
    oldCreditRows: await fetchRows("old_credits"),
  };
  if (state.sheetId !== "credits") return;
  state.headers = ["Customer", "Old Credit", "New Credit", "Total Credit", "Credit Status", "Details", "Credit Update"];
  const refresh = () => {
    if (state.sheetId !== "credits") return;
    try {
      state.creditSourceData = {
        salesHeaders,
        salesRows: sourceData.salesRows,
        oldCreditHeaders: normalizedOldCreditHeaders,
        oldCreditRows: sourceData.oldCreditRows,
      };
      const summaryRows = buildCreditsSummary({
        customerHeaders,
        customerRows: sourceData.customerRows,
        salesHeaders,
        salesRows: sourceData.salesRows,
        oldCreditHeaders: normalizedOldCreditHeaders,
        oldCreditRows: sourceData.oldCreditRows,
      });
      state.creditDetailsByCustomer = buildCreditDetails({
        salesHeaders,
        salesRows: sourceData.salesRows,
        oldCreditHeaders: normalizedOldCreditHeaders,
        oldCreditRows: sourceData.oldCreditRows,
      });
      state.rows = summaryRows.map((row) => ({
        ...row,
        cells: [...row.cells, "View details", "Update"],
      }));
      renderTable();
    } catch (error) {
      showToast(`Could not update Credits: ${error.message}`, true);
    }
  };
  refresh();
  state.creditViewUnsubscribes = [
    ["customer_master", "customerRows"],
    ["sales", "salesRows"],
    ["old_credits", "oldCreditRows"],
  ].map(([sheetId, dataKey]) => onSnapshot(
    collection(db, "sheets", sheetId, "rows"),
    (snapshot) => {
      sourceData[dataKey] = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
      refresh();
    },
    (error) => showToast(`Credits live update failed: ${error.message}`, true),
  ));
}

function openCreditDetails(customer) {
  const customerKey = String(customer ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase();
  const details = state.creditDetailsByCustomer.get(customerKey) ?? { sales: [], oldCredit: null };
  const entries = [
    ...details.sales.map((sale) => ({ ...sale, isOldCredit: false })),
    ...(details.oldCredit ? [{ ...details.oldCredit, isOldCredit: true }] : []),
  ];
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.innerHTML = `
    <section class="import-dialog credit-details-dialog" role="dialog" aria-modal="true" aria-labelledby="credit-details-title">
      <header class="import-dialog-heading">
        <p class="eyebrow">CUSTOMER CREDIT DETAILS</p>
        <h2 id="credit-details-title">${escapeHtml(customer)}</h2>
        <p>Outstanding sales and any opening old-credit balance.</p>
      </header>
      <div class="credit-details-content">
        ${entries.length ? entries.map((entry) => `
          <article class="credit-detail-card">
            <div class="credit-detail-heading">
              <div><span>${entry.isOldCredit ? "Record" : "Sale ID"}</span><strong>${escapeHtml(entry.saleId || "—")}</strong></div>
              <div><span>Date</span><strong>${escapeHtml(entry.saleDate || "—")}</strong></div>
            </div>
            <ul class="credit-detail-products">${entry.products.map((product) => `
              <li>${escapeHtml(product.name)}${product.quantity === null ? "" : ` — ${escapeHtml(Number(product.quantity).toLocaleString("en-IN", { maximumFractionDigits: 3 }))} cases`}</li>
            `).join("")}</ul>
            <div class="credit-detail-amounts">
              <div><span>Total amount</span><strong>${escapeHtml(money(entry.totalAmount))}</strong></div>
              <div><span>Paid amount</span><strong>${escapeHtml(money(entry.paidAmount))}</strong></div>
              <div><span>Remaining credit</span><strong>${escapeHtml(money(entry.remainingAmount))}</strong></div>
            </div>
          </article>
        `).join("") : '<p class="empty-inline">No outstanding sales or old-credit balance for this customer.</p>'}
      </div>
      <footer class="import-dialog-actions">
        <span>${entries.length} ${entries.length === 1 ? "credit detail" : "credit details"}</span>
        <div><button class="button button-secondary" type="button" data-close-credit-details>Close</button></div>
      </footer>
    </section>`;
  document.body.append(backdrop);
  const trigger = document.activeElement;
  const close = () => {
    document.removeEventListener("keydown", handleKey);
    backdrop.remove();
    trigger?.focus();
  };
  const handleKey = (event) => {
    if (event.key === "Escape") close();
  };
  document.addEventListener("keydown", handleKey);
  backdrop.querySelector("[data-close-credit-details]").addEventListener("click", close);
  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop) close();
  });
  backdrop.querySelector("[data-close-credit-details]").focus();
}

function roundCreditAmount(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function creditUpdateFingerprint(plan) {
  return JSON.stringify({
    amount: plan.amount,
    currentBalance: plan.currentBalance,
    balanceAfter: plan.balanceAfter,
    allocations: plan.allocations.map(({ sheetId, rowId, amount, channel, saleId, saleDate }) =>
      ({ sheetId, rowId, amount, channel, saleId, saleDate }),
    ),
    reversals: plan.reversals.map(({ updateId, allocationIndex, amount }) =>
      ({ updateId, allocationIndex, amount }),
    ),
  });
}

function creditUpdateLines(items) {
  const totals = new Map();
  for (const item of items) {
    const allocation = item.allocation ?? item;
    const isOldCredit = allocation.sheetId === "old_credits";
    const channel = allocation.channel === "cash"
      ? "Cash"
      : allocation.channel === "online"
        ? "Online"
        : "";
    const label = isOldCredit
      ? "Old Credit"
      : `${allocation.saleId || "Sale"}${allocation.saleDate ? ` · ${allocation.saleDate}` : ""}${channel ? ` · ${channel}` : ""}`;
    totals.set(label, roundCreditAmount((totals.get(label) ?? 0) + item.amount));
  }
  return [...totals].map(([label, amount]) => ({ label, amount }));
}

function parseCreditPaymentField(value, label) {
  const text = String(value ?? "").replace(/,/g, "").replace(/^₹\s*/, "").trim();
  if (!text) return 0;
  const parsed = Number(text);
  if (!Number.isFinite(parsed)) throw new Error(`${label} must be a valid number before posting a Credit Update.`);
  return parsed;
}

function withCreditPaymentApplied(cells, indexes, channel, amount) {
  const paymentIndex = indexes[channel];
  if ([paymentIndex, indexes.total, indexes.paidAmount, indexes.remainingAmount].some((index) => index < 0)) {
    throw new Error("Sales is missing a payment or balance column needed to update credit.");
  }
  const updatedCells = [...cells];
  const currentChannelAmount = parseCreditPaymentField(updatedCells[paymentIndex], channel === "cash" ? "Cash" : "Online");
  const nextChannelAmount = roundCreditAmount(currentChannelAmount + amount);
  if (nextChannelAmount < -1e-9) {
    throw new Error(`The ${channel === "cash" ? "Cash" : "Online"} amount on a sale is too small to reverse this Credit Update.`);
  }
  updatedCells[paymentIndex] = Math.max(0, nextChannelAmount);
  const total = parseCreditPaymentField(updatedCells[indexes.total], "Sales Total");
  const paid = roundCreditAmount(
    parseCreditPaymentField(updatedCells[indexes.cash], "Cash")
      + parseCreditPaymentField(updatedCells[indexes.online], "Online"),
  );
  const remaining = roundCreditAmount(total - paid);
  updatedCells[indexes.paidAmount] = paid;
  updatedCells[indexes.remainingAmount] = remaining;
  if (indexes.status >= 0) updatedCells[indexes.status] = saleStatusForRemainingAmount(remaining);
  return updatedCells;
}

async function loadCreditUpdatePlan(customer, amount, paymentChannel) {
  const source = state.creditSourceData;
  if (!source) throw new Error("Credits data is not ready. Reopen the Credits page and try again.");
  const customerKey = String(customer ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase();
  const [salesRows, oldCreditRows, historySnapshot] = await Promise.all([
    fetchRows("sales"),
    fetchRows("old_credits"),
    amount < 0 ? getDocs(query(
      collection(db, "sheets", "credits", "updates"),
      where("customerKey", "==", customerKey),
    )) : Promise.resolve(null),
  ]);
  return buildCreditUpdatePlan({
    customer,
    amount,
    paymentChannel,
    salesHeaders: source.salesHeaders,
    salesRows,
    oldCreditHeaders: source.oldCreditHeaders,
    oldCreditRows,
    history: historySnapshot?.docs.map((item) => ({ ...item.data(), id: item.id })) ?? [],
  });
}

async function commitCreditUpdate(customer, amount, paymentChannel, reviewedPlan) {
  const source = state.creditSourceData;
  if (!source) throw new Error("Credits data is not ready. Reopen the Credits page and try again.");
  const customerKey = String(customer ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase();
  const salesIndexes = salesColumnIndices(source.salesHeaders);
  const oldCreditIndexes = {
    totalCredit: source.oldCreditHeaders.findIndex((header) => normalizedHeader(header) === "total credit"),
    receivedAmount: source.oldCreditHeaders.findIndex((header) => normalizedHeader(header) === "received amount"),
    remainingCredit: source.oldCreditHeaders.findIndex((header) => normalizedHeader(header) === "remaining credit"),
  };
  if (Object.values(oldCreditIndexes).some((index) => index < 0)) {
    throw new Error("Old Credits is missing columns needed to update a balance.");
  }

  const updatesCollection = collection(db, "sheets", "credits", "updates");
  const updateRef = doc(updatesCollection);
  const timestamp = new Date().toISOString();
  const [candidateSales, candidateOldCredits, candidateHistorySnapshot] = await Promise.all([
    fetchRows("sales"),
    fetchRows("old_credits"),
    amount < 0
      ? getDocs(query(updatesCollection, where("customerKey", "==", customerKey)))
      : Promise.resolve(null),
  ]);
  const oldCustomerIndex = source.oldCreditHeaders.findIndex((header) =>
    ["customer", "customer name"].includes(normalizedHeader(header)),
  );
  if (candidateSales.length && salesIndexes.customer < 0) {
    throw new Error("Sales is missing its Customer column needed to update credit.");
  }
  if (candidateOldCredits.length && oldCustomerIndex < 0) {
    throw new Error("Old Credits is missing its Customer column needed to update credit.");
  }
  const customerSales = candidateSales.filter((row) =>
    String(row.cells?.[salesIndexes.customer] ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase() === customerKey,
  );
  const customerOldCredits = candidateOldCredits.filter((row) =>
    String(row.cells?.[oldCustomerIndex] ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase() === customerKey,
  );
  const candidateHistory = candidateHistorySnapshot?.docs
    .map((item) => ({ ...item.data(), id: item.id })) ?? [];
  await runTransaction(db, async (transaction) => {
    const [salesSnapshots, oldCreditsSnapshots, historySnapshots] = await Promise.all([
      Promise.all(customerSales.map((row) =>
        transaction.get(doc(db, "sheets", "sales", "rows", row.id)),
      )),
      Promise.all(customerOldCredits.map((row) =>
        transaction.get(doc(db, "sheets", "old_credits", "rows", row.id)),
      )),
      Promise.all(candidateHistory.map((update) =>
        transaction.get(doc(db, "sheets", "credits", "updates", update.id)),
      )),
    ]);
    if ([...salesSnapshots, ...oldCreditsSnapshots, ...historySnapshots].some((snapshot) => !snapshot.exists())) {
      throw new Error("A credit record changed after review. Go back and review the update again.");
    }
    const toOrderedRows = (snapshots) => snapshots
      .map((snapshot) => ({ ...snapshot.data(), id: snapshot.id }))
      .sort((left, right) => (left.order ?? 0) - (right.order ?? 0));
    const salesRows = toOrderedRows(salesSnapshots);
    const oldCreditRows = toOrderedRows(oldCreditsSnapshots);
    const history = historySnapshots.map((snapshot) => ({ ...snapshot.data(), id: snapshot.id }));
    const plan = buildCreditUpdatePlan({
      customer,
      amount,
      paymentChannel,
      salesHeaders: source.salesHeaders,
      salesRows,
      oldCreditHeaders: source.oldCreditHeaders,
      oldCreditRows,
      history,
    });
    if (creditUpdateFingerprint(plan) !== creditUpdateFingerprint(reviewedPlan)) {
      throw new Error("This customer's credit changed after review. Go back and review the update again.");
    }

    const salesRowsById = new Map(salesRows.map((row) => [row.id, row]));
    const oldCreditRowsById = new Map(oldCreditRows.map((row) => [row.id, row]));
    const salesChanges = new Map();
    const oldCreditChanges = new Map();
    const applyAllocation = (allocation, delta) => {
      if (allocation.sheetId === "sales") {
        const row = salesRowsById.get(allocation.rowId);
        if (!row) throw new Error("A Sales record in this Credit Update no longer exists.");
        const cells = salesChanges.get(row.id) ?? [...(row.cells ?? [])];
        salesChanges.set(row.id, withCreditPaymentApplied(cells, salesIndexes, allocation.channel, delta));
        return;
      }
      if (allocation.sheetId === "old_credits") {
        const row = oldCreditRowsById.get(allocation.rowId);
        if (!row) throw new Error("An Old Credit record in this Credit Update no longer exists.");
        const cells = [...(oldCreditChanges.get(row.id) ?? row.cells ?? [])];
        const received = parseCreditPaymentField(cells[oldCreditIndexes.receivedAmount], "Received Amount");
        const nextReceived = roundCreditAmount(received + delta);
        if (nextReceived < -1e-9) {
          throw new Error("The Old Credit received amount is too small to reverse this Credit Update.");
        }
        cells[oldCreditIndexes.receivedAmount] = Math.max(0, nextReceived);
        oldCreditChanges.set(row.id, withCalculatedRemainingCredit(cells, oldCreditIndexes));
        return;
      }
      throw new Error("A Credit Update contains an unsupported balance record.");
    };

    if (plan.amount > 0) {
      plan.allocations.forEach((allocation) => applyAllocation(allocation, allocation.amount));
    } else {
      plan.reversals.forEach(({ allocation, amount: reversalAmount }) =>
        applyAllocation(allocation, -reversalAmount),
      );
    }
    for (const [rowId, cells] of salesChanges) {
      transaction.update(doc(db, "sheets", "sales", "rows", rowId), {
        cells,
        saleId: String(cells[salesIndexes.saleId] ?? "").trim(),
        updatedAt: timestamp,
      });
    }
    for (const [rowId, cells] of oldCreditChanges) {
      transaction.update(doc(db, "sheets", "old_credits", "rows", rowId), { cells, updatedAt: timestamp });
    }

    const updatesById = new Map(history.map((update) => [update.id, update]));
    const reversalChanges = new Map();
    for (const reversal of plan.reversals) {
      const update = updatesById.get(reversal.updateId);
      if (!update) throw new Error("A prior Credit Update needed for reversal no longer exists.");
      const reversedAmounts = reversalChanges.get(update.id)
        ?? [...(update.reversedAmounts ?? [])];
      const allocation = update.allocations?.[reversal.allocationIndex];
      if (!allocation) throw new Error("A prior Credit Update allocation needed for reversal is missing.");
      const nextReversed = roundCreditAmount(
        Number(reversedAmounts[reversal.allocationIndex] ?? 0) + reversal.amount,
      );
      if (nextReversed > Number(allocation.amount) + 1e-9) {
        throw new Error("This Credit Update allocation has already been fully reversed.");
      }
      reversedAmounts[reversal.allocationIndex] = nextReversed;
      reversalChanges.set(update.id, reversedAmounts);
    }
    for (const [historyId, reversedAmounts] of reversalChanges) {
      transaction.update(doc(db, "sheets", "credits", "updates", historyId), {
        reversedAmounts,
        updatedAt: timestamp,
      });
    }
    transaction.set(updateRef, {
      customer,
      customerKey,
      action: plan.amount > 0 ? "payment" : "reversal",
      amount: plan.amount,
      channel: plan.amount > 0 ? paymentChannel : "",
      allocations: plan.allocations,
      reversedAmounts: plan.allocations.map(() => 0),
      reversals: plan.reversals.map(({ updateId, allocationIndex, amount: reversalAmount }) => ({
        updateId,
        allocationIndex,
        amount: reversalAmount,
      })),
      createdAt: timestamp,
    });
  });
}

function openCreditUpdate(customer) {
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  const trigger = document.activeElement;
  document.body.append(backdrop);

  const close = () => {
    document.removeEventListener("keydown", handleKey);
    backdrop.remove();
    trigger?.focus();
  };
  const handleKey = (event) => {
    if (event.key === "Escape") close();
  };
  document.addEventListener("keydown", handleKey);
  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop) close();
  });

  const renderEntry = (error = "", amount = "", channel = "cash") => {
    backdrop.innerHTML = `
      <section class="import-dialog credit-update-dialog" role="dialog" aria-modal="true" aria-labelledby="credit-update-title">
        <header class="import-dialog-heading">
          <p class="eyebrow">CUSTOMER CREDIT UPDATE</p>
          <h2 id="credit-update-title">${escapeHtml(customer)}</h2>
          <p>Positive amounts record a payment; negative amounts reverse a prior Credit Update.</p>
        </header>
        <form data-credit-update-form>
          <div class="credit-update-content">
            <label class="row-field" for="credit-update-amount">Signed amount (₹)
              <input id="credit-update-amount" name="amount" type="number" step="0.01" value="${escapeHtml(amount)}" required>
            </label>
            <label class="row-field" for="credit-update-channel">Payment method
              <select id="credit-update-channel" name="channel">
                <option value="cash" ${channel === "cash" ? "selected" : ""}>Cash</option>
                <option value="online" ${channel === "online" ? "selected" : ""}>Online</option>
              </select>
            </label>
            <p class="credit-update-note">Payments reduce Old Credit first, then the oldest dated Sales balances. Negative amounts reopen the newest unreversed Credit Updates.</p>
            <p class="credit-update-error" role="alert" aria-live="polite">${escapeHtml(error)}</p>
          </div>
          <footer class="import-dialog-actions">
            <span>Overpayments are blocked.</span>
            <div>
              <button class="button button-secondary" type="button" data-close-credit-update>Close</button>
              <button class="button button-primary" type="submit">Review update</button>
            </div>
          </footer>
        </form>
      </section>`;
    backdrop.querySelector("[data-close-credit-update]").addEventListener("click", close);
    backdrop.querySelector("[data-credit-update-form]").addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const rawAmount = form.elements.namedItem("amount").value;
      const paymentChannel = form.elements.namedItem("channel").value;
      const submitButton = form.querySelector('[type="submit"]');
      submitButton.disabled = true;
      submitButton.textContent = "Checking…";
      try {
        const plan = await loadCreditUpdatePlan(customer, rawAmount, paymentChannel);
        renderReview(plan, paymentChannel);
      } catch (updateError) {
        renderEntry(updateError.message, rawAmount, paymentChannel);
        backdrop.querySelector("#credit-update-amount").focus();
      }
    });
    backdrop.querySelector("#credit-update-amount").focus();
  };

  const renderReview = (plan, paymentChannel, error = "") => {
    const isPayment = plan.amount > 0;
    const items = isPayment
      ? creditUpdateLines(plan.allocations)
      : creditUpdateLines(plan.reversals.map((reversal) => ({
        allocation: reversal.allocation,
        amount: reversal.amount,
      })));
    backdrop.innerHTML = `
      <section class="import-dialog credit-update-dialog" role="dialog" aria-modal="true" aria-labelledby="credit-update-title">
        <header class="import-dialog-heading">
          <p class="eyebrow">CONFIRM CREDIT UPDATE</p>
          <h2 id="credit-update-title">${escapeHtml(customer)}</h2>
          <p>Please verify the balance and allocation before saving.</p>
        </header>
        <div class="credit-update-content">
          <dl class="credit-update-balances">
            <div><dt>Current credit</dt><dd>${escapeHtml(preciseMoney(plan.currentBalance))}</dd></div>
            <div><dt>${isPayment ? "Payment posted" : "Credit reopened"}</dt><dd>${escapeHtml(preciseMoney(Math.abs(plan.amount)))}</dd></div>
            <div><dt>Credit after update</dt><dd>${escapeHtml(preciseMoney(plan.balanceAfter))}</dd></div>
          </dl>
          <div class="credit-update-allocation">
            <strong>${isPayment ? `Allocation · ${paymentChannel === "cash" ? "Cash" : "Online"}` : "Reopened from latest updates"}</strong>
            ${items.length ? `<ul>${items.map((item) => `<li><span>${escapeHtml(item.label)}</span><strong>${escapeHtml(preciseMoney(item.amount))}</strong></li>`).join("")}</ul>` : '<p>No matching allocations.</p>'}
          </div>
          ${error ? `<p class="credit-update-error" role="alert">${escapeHtml(error)}</p>` : '<p class="credit-update-confirmation">Are you sure you want to continue?</p>'}
        </div>
        <footer class="import-dialog-actions">
          <span>Updates are recorded in the credit history.</span>
          <div>
            <button class="button button-secondary" type="button" data-no-credit-update>${error ? "Back" : "No"}</button>
            ${error ? "" : '<button class="button button-primary" type="button" data-yes-credit-update>Yes, confirm</button>'}
          </div>
        </footer>
      </section>`;
    backdrop.querySelector("[data-no-credit-update]").addEventListener("click", () => {
      renderEntry("", String(plan.amount), paymentChannel);
    });
    const confirmButton = backdrop.querySelector("[data-yes-credit-update]");
    if (confirmButton) {
      confirmButton.addEventListener("click", async () => {
        confirmButton.disabled = true;
        confirmButton.textContent = "Saving…";
        backdrop.querySelector("[data-no-credit-update]").disabled = true;
        try {
          await commitCreditUpdate(customer, plan.amount, paymentChannel, plan);
          close();
          showToast("Credit Update saved successfully.");
        } catch (updateError) {
          renderReview(plan, paymentChannel, updateError.message);
        }
      });
    }
    backdrop.querySelector("[data-no-credit-update]").focus();
  };

  renderEntry();
}

function filteredRows() {
  if (!state.search) return state.rows;
  return state.rows.filter((row) =>
    (row.cells ?? []).some((value) => String(value ?? "").toLowerCase().includes(state.search)),
  );
}

function renderTable() {
  const wrap = document.querySelector("#table-wrap");
  if (!wrap || !state.sheetId) return;
  if (!state.headers.length) {
    wrap.innerHTML = `<div class="empty-state"><span class="empty-icon">▤</span><h3>No workbook columns yet</h3><p>Import your Excel workbook to add its headers and records to this register.</p><button id="empty-import" class="button button-secondary">Import workbook</button></div>`;
    document.querySelector("#empty-import")?.addEventListener("click", () => document.querySelector("#workbook-file").click());
    document.querySelector("#row-count").textContent = "0 rows";
    return;
  }
  const filtered = filteredRows();
  const creditStatusIndex = state.sheetId === "credits"
    ? state.headers.findIndex((header) => normalizedHeader(header) === "credit status")
    : -1;
  const activeCreditRows = state.sheetId === "credits" && state.showActiveCreditsOnly
    ? filtered.filter((row) => row.cells?.[creditStatusIndex] === "Active")
    : filtered;
  const creditBalanceIndex = state.sheetId === "credits"
    ? state.headers.findIndex((header) => normalizedHeader(header) === "total credit")
    : -1;
  const sourceRows = state.sheetId === "credits"
    ? sortCreditRowsByAmount(activeCreditRows, creditBalanceIndex, state.creditSortOrder)
    : filtered;
  const dateIndex = registerDateColumnIndex(state.sheetId, state.headers);
  const dateFilteredRows = DATE_FILTER_SHEET_IDS.has(state.sheetId)
    ? filterRowsByDateRange(sourceRows, dateIndex, state.dateFrom, state.dateTo)
    : sourceRows;
  const matches = state.sheetId === "sales"
    ? sortSalesByDate(dateFilteredRows, dateIndex)
    : DATE_FILTER_SHEET_IDS.has(state.sheetId)
      ? sortRowsByDateDescending(dateFilteredRows, dateIndex)
      : dateFilteredRows;
  const statisticsTotal = state.sheetId === "Satistics" && matches.length
    ? buildDailyStatisticsTotal(state.headers, matches)
    : null;
  const dateAlternations = dateGroupAlternations(matches, dateIndex);
  const dateGroupStarts = state.sheetId === "sales"
    ? new Set(salesDateGroupStarts(matches, dateIndex))
    : new Set();
  const singlePage = SINGLE_PAGE_REGISTER_IDS.has(state.sheetId);
  const pageCount = singlePage ? 1 : Math.max(1, Math.ceil(matches.length / state.pageSize));
  state.page = Math.min(state.page, pageCount - 1);
  const start = singlePage ? 0 : state.page * state.pageSize;
  const pageRows = singlePage ? matches : matches.slice(start, start + state.pageSize);
  const invalidDateRange = Boolean(state.dateFrom && state.dateTo && state.dateFrom > state.dateTo);
  const creditSummary = document.querySelector("#credit-summary");
  if (creditSummary) {
    const totals = sumCreditSummary(state.rows);
    creditSummary.innerHTML = `
      <article class="credit-summary-card"><span>Total Credit</span><strong>${escapeHtml(money(totals.totalCredit))}</strong></article>
      <article class="credit-summary-card"><span>Old Credit</span><strong>${escapeHtml(money(totals.oldCredit))}</strong></article>`;
  }
  const registerSummary = document.querySelector("#register-summary");
  if (registerSummary) {
    try {
      const summary = buildRegisterSummary(
        state.sheetId,
        state.headers,
        matches,
        state.materialStockHeaders,
        state.materialStockRows,
      );
      const note = state.sheetId === "sales"
        ? "Case count excludes 20 L cans; sale amount includes all products."
        : state.sheetId === "production"
          ? "ROX YELLOW is included in the 500 ml total."
          : ["material_purchase", "material_usage"].includes(state.sheetId)
            ? "Blank-unit usage rows are excluded; purchase units come from Raw Material Stock. Minerals are shown in kg, and sticker pieces and kg are separate."
            : "";
      registerSummary.innerHTML = `${summary.map(({ label, value, unit, format, note: itemNote }) => {
        const displayValue = format === "money"
          ? money(value)
          : `${Number(value).toLocaleString("en-IN", { maximumFractionDigits: 3 })}${unit ? ` ${unit}` : ""}`;
        return `<article class="register-summary-card"><span>${escapeHtml(label)}</span><strong>${escapeHtml(displayValue)}</strong>${itemNote ? `<small>${escapeHtml(itemNote)}</small>` : ""}</article>`;
      }).join("")}${note ? `<p class="register-summary-note">${escapeHtml(note)}</p>` : ""}`;
    } catch (error) {
      console.error("Register summary unavailable:", error);
      registerSummary.innerHTML = `<p class="register-summary-error">${escapeHtml(error.message)}</p>`;
    }
  }
  const measureContext = document.createElement("canvas").getContext("2d");
  const columnWidths = state.headers.map((header, columnIndex) => {
    let widestText = String(header || "Column").length * 7;
    if (measureContext) {
      measureContext.font = "600 10px Inter, sans-serif";
      widestText = measureContext.measureText(String(header || "Column")).width;
      measureContext.font = "11px Inter, sans-serif";
      for (const row of state.rows) {
        widestText = Math.max(widestText, measureContext.measureText(String(row.cells?.[columnIndex] ?? "")).width);
      }
    } else {
      for (const row of state.rows) {
        widestText = Math.max(widestText, String(row.cells?.[columnIndex] ?? "").length * 7);
      }
    }
    return Math.min(360, Math.max(100, Math.ceil(widestText + 20)));
  });
  document.querySelector("#row-count").textContent = `${matches.length.toLocaleString("en-IN")} ${matches.length === 1 ? "row" : "rows"}${state.search ? " found" : ""}`;
  wrap.innerHTML = `
    <table class="data-table"><colgroup><col style="width:40px">${columnWidths.map((width) => `<col style="width:${width}px">`).join("")}<col style="width:100px"></colgroup><thead><tr><th class="row-number">#</th>${state.headers.map((header) => `<th>${escapeHtml(header || "Column")}</th>`).join("")}<th class="actions-heading"></th></tr></thead>
      <tbody>${pageRows.length ? pageRows.map((row, rowIndex) => {
        const isPinned = state.sheetId === "product_master" && row.id === state.pinnedProductRowId;
        const isSalesPrerequisitePlaceholder = row.salesPrerequisitePlaceholder === true;
        const isInvoicedSale = state.sheetId === "sales" && !state.isOwner && row.invoiceLocked === true;
        const isComputedCredit = state.sheetId === "credits";
        const isComputedStatistics = state.sheetId === "Satistics";
        const isTransportManagedExpense = state.sheetId === "expenses"
          && Boolean(row.sourceTransportId || row.sourceTransportLoadingId);
        const isPayrollManagedExpense = state.sheetId === "expenses" && Boolean(row.sourcePayrollId);
        const rowRecordDate = String(row.recordDate ?? "") || registerRecordDate(state.headers, row.cells ?? []);
        const rowFrozen = isRegisterRowFrozen({
          isOwner: state.isOwner,
          freezeDate: currentFreezeDate(state.sheetId),
          recordDate: rowRecordDate,
        });
        const dateSeparator = dateGroupStarts.has(start + rowIndex)
          ? `<tr class="date-separator-row" aria-hidden="true"><td colspan="${state.headers.length + 2}"></td></tr>`
          : "";
        const dateBand = DATE_FILTER_SHEET_IDS.has(state.sheetId)
          ? `date-band-${dateAlternations[start + rowIndex] ? "alternate" : "base"}`
          : state.sheetId === "credits"
            ? `credit-band-${dateAlternations[start + rowIndex] ? "alternate" : "base"}`
            : "";
        const actions = isPinned
          ? `<span class="pinned-row-label" title="Closing Stock total; fixed at the bottom">Fixed</span>`
          : isSalesPrerequisitePlaceholder
            ? `<span class="pinned-row-label" title="Zero-quantity placeholder created to satisfy the previous-day Sales check">Placeholder</span>`
          : isComputedCredit
            ? `<span class="pinned-row-label" title="Calculated from Customer Master, Sales, and Old Credits">Live</span>`
          : isComputedStatistics
            ? `<span class="pinned-row-label" title="Calculated from the business registers">Calculated</span>`
          : isTransportManagedExpense
            ? `<button class="managed-row-action" type="button" title="Update this expense from the Transport register">Transport-managed</button>`
          : isPayrollManagedExpense
            ? `<button class="managed-row-action" type="button" title="Update this expense from Staff & Attendance">Payroll-managed</button>`
            : isInvoicedSale
              ? `<span class="pinned-row-label" title="Invoice printed; only the owner can edit this sale">Invoiced</span>`
            : rowFrozen
              ? `<span class="pinned-row-label" title="This row is frozen">Frozen</span>`
              : `<button class="edit-row" title="Edit row" aria-label="Edit row">Edit</button><button class="delete-row" title="Delete row" aria-label="Delete row">×</button>`;
        const rowClasses = [isPinned ? "pinned-row" : "", dateBand].filter(Boolean).join(" ");
        return `${dateSeparator}<tr data-row="${escapeHtml(row.id)}" class="${rowClasses}"><td class="row-number">${start + rowIndex + 1}</td>${state.headers.map((header, columnIndex) =>
          state.sheetId === "credits" && normalizedHeader(header) === "details"
            ? `<td><button class="credit-details-link" type="button" data-customer="${escapeHtml(row.cells?.[0] ?? "")}" aria-label="View credit details for ${escapeHtml(row.cells?.[0] ?? "")}">View details</button></td>`
            : state.sheetId === "credits" && normalizedHeader(header) === "credit update"
              ? `<td><button class="credit-update-link" type="button" data-customer="${escapeHtml(row.cells?.[0] ?? "")}" aria-label="Update credit for ${escapeHtml(row.cells?.[0] ?? "")}">Update</button></td>`
            : `<td>${escapeHtml(row.cells?.[columnIndex] ?? "")}</td>`,
        ).join("")}<td class="row-actions"><div class="row-action-group">${actions}</div></td></tr>`;
      }).join("") : `<tr><td class="empty-table" colspan="${state.headers.length + 2}">${state.sheetId === "credits"
        ? state.showActiveCreditsOnly ? "No active credit balances." : "No customers found."
        : invalidDateRange ? "From date must be on or before To date."
          : state.search ? "No entries match your search and date range."
            : DATE_FILTER_SHEET_IDS.has(state.sheetId) ? "No entries within the selected date range."
              : "No rows yet. Add a row or import your workbook."}</td></tr>`}${statisticsTotal ? `<tr class="pinned-row statistics-total-row" aria-label="Statistics totals"><td class="row-number"></td>${statisticsTotal.cells.map((value) =>
        `<td>${escapeHtml(typeof value === "number" ? value.toLocaleString("en-IN", { maximumFractionDigits: 2 }) : value)}</td>`,
      ).join("")}<td class="row-actions"></td></tr>` : ""}</tbody>
    </table>`;
  document.querySelector("#table-footer").innerHTML = singlePage
    ? `<span>Showing all ${matches.length.toLocaleString("en-IN")} ${matches.length === 1 ? "row" : "rows"}</span>`
    : `<span>Showing ${matches.length ? start + 1 : 0}–${Math.min(start + state.pageSize, matches.length)} of ${matches.length.toLocaleString("en-IN")}</span><div class="pagination"><button id="previous-page" ${state.page === 0 ? "disabled" : ""}>← Previous</button><span>Page ${state.page + 1} of ${pageCount}</span><button id="next-page" ${state.page >= pageCount - 1 ? "disabled" : ""}>Next →</button></div>`;
  wrap.querySelectorAll(".edit-row").forEach((button) => button.addEventListener("click", () => openRowEditor(button.closest("tr").dataset.row)));
  wrap.querySelectorAll(".delete-row").forEach((button) => button.addEventListener("click", () => deleteRow(button.closest("tr").dataset.row)));
  wrap.querySelectorAll(".managed-row-action").forEach((button) => button.addEventListener("click", () => {
    const row = state.rows.find((item) => item.id === button.closest("tr")?.dataset.row);
    showToast(row?.sourcePayrollId
      ? "This expense is linked to a Staff payroll record. Update its payments in Staff & Attendance."
      : "This expense is linked to a Transport entry. Update its payment or loading charge in the Transport register.");
  }));
  wrap.querySelectorAll(".credit-details-link").forEach((button) =>
    button.addEventListener("click", () => openCreditDetails(button.dataset.customer)),
  );
  wrap.querySelectorAll(".credit-update-link").forEach((button) =>
    button.addEventListener("click", () => openCreditUpdate(button.dataset.customer)),
  );
  document.querySelector("#previous-page")?.addEventListener("click", () => { state.page--; renderTable(); });
  document.querySelector("#next-page")?.addEventListener("click", () => { state.page++; renderTable(); });
  document.querySelector("#export-csv")?.addEventListener("click", () => {
    try {
      const exportRows = statisticsTotal ? [...matches, statisticsTotal] : matches;
      const file = new Blob([registerRowsToCsv(state.headers, exportRows)], {
        type: "text/csv;charset=utf-8",
      });
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${state.sheetId}-${state.dateFrom || "all"}-${state.dateTo || "all"}.csv`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      showToast(`Could not export CSV: ${error.message}`, true);
    }
  });
}

async function addRow() {
  if (!state.headers.length) {
    document.querySelector("#workbook-file").click();
    return;
  }
  openRowEditor();
}

async function openRowEditor(rowId = "") {
  const sheetId = state.sheetId;
  if (sheetId === "Satistics") return;
  const sheetName = state.sheetName;
  const headers = [...state.headers];
  const existingRow = rowId ? state.rows.find((row) => row.id === rowId) : null;
  if (sheetId === "sales" && existingRow?.invoiceLocked === true && !state.isOwner) {
    showToast("This sale has an issued invoice and can only be edited by the owner.", true);
    return;
  }
  if (existingRow) {
    const recordDate = String(existingRow.recordDate ?? "") || registerRecordDate(headers, existingRow.cells ?? []);
    if (isRegisterRowFrozen({
      isOwner: state.isOwner,
      freezeDate: currentFreezeDate(sheetId),
      recordDate,
    })) {
      showToast(`This register is frozen through ${currentFreezeDate(sheetId)}. Edit/delete is not allowed.`, true);
      return;
    }
  }
  if (sheetId === "expenses" && (existingRow?.sourceTransportId || existingRow?.sourceTransportLoadingId)) {
    showToast("This expense is linked to a Transport entry. Update its payment or loading charge in the Transport register.");
    return;
  }
  if (sheetId === "expenses" && existingRow?.sourcePayrollId) {
    showToast("This expense is linked to a Staff payroll record. Update its payments in Staff & Attendance.");
    return;
  }
  const initialCells = existingRow?.cells ?? headers.map(() => "");
  let masterOptions = null;
  const saleIndexes = sheetId === "sales" ? salesColumnIndices(headers) : null;
  const transportIndexes = sheetId === "transport" ? transportColumnIndices(headers) : null;
  const rawMaterialIndexes = sheetId === "rawmaterial_stock" ? rawMaterialStockColumnIndices(headers) : null;
  const purchaseIndexes = sheetId === "material_purchase" ? {
    date: purchaseColumnIndex(headers, ["date"]),
    material: purchaseColumnIndex(headers, ["material"]),
    category: purchaseColumnIndex(headers, ["category"]),
    poNumber: purchaseColumnIndex(headers, ["po_number", "po number", "purchase order"]),
    deliveryStatus: purchaseColumnIndex(headers, ["delivery status"]),
  } : null;
  const materialUsageIndexes = sheetId === "material_usage" ? {
    date: purchaseColumnIndex(headers, ["usage_date", "usage date", "date"]),
    material: purchaseColumnIndex(headers, ["material"]),
    category: purchaseColumnIndex(headers, ["category"]),
    unit: purchaseColumnIndex(headers, ["unit"]),
  } : null;
  const oldCreditIndexes = sheetId === "old_credits" ? {
    customer: findColumn(headers, ["customer"]),
    totalCredit: findColumn(headers, ["total credit"]),
    receivedAmount: findColumn(headers, ["received amount"]),
    remainingCredit: findColumn(headers, ["remaining credit"]),
  } : null;
  let rawMaterialOptions = null;
  if (purchaseIndexes || materialUsageIndexes) {
    try {
      const [stockHeaders, stockRows] = await Promise.all([
        fetchHeaders("rawmaterial_stock"),
        fetchRows("rawmaterial_stock"),
      ]);
      rawMaterialOptions = rawMaterialStockOptions(stockHeaders, stockRows.map((row) => row.cells ?? []));
    } catch (error) {
      showToast(`Could not load Raw Material Stock choices: ${error.message}`, true);
      return;
    }
    if (state.sheetId !== sheetId) return;
  }
  if (["sales", "production", "expenses", "old_credits"].includes(sheetId)) {
    try {
      masterOptions = sheetId === "sales"
        ? await fetchSalesMasterOptions()
        : sheetId === "production"
          ? { products: await fetchProductMasterOptions() }
          : sheetId === "expenses"
            ? { expenseTypes: await fetchExpenseTypeOptions() }
            : { customers: await fetchCustomerMasterOptions() };
    } catch (error) {
      showToast(`Could not load ${sheetName} master choices: ${error.message}`, true);
      return;
    }
    if (state.sheetId !== sheetId) return;
  }
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.innerHTML = `
    <section class="import-dialog row-editor-dialog" role="dialog" aria-modal="true" aria-labelledby="row-editor-title">
      <header class="import-dialog-heading">
        <p class="eyebrow">${escapeHtml(sheetName.toUpperCase())} REGISTER</p>
        <h2 id="row-editor-title">${existingRow ? "Edit entry" : "Add entry"}</h2>
        <p>Changes are saved to Firestore.</p>
      </header>
      <form id="row-editor-form">
        ${sheetId === "sales" && !existingRow ? '<div id="sales-prerequisite-alert" class="sales-prerequisite-alert" role="status" hidden></div>' : ""}
        <div class="row-editor-fields">
          ${headers.map((header, index) => {
            const label = String(header || `Column ${index + 1}`);
            const rawCurrentValue = sheetId === "material_usage" && index === materialUsageIndexes?.material
              ? normalizeRawMaterialName(initialCells[index])
              : String(initialCells[index] ?? "");
            const currentValue = rawCurrentValue.trim();
            const fieldName = label.toLowerCase().replace(/[*_]+/g, " ").replace(/\s+/g, " ").trim();
            const isSaleDateField = sheetId === "sales" && index === saleIndexes?.saleDate;
            const isSaleIdField = sheetId === "sales" && index === saleIndexes?.saleId;
            const isSaleCalculatedField = sheetId === "sales"
              && [
                saleIndexes?.total,
                saleIndexes?.paidAmount,
                saleIndexes?.remainingAmount,
                saleIndexes?.status,
              ].includes(index);
            const isSaleTransportField = sheetId === "sales" && index === saleIndexes?.transport;
            const isTransportSerialField = sheetId === "transport" && index === transportIndexes?.serial;
            const isTransportStatusField = sheetId === "transport" && index === transportIndexes?.status;
            const isPurchaseDateField = sheetId === "material_purchase" && index === purchaseIndexes?.date;
            const isPurchaseMaterialField = sheetId === "material_purchase" && index === purchaseIndexes?.material;
            const isPurchaseCategoryField = sheetId === "material_purchase" && index === purchaseIndexes?.category;
            const isPurchasePoNumberField = sheetId === "material_purchase" && index === purchaseIndexes?.poNumber;
            const isPurchaseDeliveryStatusField = sheetId === "material_purchase"
              && index === purchaseIndexes?.deliveryStatus;
            const isMaterialUsageDateField = sheetId === "material_usage"
              && index === materialUsageIndexes?.date;
            const isMaterialUsageMaterialField = sheetId === "material_usage"
              && index === materialUsageIndexes?.material;
            const isMaterialUsageCategoryField = sheetId === "material_usage"
              && index === materialUsageIndexes?.category;
            const isMaterialUsageUnitField = sheetId === "material_usage"
              && index === materialUsageIndexes?.unit;
            const isRawMaterialPriceField = sheetId === "rawmaterial_stock"
              && index === rawMaterialIndexes?.pricePerUnit;
            const isRawMaterialClosingStockField = sheetId === "rawmaterial_stock"
              && index === rawMaterialIndexes?.primaryClosingStock;
            const isRawMaterialValueField = sheetId === "rawmaterial_stock"
              && index === rawMaterialIndexes?.value;
            const isProductionDateField = sheetId === "production"
              && normalizedHeader(label) === "production date";
            const isUpdateDateField = ["sales", "production"].includes(sheetId)
              && normalizedHeader(label) === "update date";
            const isProductField = ["sales", "production"].includes(sheetId)
              && ["product", "product name"].includes(fieldName);
            const isCustomerField = sheetId === "sales" && ["customer", "customer name"].includes(fieldName);
            const isOldCreditCustomerField = sheetId === "old_credits"
              && index === oldCreditIndexes?.customer;
            const isOldCreditTotalField = sheetId === "old_credits"
              && index === oldCreditIndexes?.totalCredit;
            const isOldCreditReceivedField = sheetId === "old_credits"
              && index === oldCreditIndexes?.receivedAmount;
            const isOldCreditRemainingField = sheetId === "old_credits"
              && index === oldCreditIndexes?.remainingCredit;
            const isExpenseDateField = sheetId === "expenses"
              && ["date", "expense date"].includes(normalizedHeader(label));
            const isExpenseTypeField = sheetId === "expenses"
              && ["type", "expense type"].includes(normalizedHeader(label));
            const options = isProductField
              ? masterOptions?.products
              : isCustomerField || isOldCreditCustomerField
                ? masterOptions?.customers
                : isExpenseTypeField
                  ? masterOptions?.expenseTypes
                  : isPurchaseMaterialField
                    || isMaterialUsageMaterialField
                    ? rawMaterialOptions?.materials
                    : isPurchaseCategoryField
                      || isMaterialUsageCategoryField
                      ? rawMaterialOptions?.categoriesByMaterial.get(productKey(initialCells[
                        purchaseIndexes?.material ?? materialUsageIndexes?.material
                      ])) ?? rawMaterialOptions?.categories
                  : null;
            const required = String(header).includes("*") ? "required" : "";
            if (isMaterialUsageDateField) {
              return `
                <label class="row-field">
                  <span>${escapeHtml(label)}</span>
                  <input type="date" data-column="${index}" value="${escapeHtml(saleDateInputValue(rawCurrentValue))}" required />
                </label>`;
            }
            if (isPurchaseDateField) {
              return `
                <label class="row-field">
                  <span>${escapeHtml(label)}</span>
                  <input type="date" data-column="${index}" value="${escapeHtml(saleDateInputValue(rawCurrentValue))}" required />
                </label>`;
            }
            if (isPurchasePoNumberField) {
              return `
                <label class="row-field">
                  <span>${escapeHtml(label)}</span>
                  <input type="text" data-column="${index}" value="${escapeHtml(rawCurrentValue)}" readonly title="Generated automatically when the purchase details are complete" />
                </label>`;
            }
            if (isPurchaseDeliveryStatusField) {
              const status = rawCurrentValue || (existingRow ? "" : "Ordered");
              return `
                <label class="row-field">
                  <span>${escapeHtml(label)}</span>
                  <select data-column="${index}">
                    <option value="" ${status ? "" : "selected"}>Select delivery status</option>
                    ${PURCHASE_DELIVERY_STATUSES.map((option) =>
                      `<option value="${option}" ${option === status ? "selected" : ""}>${option}</option>`,
                    ).join("")}
                    ${status && !PURCHASE_DELIVERY_STATUSES.includes(status)
                      ? `<option value="${escapeHtml(status)}" selected>${escapeHtml(status)} (existing value)</option>`
                      : ""}
                  </select>
                </label>`;
            }
            if (isExpenseDateField) {
              return `
                <label class="row-field">
                  <span>${escapeHtml(label)}</span>
                  <input type="date" data-column="${index}" value="${escapeHtml(saleDateInputValue(rawCurrentValue))}" ${required} />
                </label>`;
            }
            if (isSaleDateField) {
              return `
                <label class="row-field">
                  <span>${escapeHtml(label)}</span>
                  <input type="date" data-column="${index}" value="${escapeHtml(saleDateInputValue(rawCurrentValue))}" ${required} />
                </label>`;
            }
            if (isProductionDateField) {
              return `
                <label class="row-field">
                  <span>${escapeHtml(label)}</span>
                  <input type="date" data-column="${index}" value="${escapeHtml(saleDateInputValue(rawCurrentValue))}" ${required} />
                </label>`;
            }
            if (isUpdateDateField) {
              return `
                <label class="row-field">
                  <span>${escapeHtml(label)}</span>
                  <input type="date" data-column="${index}" value="${escapeHtml(saleDateInputValue(rawCurrentValue))}" />
                </label>`;
            }
            if (isSaleIdField) {
              return `
                <label class="row-field">
                  <span>${escapeHtml(label)}</span>
                  <input type="text" data-column="${index}" value="${escapeHtml(rawCurrentValue)}" readonly title="Generated from Sale Date and Customer" />
                </label>`;
            }
            if (isSaleCalculatedField) {
              return `
                <label class="row-field">
                  <span>${escapeHtml(label)}</span>
                  <input type="text" data-column="${index}" value="${escapeHtml(rawCurrentValue)}" readonly title="${label === "Status" ? "Calculated from Remaining Amount" : "Calculated from the Sales amounts"}" />
                </label>`;
            }
            if (isOldCreditRemainingField) {
              return `
                <label class="row-field">
                  <span>${escapeHtml(label)}</span>
                  <input type="number" data-column="${index}" value="${escapeHtml(rawCurrentValue)}" step="any" readonly title="Calculated as Total Credit minus Received Amount" />
                </label>`;
            }
            if (isOldCreditTotalField || isOldCreditReceivedField) {
              return `
                <label class="row-field">
                  <span>${escapeHtml(label)}</span>
                  <input type="text" inputmode="decimal" data-column="${index}" value="${escapeHtml(rawCurrentValue)}" />
                </label>`;
            }
            if (isSaleTransportField) {
              const selectedTransport = saleTransportValue(rawCurrentValue);
              return `
                <label class="row-field">
                  <span>${escapeHtml(label)}</span>
                  <select data-column="${index}" required>
                    <option value="No" ${selectedTransport === "No" ? "selected" : ""}>No</option>
                    <option value="Yes" ${selectedTransport === "Yes" ? "selected" : ""}>Yes</option>
                  </select>
                </label>`;
            }
            if (isTransportStatusField) {
              return `
                <label class="row-field">
                  <span>${escapeHtml(label)}</span>
                  <input type="text" data-column="${index}" value="${escapeHtml(rawCurrentValue)}" readonly title="Calculated from Paid Amount and Transport Amount" />
                </label>`;
            }
            if (isTransportSerialField) {
              return `
                <label class="row-field">
                  <span>${escapeHtml(label)}</span>
                  <input type="number" data-column="${index}" value="${escapeHtml(rawCurrentValue)}" step="1" readonly title="Assigned automatically from the Transport row sequence" />
                </label>`;
            }
            if (isRawMaterialValueField) {
              return `
                <label class="row-field">
                  <span>${escapeHtml(label)}</span>
                  <input type="number" data-column="${index}" value="${escapeHtml(rawCurrentValue)}" step="any" readonly title="Calculated from Price per Unit × primary-unit Closing Stock" />
                </label>`;
            }
            if (isRawMaterialClosingStockField) {
              return `
                <label class="row-field">
                  <span>${escapeHtml(label)}</span>
                  <input type="number" data-column="${index}" value="${escapeHtml(rawCurrentValue)}" step="any" readonly title="Calculated from Opening Stock, delivered purchases, and material usage" />
                </label>`;
            }
            if (isRawMaterialPriceField) {
              return `
                <label class="row-field">
                  <span>${escapeHtml(label)}</span>
                  <input type="number" data-column="${index}" value="${escapeHtml(rawCurrentValue)}" min="0" step="any" title="Set directly in Raw Material Stock" />
                </label>`;
            }
            if (isMaterialUsageUnitField) {
              return `
                <label class="row-field">
                  <span>${escapeHtml(label)}</span>
                  <input type="text" data-column="${index}" value="${escapeHtml(rawCurrentValue)}" readonly title="Selected automatically from Raw Material Stock" />
                </label>`;
            }
            if (options) {
              const matchingOption = options.find((option) => productKey(option) === productKey(currentValue));
              const selectedValue = matchingOption ?? currentValue;
              const hasUnlistedValue = currentValue && !matchingOption;
              const isPurchaseChoice = isPurchaseMaterialField || isPurchaseCategoryField
                || isMaterialUsageMaterialField || isMaterialUsageCategoryField;
              const legacyLabel = isPurchaseChoice
                ? `${currentValue} (not in Raw Material Stock)`
                : `${currentValue} (not in master)`;
              return `
                <label class="row-field">
                  <span>${escapeHtml(label)}</span>
                  <select data-column="${index}" ${isPurchaseMaterialField || isMaterialUsageMaterialField || isOldCreditCustomerField ? "required" : required}>
                    <option value="">Select ${isPurchaseMaterialField || isMaterialUsageMaterialField ? "material" : isPurchaseCategoryField || isMaterialUsageCategoryField ? "category" : isProductField ? "product" : isCustomerField || isOldCreditCustomerField ? "customer" : "expense type"}</option>
                    ${options.map((option) => `<option value="${escapeHtml(option)}" ${option === selectedValue ? "selected" : ""}>${escapeHtml(option)}</option>`).join("")}
                    ${hasUnlistedValue ? `<option value="${escapeHtml(currentValue)}" selected>${escapeHtml(legacyLabel)}</option>` : ""}
                  </select>
                </label>`;
            }
            const readOnly = sheetId === "product_master"
              && ["closing stock", "present stock"].includes(normalizedHeader(label))
              ? 'readonly title="Calculated from Current Stock, Sales, and Production"'
              : sheetId === "product_master" && normalizedHeader(label) === "value"
              ? 'readonly title="Calculated from Price per case × Closing Stock"'
              : "";
            return `
              <label class="row-field">
                <span>${escapeHtml(label)}</span>
                <input type="text" data-column="${index}" value="${escapeHtml(rawCurrentValue)}" ${required} ${readOnly} />
              </label>`;
          }).join("")}
        </div>
        <footer class="import-dialog-actions">
          <span>${headers.length} fields</span>
          <div><button class="button button-secondary" type="button" data-cancel>Cancel</button><button class="button button-primary" type="submit">Save entry</button></div>
        </footer>
      </form>
    </section>`;
  document.body.append(backdrop);

  const form = backdrop.querySelector("#row-editor-form");
  const salesPrerequisiteAlert = form.querySelector("#sales-prerequisite-alert");
  const close = () => {
    document.removeEventListener("keydown", handleKey);
    backdrop.remove();
  };
  const handleKey = (event) => {
    if (event.key === "Escape") close();
  };
  document.addEventListener("keydown", handleKey);
  backdrop.querySelector("[data-cancel]").addEventListener("click", close);
  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop) close();
  });
  const showSalesPrerequisiteAlert = (prerequisite, error = "") => {
    if (!salesPrerequisiteAlert) return;
    const missingLabels = [
      prerequisite?.missing.production ? "Production" : "",
      prerequisite?.missing.materialUsage ? "Material Usage" : "",
    ].filter(Boolean);
    salesPrerequisiteAlert.hidden = false;
    salesPrerequisiteAlert.innerHTML = error
      ? `<p>Could not verify the previous day’s Production and Material Usage records: ${escapeHtml(error)}</p>`
      : `<p>Yesterday’s ${missingLabels.join(" and ")} ${missingLabels.length === 1 ? "has" : "have"} not been entered for ${escapeHtml(prerequisite.date)}. Please add them before entering sales for this date.</p>
        <button class="button button-secondary" type="button" data-create-sales-prerequisites>Create missing zero-quantity records</button>`;
    const createButton = salesPrerequisiteAlert.querySelector("[data-create-sales-prerequisites]");
    createButton?.addEventListener("click", async () => {
      const saveButton = form.querySelector('[type="submit"]');
      createButton.disabled = true;
      saveButton.disabled = true;
      saveButton.textContent = "Creating zero records…";
      try {
        const saleDate = form.querySelector(`[data-column="${saleIndexes.saleDate}"]`).value;
        await createMissingSalesPrerequisites(saleDate);
        if (!form.isConnected) return;
        salesPrerequisiteAlert.hidden = true;
        saveButton.disabled = false;
        saveButton.textContent = "Save entry";
        form.requestSubmit();
      } catch (createError) {
        if (form.isConnected) {
          saveButton.disabled = false;
          saveButton.textContent = "Save entry";
          showSalesPrerequisiteAlert(null, createError.message);
        }
      } finally {
        if (createButton.isConnected) createButton.disabled = false;
      }
    });
  };
  if (saleIndexes?.saleDate >= 0 && salesPrerequisiteAlert) {
    const saleDateField = form.querySelector(`[data-column="${saleIndexes.saleDate}"]`);
    saleDateField.addEventListener("input", () => { salesPrerequisiteAlert.hidden = true; });
    saleDateField.addEventListener("change", () => { salesPrerequisiteAlert.hidden = true; });
  }
  if (purchaseIndexes || materialUsageIndexes) {
    const materialIndex = purchaseIndexes?.material ?? materialUsageIndexes?.material;
    const categoryIndex = purchaseIndexes?.category ?? materialUsageIndexes?.category;
    const materialField = form.querySelector(`[data-column="${materialIndex}"]`);
    const categoryField = form.querySelector(`[data-column="${categoryIndex}"]`);
    const unitField = materialUsageIndexes
      ? form.querySelector(`[data-column="${materialUsageIndexes.unit}"]`)
      : null;
    const refreshMaterialUsageUnit = () => {
      if (!unitField) return;
      unitField.value = rawMaterialUnit(rawMaterialOptions, materialField.value, categoryField.value);
    };
    const refreshPurchaseCategories = (preserveCurrent = false) => {
      const selectedMaterial = materialField.value;
      const categories = selectedMaterial
        ? rawMaterialOptions.categoriesByMaterial.get(productKey(selectedMaterial)) ?? []
        : rawMaterialOptions.categories;
      const currentCategory = preserveCurrent ? categoryField.value : "";
      categoryField.innerHTML = `<option value="">Select category</option>${categories.map((category) =>
        `<option value="${escapeHtml(category)}">${escapeHtml(category)}</option>`,
      ).join("")}`;
      if (currentCategory && !categories.some((category) => productKey(category) === productKey(currentCategory))) {
        categoryField.insertAdjacentHTML("beforeend", `<option value="${escapeHtml(currentCategory)}" selected>${escapeHtml(currentCategory)} (not in Raw Material Stock)</option>`);
      } else if (currentCategory) {
        categoryField.value = categories.find((category) => productKey(category) === productKey(currentCategory)) ?? "";
      }
      refreshMaterialUsageUnit();
    };
    materialField.addEventListener("change", () => refreshPurchaseCategories());
    categoryField.addEventListener("change", refreshMaterialUsageUnit);
    refreshPurchaseCategories(true);
  }
  if (saleIndexes && saleIndexes.saleDate >= 0 && saleIndexes.saleId >= 0 && saleIndexes.customer >= 0) {
    const saleDateField = form.querySelector(`[data-column="${saleIndexes.saleDate}"]`);
    const saleIdField = form.querySelector(`[data-column="${saleIndexes.saleId}"]`);
    const customerField = form.querySelector(`[data-column="${saleIndexes.customer}"]`);
    const refreshSaleId = () => {
      saleIdField.value = generateSaleId(saleDateField.value, customerField.value);
    };
    saleDateField.addEventListener("input", refreshSaleId);
    saleDateField.addEventListener("change", refreshSaleId);
    customerField.addEventListener("change", refreshSaleId);
    refreshSaleId();
  }
  if (saleIndexes && [
    saleIndexes.quantity,
    saleIndexes.pricePerCase,
    saleIndexes.total,
    saleIndexes.cash,
    saleIndexes.online,
    saleIndexes.paidAmount,
    saleIndexes.remainingAmount,
  ].every((index) => index >= 0)) {
    const refreshSaleAmounts = () => {
      const amounts = calculateSaleAmounts(
        form.querySelector(`[data-column="${saleIndexes.quantity}"]`).value,
        form.querySelector(`[data-column="${saleIndexes.pricePerCase}"]`).value,
        form.querySelector(`[data-column="${saleIndexes.cash}"]`).value,
        form.querySelector(`[data-column="${saleIndexes.online}"]`).value,
      );
      form.querySelector(`[data-column="${saleIndexes.total}"]`).value = String(amounts.total);
      form.querySelector(`[data-column="${saleIndexes.paidAmount}"]`).value = String(amounts.paidAmount);
      form.querySelector(`[data-column="${saleIndexes.remainingAmount}"]`).value = String(amounts.remainingAmount);
      if (saleIndexes.status >= 0) {
        form.querySelector(`[data-column="${saleIndexes.status}"]`).value = saleStatusForRemainingAmount(amounts.remainingAmount);
      }
    };
    [saleIndexes.quantity, saleIndexes.pricePerCase, saleIndexes.cash, saleIndexes.online].forEach((index) => {
      const field = form.querySelector(`[data-column="${index}"]`);
      field.addEventListener("input", refreshSaleAmounts);
      field.addEventListener("change", refreshSaleAmounts);
    });
    refreshSaleAmounts();
  }
  if (transportIndexes && [
    transportIndexes.amount,
    transportIndexes.paidAmount,
    transportIndexes.status,
  ].every((index) => index >= 0)) {
    const refreshTransportStatus = () => {
      form.querySelector(`[data-column="${transportIndexes.status}"]`).value = calculateTransportStatus(
        form.querySelector(`[data-column="${transportIndexes.amount}"]`).value,
        form.querySelector(`[data-column="${transportIndexes.paidAmount}"]`).value,
      );
    };
    [transportIndexes.amount, transportIndexes.paidAmount].forEach((index) => {
      const field = form.querySelector(`[data-column="${index}"]`);
      field.addEventListener("input", refreshTransportStatus);
      field.addEventListener("change", refreshTransportStatus);
    });
    refreshTransportStatus();
  }
  if (rawMaterialIndexes && [
    rawMaterialIndexes.primaryClosingStock,
    rawMaterialIndexes.pricePerUnit,
    rawMaterialIndexes.value,
  ].every((index) => index >= 0)) {
    const refreshRawMaterialValue = () => {
      const price = form.querySelector(`[data-column="${rawMaterialIndexes.pricePerUnit}"]`).value;
      const closingStock = form.querySelector(`[data-column="${rawMaterialIndexes.primaryClosingStock}"]`).value;
      form.querySelector(`[data-column="${rawMaterialIndexes.value}"]`).value = String(
        calculateRawMaterialValue(price, closingStock),
      );
    };
    const priceField = form.querySelector(`[data-column="${rawMaterialIndexes.pricePerUnit}"]`);
    const closingStockField = form.querySelector(`[data-column="${rawMaterialIndexes.primaryClosingStock}"]`);
    priceField.addEventListener("input", refreshRawMaterialValue);
    priceField.addEventListener("change", refreshRawMaterialValue);
    refreshRawMaterialValue();
    closingStockField.addEventListener("input", refreshRawMaterialValue);
    closingStockField.addEventListener("change", refreshRawMaterialValue);
  }
  if (oldCreditIndexes) {
    const totalCreditField = form.querySelector(`[data-column="${oldCreditIndexes.totalCredit}"]`);
    const receivedAmountField = form.querySelector(`[data-column="${oldCreditIndexes.receivedAmount}"]`);
    const remainingCreditField = form.querySelector(`[data-column="${oldCreditIndexes.remainingCredit}"]`);
    const refreshRemainingCredit = () => {
      const cells = headers.map((_, index) => form.querySelector(`[data-column="${index}"]`).value);
      try {
        remainingCreditField.value = String(
          withCalculatedRemainingCredit(cells, oldCreditIndexes)[oldCreditIndexes.remainingCredit],
        );
        remainingCreditField.title = "Calculated as Total Credit minus Received Amount";
      } catch (error) {
        remainingCreditField.value = "";
        remainingCreditField.title = error.message;
      }
    };
    [totalCreditField, receivedAmountField].forEach((field) => {
      field.addEventListener("input", refreshRemainingCredit);
      field.addEventListener("change", refreshRemainingCredit);
    });
    refreshRemainingCredit();
  }
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const saveButton = form.querySelector('[type="submit"]');
    let cells = headers.map((_, index) => form.querySelector(`[data-column="${index}"]`).value);
    if (materialUsageIndexes) {
      cells[materialUsageIndexes.material] = normalizeRawMaterialName(cells[materialUsageIndexes.material]);
    }
        if (state.sheetId === "product_master") {
          const closingStockIndex = findColumn(headers, ["closing stock", "present stock"]);
          const pricePerCaseIndex = findColumn(headers, ["price per case"]);
          const valueIndex = findColumn(headers, ["value"]);
          if ([closingStockIndex, pricePerCaseIndex, valueIndex].every((index) => index >= 0)) {
            cells[valueIndex] = calculateProductValue(
              cells[pricePerCaseIndex],
              cells[closingStockIndex],
            );
          }
        }
    if (transportIndexes) cells = withCalculatedTransportStatus(cells, transportIndexes);
    if (rawMaterialIndexes) cells = withCalculatedRawMaterialValue(cells, rawMaterialIndexes);
    const previousSaleId = existingRow && saleIndexes?.saleId >= 0
      ? String(existingRow.cells?.[saleIndexes.saleId] ?? "")
      : "";
    if (saleIndexes && saleIndexes.saleDate >= 0 && saleIndexes.saleId >= 0 && saleIndexes.customer >= 0) {
      cells[saleIndexes.saleId] = generateSaleId(cells[saleIndexes.saleDate], cells[saleIndexes.customer]);
    }
    if (saleIndexes) cells = withCalculatedSaleAmounts(cells, saleIndexes);
    const recordDate = registerRecordDate(headers, cells);
    if (isRegisterRowFrozen({
      isOwner: state.isOwner,
      freezeDate: currentFreezeDate(sheetId),
      recordDate,
    })) {
      showToast(`This register is frozen through ${currentFreezeDate(sheetId)}. This record date cannot be added or changed.`, true);
      return;
    }
    if (sheetId === "sales" && !existingRow && saleIndexes?.saleDate >= 0) {
      saveButton.disabled = true;
      saveButton.textContent = "Checking previous day…";
      try {
        const prerequisite = await loadSalesPrerequisites(cells[saleIndexes.saleDate]);
        if (prerequisite.missing.production || prerequisite.missing.materialUsage) {
          showSalesPrerequisiteAlert(prerequisite);
          saveButton.disabled = false;
          saveButton.textContent = "Save entry";
          return;
        }
      } catch (error) {
        showSalesPrerequisiteAlert(null, error.message);
        saveButton.disabled = false;
        saveButton.textContent = "Save entry";
        return;
      }
    }
    saveButton.disabled = true;
    saveButton.textContent = "Saving…";
    let entrySaved = false;
    let savedRowId = existingRow?.id ?? "";
    try {
      if (oldCreditIndexes) {
        const customers = await fetchCustomerMasterOptions();
        validateOldCreditsCustomer(cells[oldCreditIndexes.customer], customers);
        cells = withCalculatedRemainingCredit(cells, oldCreditIndexes);
      }
      const row = {
        cells,
        order: existingRow?.order ?? nextRowOrder(),
        recordDate,
        updatedAt: new Date().toISOString(),
      };
      if (state.sheetId === "sales" && saleIndexes?.saleId >= 0) {
        row.saleId = String(cells[saleIndexes.saleId] ?? "").trim();
        const lockSnapshot = row.saleId
          ? await getDoc(doc(db, "invoice_locks", row.saleId))
          : null;
        row.invoiceLocked = lockSnapshot?.exists() === true;
      }
      if (existingRow) {
        await setDoc(doc(db, "sheets", state.sheetId, "rows", existingRow.id), row, { merge: true });
        entrySaved = true;
        if (state.sheetId === "material_purchase") await syncPurchaseRow(existingRow.id, cells);
      } else {
        const created = await addDoc(collection(db, "sheets", state.sheetId, "rows"), row);
        savedRowId = created.id;
        entrySaved = true;
        if (state.sheetId === "material_purchase") await syncPurchaseRow(created.id, cells);
      }
      if (state.sheetId === "sales") {
        await syncSalesTransportRows([previousSaleId, cells[saleIndexes.saleId]]);
      }
      if (state.sheetId === "transport") {
        await syncTransportExpense(savedRowId, cells);
        await renumberTransportRows();
      }
      if (["rawmaterial_stock", "material_purchase", "material_usage"].includes(state.sheetId)) {
        await reconcileRawMaterialStock();
      }
      close();
      showToast(existingRow ? "Entry updated." : "Entry added.");
    } catch (error) {
      saveButton.disabled = false;
      saveButton.textContent = "Save entry";
      showToast(entrySaved
        ? `Entry saved, but the related register could not be updated: ${error.message}`
        : `Could not save entry: ${error.message}`, true);
    }
  });
}

async function deleteRow(rowId) {
  if (state.sheetId === "Satistics") {
    showToast("Statistics rows are calculated from the business registers and cannot be deleted.");
    return;
  }
  if (state.sheetId === "product_master" && rowId === state.pinnedProductRowId) {
    showToast("The fixed final product row cannot be deleted.", true);
    return;
  }
  const deletedRow = state.rows.find((row) => row.id === rowId);
  if (state.sheetId === "sales" && deletedRow?.invoiceLocked === true && !state.isOwner) {
    showToast("This sale has an issued invoice and can only be deleted by the owner.", true);
    return;
  }
  if (deletedRow) {
    const recordDate = String(deletedRow.recordDate ?? "") || registerRecordDate(state.headers, deletedRow.cells ?? []);
    if (isRegisterRowFrozen({
      isOwner: state.isOwner,
      freezeDate: currentFreezeDate(state.sheetId),
      recordDate,
    })) {
      showToast(`This register is frozen through ${currentFreezeDate(state.sheetId)}. Delete is not allowed.`, true);
      return;
    }
  }
  if (state.sheetId === "expenses" && (deletedRow?.sourceTransportId || deletedRow?.sourceTransportLoadingId)) {
    showToast("This expense is linked to a Transport entry. Update its payment or loading charge in the Transport register.");
    return;
  }
  if (state.sheetId === "expenses" && deletedRow?.sourcePayrollId) {
    showToast("This expense is linked to a Staff payroll record. Update its payments in Staff & Attendance.");
    return;
  }
  if (!window.confirm("Delete this row? This change cannot be undone.")) return;
  const deletedSaleId = state.sheetId === "sales" && deletedRow
    ? String(deletedRow.cells?.[salesColumnIndices(state.headers).saleId] ?? "")
    : "";
  let rowDeleted = false;
  try {
    await deleteDoc(doc(db, "sheets", state.sheetId, "rows", rowId));
    rowDeleted = true;
    if (state.sheetId === "sales" && deletedSaleId) await syncSalesTransportRows([deletedSaleId]);
    if (state.sheetId === "transport") {
      await deleteTransportExpense(rowId);
      await renumberTransportRows();
    }
    if (state.sheetId === "material_purchase") await reconcilePurchaseExpenses();
    if (["rawmaterial_stock", "material_purchase", "material_usage"].includes(state.sheetId)) {
      await reconcileRawMaterialStock();
    }
    showToast("Row deleted.");
  } catch (error) {
    showToast(rowDeleted
      ? `Row deleted, but the related register could not be updated: ${error.message}`
      : `Could not delete row: ${error.message}`, true);
  }
}

async function syncPurchaseRow(rowId, initialCells) {
  const headers = await fetchHeaders("material_purchase");
  const indexes = {
    date: purchaseColumnIndex(headers, ["date"]),
    material: purchaseColumnIndex(headers, ["material"]),
    category: purchaseColumnIndex(headers, ["category"]),
    supplier: purchaseColumnIndex(headers, ["supplier", "vendor"]),
    poValue: purchaseColumnIndex(headers, ["po_value", "po value", "purchase value"]),
    paid: purchaseColumnIndex(headers, ["paid_amount", "paid amount", "paid"]),
    poNumber: purchaseColumnIndex(headers, ["po_number", "po number", "purchase order"]),
  };
  if (Object.values(indexes).some((index) => index < 0)) return;
  const cells = [...initialCells];
  const supplier = String(cells[indexes.supplier] ?? "").trim();
  const poValue = Number(cells[indexes.poValue]) || 0;
  let purchaseId = String(cells[indexes.poNumber] ?? "").trim();
  const date = cells[indexes.date];
  if (!purchaseId && date && cells[indexes.material] && cells[indexes.category] && supplier && poValue > 0) {
    const purchases = await fetchRows("material_purchase");
    const used = new Set(purchases.map((row) => String(row.cells?.[indexes.poNumber] ?? "").trim()));
    purchaseId = generatePurchaseOrderNumber({
      supplier,
      material: cells[indexes.material],
      category: cells[indexes.category],
      date,
      usedIds: used,
    });
    if (!purchaseId) return;
    cells[indexes.poNumber] = purchaseId;
    await setDoc(doc(db, "sheets", "material_purchase", "rows", rowId), {
      cells, order: purchases.find((row) => row.id === rowId)?.order ?? 0, updatedAt: new Date().toISOString(),
    });
  }
  if (!purchaseId) return;
  const expenseHeaders = await fetchHeaders("expenses");
  const expenseIndexes = {
    date: purchaseColumnIndex(expenseHeaders, ["date"]),
    type: purchaseColumnIndex(expenseHeaders, ["type"]),
    subtype: purchaseColumnIndex(expenseHeaders, ["subtype"]),
    vendor: purchaseColumnIndex(expenseHeaders, ["vendor"]),
    amount: purchaseColumnIndex(expenseHeaders, ["amount"]),
    remarks: purchaseColumnIndex(expenseHeaders, ["remarks"]),
    updated: purchaseColumnIndex(expenseHeaders, ["update_date", "update date"]),
  };
  if (Object.values(expenseIndexes).some((index) => index < 0)) return;
  const expenseSnapshot = await getDocs(collection(db, "sheets", "expenses", "rows"));
  const remark = `Purchase order ${purchaseId}`;
  const match = expenseSnapshot.docs.find((item) => item.data().cells?.[expenseIndexes.remarks] === remark);
  const amount = purchaseExpenseAmount(cells[indexes.paid]);
  const expenseCells = expenseHeaders.map(() => "");
  expenseCells[expenseIndexes.date] = cells[indexes.date] ?? "";
  expenseCells[expenseIndexes.type] = "raw_material";
  expenseCells[expenseIndexes.subtype] = cells[indexes.material] ?? "";
  expenseCells[expenseIndexes.vendor] = supplier;
  expenseCells[expenseIndexes.amount] = amount;
  expenseCells[expenseIndexes.remarks] = remark;
  const previousCells = match?.data().cells ?? [];
  const expenseChanged = !match || expenseCells.some((value, index) =>
    index !== expenseIndexes.updated && String(value ?? "") !== String(previousCells[index] ?? ""),
  );
  if (!expenseChanged) return;
  if (expenseIndexes.updated >= 0) expenseCells[expenseIndexes.updated] = new Date().toISOString();
  const expenseRow = {
    cells: expenseCells,
    order: match?.data().order ?? Date.now(),
    updatedAt: new Date().toISOString(),
  };
  if (match) await setDoc(match.ref, expenseRow);
  else await addDoc(collection(db, "sheets", "expenses", "rows"), expenseRow);
}

async function reconcilePurchaseExpenses() {
  const purchaseHeaders = await fetchHeaders("material_purchase");
  const poIndex = purchaseColumnIndex(purchaseHeaders, ["po_number", "po number", "purchase order"]);
  const expenseHeaders = await fetchHeaders("expenses");
  const remarksIndex = purchaseColumnIndex(expenseHeaders, ["remarks"]);
  if (poIndex < 0 || remarksIndex < 0) return;
  let purchases = await fetchRows("material_purchase");
  for (const purchase of purchases) await syncPurchaseRow(purchase.id, purchase.cells ?? []);
  purchases = await fetchRows("material_purchase");
  const expenses = await getDocs(collection(db, "sheets", "expenses", "rows"));
  const live = new Set(purchases.map((row) => String(row.cells?.[poIndex] ?? "").trim()).filter(Boolean));
  const removals = expenses.docs.filter((item) => {
    const match = /^Purchase order (.+)$/.exec(String(item.data().cells?.[remarksIndex] ?? ""));
    return match && !live.has(match[1]);
  });
  for (let index = 0; index < removals.length; index += 400) {
    const batch = writeBatch(db);
    removals.slice(index, index + 400).forEach((item) => batch.delete(item.ref));
    await batch.commit();
  }
}

function cellText(value) {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
  }
  if (typeof value === "object") {
    if ("result" in value) return cellText(value.result);
    if ("richText" in value) return value.richText.map((item) => item.text ?? "").join("");
    if ("text" in value) return String(value.text ?? "");
    if ("hyperlink" in value) return String(value.text ?? value.hyperlink);
    return "";
  }
  return String(value);
}

function parseSheet(name, sourceMatrix) {
  const matrix = sourceMatrix.map((row) => row.map(cellText));
  const headerIndex = matrix.findIndex((row) => row.some((value) => String(value).trim() !== ""));
  if (headerIndex < 0) return { id: slugify(name), name, headers: [], rows: [] };
  const sourceHeaders = matrix[headerIndex];
  const width = Math.max(sourceHeaders.length, ...matrix.slice(headerIndex + 1).map((row) => row.length), 0);
  const headers = Array.from({ length: width }, (_, index) =>
    String(sourceHeaders[index] ?? "").trim() || `Column ${index + 1}`,
  );
  const rows = matrix.slice(headerIndex + 1)
    .filter((row) => row.some((value) => String(value).trim() !== ""))
    .map((row) => Array.from({ length: width }, (_, index) => String(row[index] ?? "")));
  return { id: slugify(name), name, headers, rows };
}

function slugify(value) {
  return String(value).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "sheet";
}

function chooseImportSheets(sheets) {
  const defaultSheets = new Set(["customer_master", "product_master", "expensetype_master", "salary_attendance"]);
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.innerHTML = `
    <section class="import-dialog" role="dialog" aria-modal="true" aria-labelledby="import-title">
      <header class="import-dialog-heading">
        <p class="eyebrow">WORKBOOK IMPORT</p>
        <h2 id="import-title">Choose sheets to import</h2>
        <p>Each included tab gets a register page. Only selected sheets send row data to Firestore; customer, product, and expense type data are preselected. Select Material Costing when updating its prices.</p>
      </header>
      <div class="import-sheet-list">
        ${sheets.map((sheet) => `
          <label class="import-sheet-option">
            <input type="checkbox" data-sheet-id="${escapeHtml(sheet.id)}" ${defaultSheets.has(sheet.id) ? "checked" : ""} />
            <span><strong>${escapeHtml(sheet.name)}</strong><small>${sheet.rows.length.toLocaleString("en-IN")} rows</small></span>
          </label>
        `).join("")}
      </div>
      <label class="replace-option"><input id="replace-selected" type="checkbox" /><span><strong>Replace selected sheet data</strong><small>Existing rows in selected sheets will be deleted first.</small></span></label>
      <footer class="import-dialog-actions">
        <span id="import-selection-count"></span>
        <div><button class="button button-secondary" data-cancel>Cancel</button><button class="button button-primary" data-import>Import selected</button></div>
      </footer>
    </section>`;
  document.body.append(backdrop);
  const checkboxes = [...backdrop.querySelectorAll("[data-sheet-id]")];
  const importButton = backdrop.querySelector("[data-import]");
  const count = backdrop.querySelector("#import-selection-count");
  const updateCount = () => {
    const selected = checkboxes.filter((input) => input.checked).length;
    count.textContent = `${selected} of ${sheets.length} selected`;
    importButton.disabled = selected === 0;
  };
  updateCount();
  checkboxes.forEach((input) => input.addEventListener("change", updateCount));
  return new Promise((resolve) => {
    const finish = (result) => {
      document.removeEventListener("keydown", handleKey);
      backdrop.remove();
      resolve(result);
    };
    const handleKey = (event) => {
      if (event.key === "Escape") finish(null);
    };
    document.addEventListener("keydown", handleKey);
    backdrop.querySelector("[data-cancel]").addEventListener("click", () => finish(null));
    importButton.addEventListener("click", () => finish({
      ids: checkboxes.filter((input) => input.checked).map((input) => input.dataset.sheetId),
      replace: backdrop.querySelector("#replace-selected").checked,
    }));
    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) finish(null);
    });
  });
}

async function importWorkbook(event) {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  const importButton = document.querySelector("#import-button");
  try {
    if (importButton) {
      importButton.disabled = true;
      importButton.innerHTML = "Reading workbook…";
    }
    const { default: readExcelFile } = await import("read-excel-file/browser");
    const sheets = (await readExcelFile(file)).map(({ sheet, data }) => parseSheet(sheet, data));
    const populated = sheets.filter((sheet) =>
      sheet.headers.length && !REMOVED_SHEET_IDS.has(sheet.id),
    );
    if (!populated.length) throw new Error("No importable sheets were found in this workbook.");
    const selection = await chooseImportSheets(populated);
    if (!selection) return;
    const selectedIds = new Set(selection.ids);
    const selectedSheets = populated.filter((sheet) => selectedIds.has(sheet.id));
    if (!selection.replace) {
      for (const sheet of selectedSheets) {
        const existing = await getDoc(doc(db, "sheets", sheet.id));
        if (existing.exists()) {
          const currentHeaders = existing.data().headers ?? [];
          if (currentHeaders.length && JSON.stringify(currentHeaders) !== JSON.stringify(sheet.headers)) {
            throw new Error(`The columns in "${sheet.name}" differ from the existing register. Select replace to load the new layout safely.`);
          }
        }
      }
    }
    if (selection.replace) {
      for (const sheet of selectedSheets) {
        const sheetRef = doc(db, "sheets", sheet.id);
        const existing = await getDoc(sheetRef);
        if (!existing.exists()) continue;
        const rows = await getDocs(collection(db, "sheets", sheet.id, "rows"));
        for (let index = 0; index < rows.docs.length; index += 400) {
          const batch = writeBatch(db);
          rows.docs.slice(index, index + 400).forEach((row) => batch.delete(row.ref));
          await batch.commit();
        }
        await deleteDoc(sheetRef);
      }
    }
    for (const sheet of populated) {
      const sheetRef = doc(db, "sheets", sheet.id);
      const existing = await getDoc(sheetRef);
      const existingHeaders = existing.exists() ? existing.data().headers ?? [] : [];
      const canUpdateHeaders = !existing.exists()
        || !existingHeaders.length
        || selectedIds.has(sheet.id)
        || JSON.stringify(existingHeaders) === JSON.stringify(sheet.headers);
      if (canUpdateHeaders) {
        await setDoc(sheetRef, { name: sheet.name, headers: sheet.headers, updatedAt: new Date().toISOString() });
      }
    }
    let importedCount = 0;
    for (const sheet of selectedSheets) {
      const saleIdIndex = sheet.id === "sales" ? salesColumnIndices(sheet.headers).saleId : -1;
      for (let offset = 0; offset < sheet.rows.length; offset += 400) {
        const batch = writeBatch(db);
        const slice = sheet.rows.slice(offset, offset + 400);
        slice.forEach((cells, index) => {
          const rowRef = doc(collection(db, "sheets", sheet.id, "rows"));
          const row = { cells, order: offset + index, updatedAt: new Date().toISOString() };
          if (saleIdIndex >= 0) row.saleId = String(cells[saleIdIndex] ?? "").trim();
          batch.set(rowRef, row);
        });
        await batch.commit();
        importedCount += slice.length;
      }
    }
    const purchaseMeta = selectedSheets.find((sheet) => sheet.id === "material_purchase");
    if (purchaseMeta) {
      await ensureExpenseRegister();
      const purchases = await fetchRows("material_purchase");
      for (const purchase of purchases) await syncPurchaseRow(purchase.id, purchase.cells ?? []);
      await reconcilePurchaseExpenses();
    }
    if (selectedIds.has("rawmaterial_stock")) {
      await ensureRawMaterialStockSchema(await fetchHeaders("rawmaterial_stock"));
    }
    if (["rawmaterial_stock", "material_purchase", "material_usage"].some((id) => selectedIds.has(id))) {
      await reconcileRawMaterialStock();
    }
    await refreshNavigation();
    showToast(`Created ${populated.length} register pages; imported ${importedCount.toLocaleString("en-IN")} rows from ${selectedSheets.length} selected sheets.`);
    if (state.sheetId) await openSheet(state.sheetId);
    else await updateDashboard();
  } catch (error) {
    showToast(`Workbook import failed: ${error.message}`, true);
  } finally {
    if (importButton) {
      importButton.disabled = false;
      importButton.innerHTML = "<span>↑</span> Import workbook";
    }
  }
}

async function ensureExpenseRegister() {
  const reference = doc(db, "sheets", "expenses");
  if (!(await getDoc(reference)).exists()) {
    await setDoc(reference, { name: "expenses", headers: ["Expense Date *", "Type *", "Subtype", "Vendor", "Amount *", "Remarks", "Update_date"] });
  }
}

async function ensurePurchaseRegisterSchema(existingHeaders) {
  const headers = [...existingHeaders];
  const dateIndex = purchaseColumnIndex(headers, ["date"]);
  if (dateIndex < 0 || headers[dateIndex] === "Purchase Date") return headers;
  headers[dateIndex] = "Purchase Date";
  await setDoc(doc(db, "sheets", "material_purchase"), {
    headers,
    updatedAt: new Date().toISOString(),
  }, { merge: true });
  return headers;
}

async function ensureMaterialUsageSchema(existingHeaders) {
  const headers = [...existingHeaders];
  const dateIndex = purchaseColumnIndex(headers, ["usage_date", "usage date", "date"]);
  if (dateIndex >= 0 && normalizedHeader(headers[dateIndex]) !== "usage date") {
    headers[dateIndex] = "Usage Date";
  }
  let unitIndex = purchaseColumnIndex(headers, ["unit"]);
  if (unitIndex < 0) {
    unitIndex = headers.length;
    headers.push("Unit");
  }

  const [stockHeaders, stockRows, rows] = await Promise.all([
    fetchHeaders("rawmaterial_stock"),
    fetchRows("rawmaterial_stock"),
    getDocs(collection(db, "sheets", "material_usage", "rows")),
  ]);
  const stockOptions = rawMaterialStockOptions(stockHeaders, stockRows.map((row) => row.cells ?? []));
  const materialIndex = purchaseColumnIndex(headers, ["material"]);
  const categoryIndex = purchaseColumnIndex(headers, ["category"]);
  const changedRows = [];
  rows.docs.forEach((row) => {
    const oldCells = row.data().cells ?? [];
    const cells = [...oldCells];
    while (cells.length < headers.length) cells.push("");
    if (materialIndex >= 0 && categoryIndex >= 0) {
      cells[materialIndex] = normalizeRawMaterialName(cells[materialIndex]);
      const unit = rawMaterialUnit(stockOptions, cells[materialIndex], cells[categoryIndex]);
      if (unit && String(cells[unitIndex] ?? "").trim() !== unit) {
        cells[unitIndex] = unit;
      }
    }
    if (JSON.stringify(cells) !== JSON.stringify(oldCells)) {
      changedRows.push({ ref: row.ref, cells });
    }
  });

  const headersChanged = JSON.stringify(headers) !== JSON.stringify(existingHeaders);
  if (headersChanged || changedRows.length) {
    const updatedAt = new Date().toISOString();
    let metadataWritten = false;
    for (let offset = 0; offset < changedRows.length; offset += 400) {
      const batch = writeBatch(db);
      changedRows.slice(offset, offset + 400).forEach(({ ref, cells }) => {
        batch.update(ref, { cells, updatedAt });
      });
      if (headersChanged && !metadataWritten) {
        batch.set(doc(db, "sheets", "material_usage"), { headers, updatedAt }, { merge: true });
        metadataWritten = true;
      }
      await batch.commit();
    }
    if (headersChanged && !metadataWritten) {
      await setDoc(doc(db, "sheets", "material_usage"), { headers, updatedAt }, { merge: true });
    }
  }
  return headers;
}

async function ensureProductMasterClosingStockSchema(existingHeaders) {
  const migration = renameProductPresentStockHeader(existingHeaders);
  const headers = [...migration.headers];
  let changed = migration.changed;
  if (!headers.some((header) => normalizedHeader(header) === "value")) {
    const priceIndex = headers.findIndex((header) => normalizedHeader(header) === "pricepercase");
    headers.splice(priceIndex >= 0 ? priceIndex + 1 : headers.length, 0, "Value");
    changed = true;
  }
  if (!changed) return headers;
  await setDoc(doc(db, "sheets", "product_master"), {
    headers,
    updatedAt: new Date().toISOString(),
  }, { merge: true });
  return headers;
}

async function ensureOldCreditsSchema(existingHeaders) {
  const migration = normalizeOldCreditsHeaders(existingHeaders);
  const indexes = {
    totalCredit: findColumn(migration.headers, ["total credit"]),
    receivedAmount: findColumn(migration.headers, ["received amount"]),
    remainingCredit: findColumn(migration.headers, ["remaining credit"]),
  };
  const rowsSnapshot = await getDocs(collection(db, "sheets", "old_credits", "rows"));
  if (!existingHeaders.length && rowsSnapshot.size) {
    throw new Error("Old Credits has rows but no column headers; import its original headers before migrating it.");
  }
  const changedRows = [];
  rowsSnapshot.docs.forEach((row) => {
    const oldCells = row.data().cells ?? [];
    const cells = migration.sourceIndexes.map((sourceIndex) =>
      sourceIndex >= 0 ? oldCells[sourceIndex] ?? "" : "",
    );
    const calculatedCells = withCalculatedRemainingCredit(cells, indexes);
    if (JSON.stringify(calculatedCells) !== JSON.stringify(oldCells)) {
      changedRows.push({ ref: row.ref, cells: calculatedCells });
    }
  });
  if (!migration.changed && !changedRows.length) return migration.headers;

  for (let offset = 0; offset < changedRows.length; offset += 400) {
    const batch = writeBatch(db);
    const updatedAt = new Date().toISOString();
    const rows = changedRows.slice(offset, offset + 400);
    rows.forEach(({ ref, cells }) => batch.update(ref, { cells, updatedAt }));
    if (migration.changed && offset + rows.length === changedRows.length) {
      batch.set(doc(db, "sheets", "old_credits"), {
        headers: migration.headers,
        updatedAt,
      }, { merge: true });
    }
    await batch.commit();
  }
  if (migration.changed && !changedRows.length) {
    await setDoc(doc(db, "sheets", "old_credits"), {
      headers: migration.headers,
      updatedAt: new Date().toISOString(),
    }, { merge: true });
  }
  return migration.headers;
}

async function ensureExpenseRegisterSchema(existingHeaders) {
  const headers = [...existingHeaders];
  const initialized = headers.length === 0;
  if (initialized) {
    headers.push("Expense Date *", "Type *", "Subtype", "Vendor", "Amount *", "Remarks", "Update_date");
  }
  const dateIndex = headers.findIndex((header) =>
    ["date", "expense date"].includes(normalizedHeader(header)),
  );
  if (dateIndex < 0) throw new Error("The Expenses register is missing its date column.");
  const requiredMarker = String(headers[dateIndex]).includes("*") ? " *" : "";
  const nextDateHeader = `Expense Date${requiredMarker}`;
  if (headers[dateIndex] === nextDateHeader && !initialized) return headers;
  headers[dateIndex] = nextDateHeader;
  await setDoc(doc(db, "sheets", "expenses"), {
    name: "expenses",
    headers,
    updatedAt: new Date().toISOString(),
  }, { merge: true });
  return headers;
}

async function refreshNavigation() {
  if (!state.isOwner) return;
  document.querySelectorAll('.nav-link[data-sheet="salary_attendance"]').forEach((link) => link.remove());
  document.querySelectorAll('.nav-link[data-sheet="preform_utilization"]').forEach((link) => link.remove());
  const snapshot = await getDocs(collection(db, "sheets"));
  state.allSheetMeta = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
  const known = new Set([...WORKBOOK_SHEETS.map(([id]) => id), "salary_attendance"]);
  const nav = document.querySelector('.nav-list[aria-label="Operations"]');
  if (!nav) return;
  const existing = new Set([...nav.querySelectorAll("[data-sheet]")].map((link) => link.dataset.sheet));
  const extras = state.allSheetMeta.filter((item) =>
    !known.has(item.id)
      && !REMOVED_SHEET_IDS.has(item.id)
      && item.id !== "rawmaetrial_costing"
      && item.id !== "expensetype_master"
      && !existing.has(item.id),
  );
  if (extras.length) {
    nav.insertAdjacentHTML("beforeend", extras.map((sheet) => `<a class="nav-link" href="#/sheets/${encodeURIComponent(sheet.id)}" data-sheet="${escapeHtml(sheet.id)}"><span class="nav-icon">·</span><span class="nav-copy"><span class="nav-title">${escapeHtml(sheet.name)}</span><small class="nav-sheet-name">${escapeHtml(sheet.id)}</small></span></a>`).join(""));
    const route = /^#\/sheets\/(.+)$/.exec(window.location.hash);
    if (route && extras.some((sheet) => sheet.id === decodeURIComponent(route[1]))) navigateToSheet(decodeURIComponent(route[1]));
  }
}

function showToast(message, isError = false) {
  const toast = document.querySelector("#toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.toggle("toast-error", isError);
  toast.classList.add("visible");
  clearTimeout(showToast.timeout);
  showToast.timeout = setTimeout(() => toast.classList.remove("visible"), 3800);
}

if (!hasFirebaseConfig) {
  renderAuth();
} else {
  onAuthStateChanged(auth, async (user) => {
    stopUserAccessListener();
    state.user = user;
    if (!user) {
      stopSheetListener();
      stopProductStockSync();
      state.pinnedProductRowId = "";
      state.isOwner = false;
      state.allowedPages = [];
      state.passwordSetupComplete = false;
      renderAuth(state.authErrorMessage);
      state.authErrorMessage = "";
      return;
    }

    const isOwner = user.email?.trim().toLowerCase() === ownerEmail;
    if (!user.emailVerified && isOwner) {
      stopSheetListener();
      stopProductStockSync();
      renderVerification();
      return;
    }
    if (!user.emailVerified) {
      stopSheetListener();
      stopProductStockSync();
      renderVerification("Verify your email before signing in to the ERP.");
      return;
    }

    state.isOwner = isOwner;
    let accessRef = null;
    if (isOwner) {
      state.allowedPages = [];
      state.passwordSetupComplete = true;
    } else {
      try {
        if (!user.email) throw new Error("Your account does not have a verified email address.");
        accessRef = doc(db, "user_access", user.email.trim().toLowerCase());
        const accessSnapshot = await getDoc(accessRef);
        if (auth.currentUser?.uid !== user.uid) return;
        if (!accessSnapshot.exists() || accessSnapshot.data().status !== "active") {
          state.authErrorMessage = "This account has not been invited or its access has been removed.";
          await signOut(auth);
          return;
        }
        state.allowedPages = [...new Set(["home", ...(accessSnapshot.data().allowedPages ?? [])])];
        state.passwordSetupComplete = accessSnapshot.data().passwordSetupComplete === true;
      } catch (error) {
        state.authErrorMessage = `Could not verify your page access: ${error.message}`;
        await signOut(auth);
        return;
      }
    }

    if (!isOwner && !state.passwordSetupComplete) {
      renderPasswordSetup();
    } else {
      renderShell();
      await refreshNavigation();
      if (isOwner || state.allowedPages.includes("product_master")) startProductStockSync();
    }

    if (!isOwner) {
      state.userAccessUnsubscribe = onSnapshot(
        accessRef,
        async (snapshot) => {
          if (!snapshot.exists() || snapshot.data().status !== "active") {
            state.authErrorMessage = "Your ERP access has been removed.";
            await signOut(auth);
            return;
          }
          const updatedPages = [...new Set(["home", ...(snapshot.data().allowedPages ?? [])])];
          const passwordSetupComplete = snapshot.data().passwordSetupComplete === true;
          if (JSON.stringify(updatedPages) === JSON.stringify(state.allowedPages)
            && passwordSetupComplete === state.passwordSetupComplete) return;
          state.allowedPages = updatedPages;
          state.passwordSetupComplete = passwordSetupComplete;
          stopProductStockSync();
          if (!state.passwordSetupComplete) {
            renderPasswordSetup();
          } else {
            renderShell();
            if (state.allowedPages.includes("product_master")) startProductStockSync();
          }
        },
        (error) => showToast(`Could not monitor your page access: ${error.message}`, true),
      );
    }
  });
  if (isSignInWithEmailLink(auth, window.location.href)) void completeEmailLinkSignIn();
}
