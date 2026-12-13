/*
 * System test cases that add to the Chapter 8 set (thesis-test-cases.spec.mjs):
 * form validation, refused logins, access control, rejecting a receipt,
 * cancelling a booking, and the admin's FAQ, calendar, catalog and customer
 * tools, ending with logout for both roles.
 *
 * A second customer (Maria) is used so this file does not change anything
 * the Chapter 8 cases check: no custom pond or farm visit is booked, no
 * payment is verified, and every FAQ, closed date and package added here is
 * removed again. The two files can run in either order.
 *
 * Everything runs on the throwaway in-memory database (tests/e2e/start-server.mjs).
 * Logins are rate-limited (10 per 15 minutes): this file uses 4, the
 * Chapter 8 file 3.
 */
import { test, expect } from "@playwright/test";
import { ADMIN, POND_PACKAGE } from "./fixtures.mjs";

test.describe.configure({ mode: "serial" });

/** Made-up second customer, used only by this file. */
const MARIA = Object.freeze({
  firstName: "Maria",
  lastName: "Santos",
  email: "maria.e2e@example.com",
  phoneNumber: "09170000003",
  password: "Maria#Test2026",
  location: "Purok 3, Sample Village, Rosario, Cavite",
});

/** An FAQ added, changed and deleted by the admin in TC-ADM-16 to TC-ADM-18. */
const HOLIDAY_FAQ = Object.freeze({
  question: "Are you open on holidays?",
  keywords: "holiday, holidays, holiday visit",
  answer: "The farm is open on most holidays. Please check the visit calendar before you travel.",
  editedAnswer: "The farm is closed on Christmas and New Year's Day, and open on other holidays.",
  customerQuestion: "Can I visit during the holidays?",
});

/** A package added, hidden and deleted by the admin in TC-ADM-20. */
const EXTRA_PACKAGE = Object.freeze({
  name: "E2E Backyard Pond",
  price: "4500",
  layers: "2 layers",
  dimensions: "3 m × 3 m",
  inclusion: "Free starter water-test kit",
  description: "A temporary package added by the automated tests.",
});

const NO_ANSWER_START = "Sorry, I don't have enough information to answer that question.";
const UNRELATED_START = "I'm sorry, but I can only assist with inquiries related to BossGudo A.R.C. Aqua Farm";
const REJECTION_REASON = "Reference number not found in GCash history.";

// A valid 1×1 PNG, uploaded as the GCash receipt.
const RECEIPT_PNG = Buffer.from(
  "89504E470D0A1A0A0000000D49484452000000010000000108060000001F15C4890000000D4944415478DA63F8FFFF3F0005FE02FEA7D6A0A50000000049454E44AE426082",
  "hex",
);

const state = {
  /** Reference of Maria's package booking. */
  ref: "",
};

let customer; // Page for Maria.
let owner; // Page for the admin.

/*
 * The booking pages report form errors with browser alerts. Each alert is
 * closed and recorded; a test fails if one appears that it did not expect.
 */
const alerts = [];
function recordAlerts(page) {
  page.on("dialog", async (dialog) => {
    alerts.push(dialog.message());
    await dialog.dismiss();
  });
}

/** Waits for the next alert and checks its text. */
async function expectAlert(message) {
  await expect.poll(() => alerts.length).toBeGreaterThan(0);
  expect(alerts.splice(0)).toEqual([message]);
}

function summaryLine(scope, label) {
  return scope.locator(".summary-line", { hasText: label }).first();
}

function bookingRow(page, ref) {
  return page.locator("tr", { has: page.locator("strong", { hasText: ref }) });
}

async function openAdminTab(page, name) {
  await page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name }).click();
  await expect(page.locator("h1.admin-title")).toHaveText(name);
}

async function startServiceBooking(page) {
  await page.goto("/booking");
  await page.getByRole("button", { name: /Select Service/ }).click();
  await expect(page.getByRole("heading", { name: "Choose one service option" })).toBeVisible();
}

/** Sends a question in the chat assistant and returns the newest reply bubble's text. */
async function askAssistant(page, question) {
  await page.goto("/");
  await page.locator("#chatLaunch").click();
  const body = page.locator("#chatBody");
  await page.locator("#chatText").fill(question);
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(body).toContainText(question);
  await expect(page.getByRole("button", { name: "Send message" })).toBeEnabled();
  return body;
}

/** The admin's "Test the assistant" box on the Assistant FAQs page. */
async function testAssistant(page, question) {
  await page.locator("#faqTestInput").fill(question);
  await page.getByRole("button", { name: "Test", exact: true }).click();
  const result = page.locator("#faqTest");
  await expect(result).not.toContainText("Checking active FAQ answers");
  return result;
}

function faqCard(page, question) {
  return page.locator("article", { has: page.getByRole("heading", { name: question }) });
}

function adminPackageCard(page, name) {
  return page.locator(".pkg-card", { has: page.getByRole("heading", { name }) });
}

test.beforeAll(async ({ browser }) => {
  customer = await (await browser.newContext()).newPage();
  owner = await (await browser.newContext()).newPage();
  recordAlerts(customer);
  recordAlerts(owner);
});

test.afterEach(() => {
  expect(alerts.splice(0), "unexpected alert on the page").toEqual([]);
});

test.afterAll(async () => {
  await customer?.context().close();
  await owner?.context().close();
});

/* ----- Customer: account access ----- */

test("TC-CUS-13 Registration shows an error for each invalid field, then accepts valid details", async () => {
  await customer.goto("/register");
  const createAccount = customer.getByRole("button", { name: "Create account" });

  // Nothing filled in.
  await createAccount.click();
  await expect(customer.locator("#firstName-error")).toHaveText("Enter a first name of at most 80 characters.");
  await expect(customer.locator("#lastName-error")).toHaveText("Enter a last name of at most 80 characters.");

  // Invalid email, phone and password, and passwords that do not match.
  await customer.locator("#firstName").fill(MARIA.firstName);
  await customer.locator("#lastName").fill(MARIA.lastName);
  await customer.locator("#email").fill("maria@example");
  await customer.locator("#phoneNumber").fill("12345");
  await customer.locator("#password").fill("weakpass");
  await customer.locator("#confirmPassword").fill("different");
  await createAccount.click();
  await expect(customer.locator("#email-error")).toHaveText("Enter a valid email address.");
  await expect(customer.locator("#phoneNumber-error")).toHaveText("Enter a valid PH number starting with 09 or +63.");
  await expect(customer.locator("#password-error")).toHaveText(
    "Password must be at least 8 characters and include uppercase, lowercase, a number, and a symbol.",
  );
  await expect(customer.locator("#confirmPassword-error")).toHaveText("Passwords do not match.");
  await expect(customer).toHaveURL(/\/register$/);

  // Corrected details create the account.
  await customer.locator("#email").fill(MARIA.email);
  await customer.locator("#phoneNumber").fill(MARIA.phoneNumber);
  await customer.locator("#password").fill(MARIA.password);
  await customer.locator("#confirmPassword").fill(MARIA.password);
  await createAccount.click();
  await expect(customer).toHaveURL(/\/login$/);
  await expect(customer.locator("#toast")).toContainText("Account created. Please log in.");
});

test("TC-CUS-14 Registering with an email that is already used is refused", async () => {
  await customer.goto("/register");
  await customer.locator("#firstName").fill("Another");
  await customer.locator("#lastName").fill("Person");
  await customer.locator("#email").fill(MARIA.email);
  await customer.locator("#phoneNumber").fill("09170000004");
  await customer.locator("#password").fill(MARIA.password);
  await customer.locator("#confirmPassword").fill(MARIA.password);
  await customer.getByRole("button", { name: "Create account" }).click();

  await expect(customer.locator("#email-error")).toHaveText("An account with this email already exists.");
  await expect(customer).toHaveURL(/\/register$/);
});

test("TC-CUS-15 Login with empty or badly formed details shows an error", async () => {
  await customer.goto("/login");
  const logIn = customer.getByRole("button", { name: "Log in" });

  await logIn.click();
  await expect(customer.getByRole("alert")).toHaveText("Enter your email address and password.");

  await customer.locator("#email").fill("maria.example.com");
  await customer.locator("#password").fill(MARIA.password);
  await logIn.click();
  await expect(customer.getByRole("alert")).toHaveText("Enter a valid email address.");
  await expect(customer).toHaveURL(/\/login$/);
});

test("TC-CUS-16 A guest opening My Bookings must log in first, then returns to My Bookings", async () => {
  await customer.goto("/mybookings");
  await expect(customer).toHaveURL(/\/login\?next=%2Fmybookings$/);

  await customer.locator("#email").fill(MARIA.email);
  await customer.locator("#password").fill(MARIA.password);
  await customer.getByRole("button", { name: "Log in" }).click();

  await expect(customer).toHaveURL(/\/mybookings$/);
  await expect(customer.getByText("No service bookings yet.")).toBeVisible();
});

/* ----- Customer: booking ----- */

test("TC-CUS-17 The booking form refuses each missing step, then saves the booking with a reference", async () => {
  await startServiceBooking(customer);

  // No package chosen.
  await customer.getByRole("button", { name: /Continue to Date/ }).click();
  await expectAlert("Please select one service option before continuing.");

  await customer.locator(".pkg-card", { hasText: POND_PACKAGE.name }).click();
  await customer.getByRole("button", { name: /Continue to Date/ }).click();
  await expect(customer.getByText("Loading available dates…")).toHaveCount(0);
  await customer.locator(".cal-day.is-available").first().click();
  await customer.getByRole("button", { name: /Continue to Details/ }).click();

  // Name and phone come from the account; the service location is missing.
  await expect(customer.locator("#customerName")).toHaveValue(`${MARIA.firstName} ${MARIA.lastName}`);
  await customer.getByRole("button", { name: /Continue to Review/ }).click();
  await expectAlert("Please enter your name, contact number, and service location.");

  await customer.locator("#location").fill(MARIA.location);
  await customer.getByRole("button", { name: /Continue to Review/ }).click();

  // The no-refund policy is not accepted.
  await customer.getByRole("button", { name: /Continue to Payment/ }).click();
  await expectAlert("Please accept the no-refund policy to continue.");

  await customer.locator("#policyBox").check();
  await customer.getByRole("button", { name: /Continue to Payment/ }).click();
  const submit = customer.getByRole("button", { name: /Submit Booking and Receipt/ });

  // No GCash reference, then no receipt file.
  await submit.click();
  await expectAlert("Enter the GCash transaction reference number.");
  await customer.locator("#gcashReference").fill("E2E3000000001");
  await submit.click();
  await expectAlert("Please upload your GCash receipt or payment screenshot.");

  await customer.locator("#gcashProof").setInputFiles({
    name: "gcash-receipt.png",
    mimeType: "image/png",
    buffer: RECEIPT_PNG,
  });
  await submit.click();

  await expect(customer.getByRole("heading", { name: "Booking submitted" })).toBeVisible();
  state.ref = (await summaryLine(customer, "Reference number").locator("strong").innerText()).trim();
  expect(state.ref).toMatch(/^SB-\d{8}-[A-Z2-9]{6}$/);

  // The saved booking is read back on My Bookings after a fresh page load.
  await customer.goto("/mybookings");
  const card = customer.locator(".booking-card", { hasText: state.ref });
  await expect(card.getByText("Booking: Confirmed")).toBeVisible();
  await expect(card.getByText("Payment: Verification Pending")).toBeVisible();
});

test("TC-CUS-18 The chatbot says when it has no answer, or when a question is not about the farm", async () => {
  // About the farm, but no FAQ covers it.
  let body = await askAssistant(customer, "Can I pay with cryptocurrency coins?");
  await expect(body).toContainText(NO_ANSWER_START);
  await expect(body.getByRole("link", { name: /BossGudo team/ })).toBeVisible();

  // Not about the farm.
  body = await askAssistant(customer, "What is the capital of Japan?");
  await expect(body).toContainText(UNRELATED_START);
});

/* ----- Admin: access ----- */

test("TC-ADM-11 A guest cannot open the admin dashboard or the admin API", async () => {
  await owner.goto("/admin");
  await expect(owner).toHaveURL(/\/admin-login$/);
  await expect(owner.locator("h1.admin-title")).toHaveCount(0);

  const response = await owner.request.get("/api/admin/faqs");
  expect(response.status()).toBe(401);
});

test("TC-ADM-12 Admin login refuses empty details, a wrong password and a customer account", async () => {
  await owner.goto("/admin-login");
  const logIn = owner.getByRole("button", { name: "Log in" });

  await logIn.click();
  await expect(owner.getByRole("alert")).toHaveText("Enter your email address and password.");

  await owner.locator("#admin-email").fill(ADMIN.email);
  await owner.locator("#admin-password").fill("Wrong#Password1");
  await logIn.click();
  await expect(owner.getByRole("alert")).toHaveText("Invalid email or password.");

  // A customer's correct email and password do not open the admin side.
  await owner.locator("#admin-email").fill(MARIA.email);
  await owner.locator("#admin-password").fill(MARIA.password);
  await logIn.click();
  await expect(owner.getByRole("alert")).toHaveText("Invalid email or password.");
  await expect(owner).toHaveURL(/\/admin-login$/);
});

/* ----- Admin: bookings and payments ----- */

test("TC-ADM-13 The admin rejects a receipt; a reason is required", async () => {
  await owner.locator("#admin-email").fill(ADMIN.email);
  await owner.locator("#admin-password").fill(ADMIN.password);
  await owner.getByRole("button", { name: "Log in" }).click();
  await expect(owner).toHaveURL(/\/admin$/);

  await openAdminTab(owner, "Package Bookings");
  const row = bookingRow(owner, state.ref);
  // The details Maria entered are read back from the database.
  await expect(row).toContainText(`${MARIA.firstName} ${MARIA.lastName}`);
  await expect(row).toContainText(MARIA.location);
  await expect(row).toContainText("Verification Pending");

  await row.getByRole("button", { name: "Verify down payment" }).click();
  const dialog = owner.getByRole("dialog", { name: "Verify GCash payment" });
  await dialog.getByRole("button", { name: "Reject proof" }).click();
  await expect(dialog.locator("#formError")).toHaveText(
    "Enter a rejection reason (up to 500 characters). The customer will see it.",
  );

  await dialog.locator("#m_reason").fill(REJECTION_REASON);
  await dialog.getByRole("button", { name: "Reject proof" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(owner.locator("#toast")).toContainText("Proof rejected — customer notified. No money recorded.");
  await expect(row).toContainText("Rejected");
  await expect(row.locator('td[data-label="Next step"]')).toContainText("Waiting for corrected receipt");
});

test("TC-CUS-19 The customer sees why the receipt was rejected and can resubmit it", async () => {
  await customer.goto("/mybookings");
  const card = customer.locator(".booking-card", { hasText: state.ref });
  await expect(card.getByText("Payment: Rejected")).toBeVisible();
  await expect(card).toContainText(REJECTION_REASON);
  await expect(card.getByRole("button", { name: "Resubmit down payment receipt" })).toBeVisible();
});

test("TC-ADM-14 The admin cancels a booking after confirming", async () => {
  const row = bookingRow(owner, state.ref);
  await row.getByRole("button", { name: "Cancel", exact: true }).click();
  const confirm = owner.getByRole("alertdialog");
  await expect(confirm).toContainText(`Cancel booking ${state.ref}?`);
  await confirm.getByRole("button", { name: "Cancel booking" }).click();

  await expect(row.locator(".badge").first()).toHaveText("Cancelled");
  await expect(row.locator('td[data-label="Next step"]')).toHaveText("Closed");
});

test("TC-CUS-20 The customer sees that the booking was cancelled", async () => {
  await customer.reload();
  const card = customer.locator(".booking-card", { hasText: state.ref });
  await expect(card.getByText("Booking: Cancelled")).toBeVisible();
  await expect(card).toContainText("This booking was cancelled.");
  await expect(card.getByRole("button", { name: /Resubmit/ })).toHaveCount(0);
});

/* ----- Admin: customers ----- */

test("TC-ADM-15 The admin searches the customer list", async () => {
  await openAdminTab(owner, "Customers");
  const search = owner.getByRole("searchbox", { name: "Search customers" });

  await search.fill(MARIA.email);
  const rows = owner.locator("tbody tr");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(`${MARIA.firstName} ${MARIA.lastName}`);

  await search.fill("no-such-customer-e2e");
  await expect(owner.getByText("No customers match your search or filter.")).toBeVisible();
  await search.fill("");
});

/* ----- Admin: chatbot FAQs ----- */

test("TC-ADM-16 The admin adds an FAQ and the chatbot answers with it", async () => {
  await openAdminTab(owner, "Assistant FAQs");
  await owner.getByRole("button", { name: "Add FAQ" }).click();
  const form = owner.getByRole("dialog", { name: "Add FAQ" });

  // Saving an empty form is refused.
  await form.getByRole("button", { name: "Add FAQ" }).click();
  await expect(owner.locator("#toast")).toContainText("Question, keywords and answer are all required.");
  await expect(form).toBeVisible();

  await form.locator("#m_fq").fill(HOLIDAY_FAQ.question);
  await form.locator("#m_fa").fill(HOLIDAY_FAQ.answer);
  await form.locator("#m_fk").fill(HOLIDAY_FAQ.keywords);
  await form.getByRole("button", { name: "Add FAQ" }).click();
  await expect(form).toHaveCount(0);
  await expect(owner.locator("#toast")).toContainText("FAQ added. The assistant can use it right away.");

  const card = faqCard(owner, HOLIDAY_FAQ.question);
  await expect(card).toContainText("Active");
  await expect(card).toContainText(HOLIDAY_FAQ.answer);

  // The admin's test box and the customer's chat both return the new answer.
  const result = await testAssistant(owner, HOLIDAY_FAQ.customerQuestion);
  await expect(result).toContainText(`Matched FAQ: ${HOLIDAY_FAQ.question}`);
  await expect(result).toContainText(HOLIDAY_FAQ.answer);

  const chat = await askAssistant(customer, HOLIDAY_FAQ.customerQuestion);
  await expect(chat).toContainText(HOLIDAY_FAQ.answer);
});

test("TC-ADM-17 An edited FAQ is used right away; a deactivated FAQ is not used", async () => {
  const card = faqCard(owner, HOLIDAY_FAQ.question);
  await card.getByRole("button", { name: "Edit" }).click();
  const form = owner.getByRole("dialog", { name: "Edit FAQ" });
  await form.locator("#m_fa").fill(HOLIDAY_FAQ.editedAnswer);
  await form.getByRole("button", { name: "Save FAQ" }).click();
  await expect(form).toHaveCount(0);
  await expect(card).toContainText(HOLIDAY_FAQ.editedAnswer);

  const chat = await askAssistant(customer, HOLIDAY_FAQ.customerQuestion);
  await expect(chat).toContainText(HOLIDAY_FAQ.editedAnswer);

  await card.getByRole("button", { name: "Deactivate" }).click();
  await expect(owner.locator("#toast")).toContainText("FAQ deactivated. The assistant will no longer use it.");
  await expect(card).toContainText("Inactive");

  const result = await testAssistant(owner, HOLIDAY_FAQ.customerQuestion);
  await expect(result).toContainText("No active FAQ matched");
  const chatAfter = await askAssistant(customer, HOLIDAY_FAQ.customerQuestion);
  await expect(chatAfter).toContainText(NO_ANSWER_START);
  await expect(chatAfter).not.toContainText(HOLIDAY_FAQ.editedAnswer);
});

test("TC-ADM-18 The admin deletes an FAQ after confirming", async () => {
  const card = faqCard(owner, HOLIDAY_FAQ.question);
  await card.getByRole("button", { name: "Delete" }).click();
  await owner.getByRole("alertdialog").getByRole("button", { name: "Delete FAQ" }).click();

  await expect(owner.locator("#toast")).toContainText("FAQ deleted. The assistant will no longer use it.");
  await expect(card).toHaveCount(0);
});

/* ----- Admin: calendar and catalog ----- */

test("TC-ADM-19 A date the admin closes cannot be booked until it is reopened", async () => {
  await openAdminTab(owner, "Calendar Controls");
  await expect(owner.getByText("Loading available dates…")).toHaveCount(0);

  // The first weekend date that is still open, and how many months ahead it is.
  let monthsAhead = 0;
  while ((await owner.locator(".cal-day.is-available").count()) === 0) {
    expect(monthsAhead, "no open date in the next three months").toBeLessThan(3);
    await owner.getByRole("button", { name: "Next month" }).click();
    monthsAhead += 1;
  }
  const day = owner.locator(".cal-day.is-available").first();
  const dateLabel = (await day.getAttribute("aria-label")).split(": ")[0];
  const adminDay = owner.locator(`.cal-day[aria-label^="${dateLabel}: "]`);

  await day.click();
  const confirm = owner.getByRole("alertdialog");
  await expect(confirm).toContainText("Close this date?");
  await confirm.getByRole("button", { name: "Close date" }).click();
  await expect(owner.locator("#toast")).toContainText("is now closed.");
  await expect(adminDay).toHaveClass(/is-unavailable/);

  // The customer's calendar shows the closed date as unavailable.
  await startServiceBooking(customer);
  await customer.locator(".pkg-card", { hasText: POND_PACKAGE.name }).click();
  await customer.getByRole("button", { name: /Continue to Date/ }).click();
  await expect(customer.getByText("Loading available dates…")).toHaveCount(0);
  for (let month = 0; month < monthsAhead; month += 1) {
    await customer.getByRole("button", { name: "Next month" }).click();
  }
  const customerDay = customer.locator(`.cal-day[aria-label="${dateLabel}: Unavailable"]`);
  await expect(customerDay).toHaveClass(/is-unavailable/);
  await expect(customerDay).not.toHaveAttribute("role", "button");

  // Reopening it makes it bookable again.
  await adminDay.click();
  await expect(owner.locator("#toast")).toContainText("is open for bookings again.");
  await expect(adminDay).toHaveClass(/is-available/);

  await customer.reload();
  await customer.getByRole("button", { name: /Select Service/ }).click();
  await customer.locator(".pkg-card", { hasText: POND_PACKAGE.name }).click();
  await customer.getByRole("button", { name: /Continue to Date/ }).click();
  await expect(customer.getByText("Loading available dates…")).toHaveCount(0);
  for (let month = 0; month < monthsAhead; month += 1) {
    await customer.getByRole("button", { name: "Next month" }).click();
  }
  await expect(customer.locator(`.cal-day[aria-label="${dateLabel}: Available"]`)).toHaveClass(/is-available/);
});

test("TC-ADM-20 The admin adds, hides and deletes a package, and customers see the change", async () => {
  await openAdminTab(owner, "Package Catalog");
  await owner.getByRole("button", { name: "Add package" }).first().click();
  const form = owner.getByRole("dialog", { name: "Add package" });

  // Required details missing.
  await form.getByRole("button", { name: "Add package" }).click();
  await expect(form.locator("#formError")).toHaveText("Complete the name, layers, dimensions and description.");

  await form.locator("#m_pname").fill(EXTRA_PACKAGE.name);
  await form.locator("#m_players").fill(EXTRA_PACKAGE.layers);
  await form.locator("#m_pdim").fill(EXTRA_PACKAGE.dimensions);
  await form.locator("#m_pdesc").fill(EXTRA_PACKAGE.description);
  await form.locator("#m_pprice").fill("0");
  await form.getByRole("button", { name: "Add package" }).click();
  await expect(form.locator("#formError")).toHaveText("Enter a price greater than zero with at most two decimals.");

  await form.locator("#m_pprice").fill(EXTRA_PACKAGE.price);
  await form.locator("#m_pincl").fill(EXTRA_PACKAGE.inclusion);
  await form.getByRole("button", { name: "Add package" }).click();
  await expect(form).toHaveCount(0);
  await expect(owner.locator("#toast")).toContainText("Package added.");
  const card = adminPackageCard(owner, EXTRA_PACKAGE.name);
  await expect(card).toContainText("Active");

  // Customers can choose it.
  await startServiceBooking(customer);
  await expect(customer.locator(".pkg-card", { hasText: EXTRA_PACKAGE.name })).toBeVisible();

  // Deactivated, it is no longer offered.
  await card.getByRole("button", { name: "Deactivate" }).click();
  await owner.getByRole("alertdialog").getByRole("button", { name: "Deactivate" }).click();
  await expect(owner.locator("#toast")).toContainText("Package is now inactive.");
  await expect(card).toContainText("Inactive");
  await startServiceBooking(customer);
  await expect(customer.locator(".pkg-card", { hasText: POND_PACKAGE.name })).toBeVisible();
  await expect(customer.locator(".pkg-card", { hasText: EXTRA_PACKAGE.name })).toHaveCount(0);

  // Deleted, it leaves the catalog.
  await card.getByRole("button", { name: "Delete" }).click();
  await owner.getByRole("alertdialog").getByRole("button", { name: "Delete package" }).click();
  await expect(owner.locator("#toast")).toContainText("Package deleted.");
  await expect(card).toHaveCount(0);
});

/* ----- Logout ----- */

test("TC-CUS-21 The customer logs out after confirming, and My Bookings then needs a login", async () => {
  await customer.goto("/");
  const logOutLink = customer.locator("header a:visible", { hasText: "Log out" });

  // Cancelling keeps the customer logged in.
  await logOutLink.click();
  await expect(customer.getByRole("heading", { name: "Confirm logout" })).toBeVisible();
  await customer.getByRole("button", { name: "Cancel" }).click();
  await expect(customer).toHaveURL(/\/$/);
  await expect(logOutLink).toBeVisible();

  await logOutLink.click();
  await customer.getByRole("button", { name: "Log Out" }).click();
  await expect(customer).toHaveURL(/\/login$/);
  await expect(customer.locator("#toast")).toContainText("You have been logged out.");

  await customer.goto("/mybookings");
  await expect(customer).toHaveURL(/\/login\?next=%2Fmybookings$/);
});

test("TC-ADM-21 The admin logs out, and the dashboard then needs a login", async () => {
  await owner.goto("/logout");
  await owner.getByRole("button", { name: "Log Out" }).click();
  await expect(owner).toHaveURL(/\/admin-login$/);

  await owner.goto("/admin");
  await expect(owner).toHaveURL(/\/admin-login$/);
  const response = await owner.request.get("/api/admin/service-bookings");
  expect(response.status()).toBe(401);
});
