/*
 * The black-box test cases from Chapter 8 (Tables 46 and 47), automated.
 *
 * They run in the order of a real booking, so one booking travels from the
 * customer to the owner and back:
 *   customer registers, logs in and books (TC-CUS-01 to TC-CUS-09),
 *   the owner verifies the down payment and does the service (TC-ADM-01 to TC-ADM-05),
 *   the customer sees the balance and pays it (TC-CUS-10, TC-CUS-11),
 *   the owner verifies it and checks the records (TC-ADM-06 to TC-ADM-10),
 * with the chatbot (TC-CUS-12) at the end.
 *
 * Everything runs on a throwaway in-memory database (tests/e2e/start-server.mjs).
 */
import { test, expect } from "@playwright/test";
import { ADMIN, CUSTOMER, PAYMENT_FAQ, POND_PACKAGE } from "./fixtures.mjs";

test.describe.configure({ mode: "serial" });

// A valid 1×1 PNG, uploaded as the GCash receipt.
const RECEIPT_PNG = Buffer.from(
  "89504E470D0A1A0A0000000D49484452000000010000000108060000001F15C4890000000D4944415478DA63F8FFFF3F0005FE02FEA7D6A0A50000000049454E44AE426082",
  "hex",
);
const DEPOSIT_REFERENCE = "E2E1000000001";
const BALANCE_REFERENCE = "E2E1000000002";

/** Shared between the cases, in run order. */
const state = {
  /** Reference of the predefined-package booking followed end to end. */
  packageRef: "",
  /** aria-label of the calendar day that booking reserved. */
  bookedDayLabel: "",
  /** Reference of the farm visit booked in TC-CUS-06. */
  visitRef: "",
};

let customer; // Page logged in as the customer.
let owner; // Page logged in as the admin.

/*
 * The booking pages report form errors with browser alerts. Each alert is
 * closed and recorded here; a test fails if one appears that it did not
 * expect (see afterEach).
 */
const alerts = [];
function recordAlerts(page) {
  page.on("dialog", async (dialog) => {
    alerts.push(dialog.message());
    await dialog.dismiss();
  });
}

/** Returns the alerts shown since the last check and clears the list. */
function takeAlerts() {
  return alerts.splice(0);
}

function peso(amount) {
  return `₱${amount.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** A row of label and value, as the booking pages show them. */
function summaryLine(scope, label) {
  return scope.locator(".summary-line", { hasText: label }).first();
}

/** Picks the first available weekend date, moving ahead a month if needed. */
async function pickAvailableDate(page) {
  await expect(page.getByText("Loading available dates…")).toHaveCount(0);
  for (let month = 0; month < 3; month += 1) {
    const day = page.locator(".cal-day.is-available").first();
    if (await day.count()) {
      const label = await day.getAttribute("aria-label");
      await day.click();
      await expect(page.locator(".cal-day.is-selected")).toHaveCount(1);
      return label;
    }
    await page.getByRole("button", { name: "Next month" }).click();
  }
  throw new Error("No available date in the next three months.");
}

async function startServiceBooking(page) {
  await page.goto("/booking");
  await page.getByRole("button", { name: /Select Service/ }).click();
  await expect(page.getByRole("heading", { name: "Choose one service option" })).toBeVisible();
}

/** Date, details, review and payment steps of a service booking. */
async function finishServiceBooking(page, { reference }) {
  await page.getByRole("button", { name: /Continue to Date/ }).click();
  const dayLabel = await pickAvailableDate(page);
  await page.getByRole("button", { name: /Continue to Details/ }).click();

  await expect(page.locator("#customerName")).toHaveValue(`${CUSTOMER.firstName} ${CUSTOMER.lastName}`);
  await page.locator("#location").fill(CUSTOMER.location);
  await page.getByRole("button", { name: /Continue to Review/ }).click();

  await expect(page.getByRole("heading", { name: "Review your booking" })).toBeVisible();
  await page.locator("#policyBox").check();
  await page.getByRole("button", { name: /Continue to Payment/ }).click();

  await expect(page.getByRole("heading", { name: "Payment", exact: true })).toBeVisible();
  await page.locator("#gcashReference").fill(reference);
  await page.locator("#gcashProof").setInputFiles({
    name: "gcash-receipt.png",
    mimeType: "image/png",
    buffer: RECEIPT_PNG,
  });
  await page.getByRole("button", { name: /Submit Booking and Receipt/ }).click();

  await expect(page.getByRole("heading", { name: "Booking submitted" })).toBeVisible();
  const ref = (await summaryLine(page, "Reference number").locator("strong").innerText()).trim();
  return { ref, dayLabel };
}

async function openAdminTab(page, name) {
  await page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name }).click();
  await expect(page.locator("h1.admin-title")).toHaveText(name);
}

/** The count badge next to an admin sidebar section, such as Visitations. */
function sidebarBadge(page, name) {
  return page
    .getByRole("navigation", { name: "Admin sections" })
    .getByRole("button", { name })
    .locator(".badge");
}

function bookingRow(page, ref) {
  return page.locator("tr", { has: page.locator("strong", { hasText: ref }) });
}

/** Clicks a status button in the bookings table and confirms the dialog. */
async function confirmNextStep(page, ref, buttonName, confirmLabel) {
  await bookingRow(page, ref).getByRole("button", { name: buttonName }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: confirmLabel }).click();
}

/** Opens the review for the waiting receipt and verifies it. */
async function verifyWaitingPayment(page, ref, buttonName) {
  await bookingRow(page, ref).getByRole("button", { name: buttonName }).click();
  const dialog = page.getByRole("dialog", { name: "Verify GCash payment" });
  await expect(dialog).toBeVisible();
  await dialog.locator("#m_checked").check();
  await dialog.getByRole("button", { name: "Verify payment", exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

test.beforeAll(async ({ browser }) => {
  customer = await (await browser.newContext()).newPage();
  owner = await (await browser.newContext()).newPage();
  recordAlerts(customer);
  recordAlerts(owner);
});

test.afterEach(() => {
  expect(takeAlerts(), "unexpected alert on the page").toEqual([]);
});

test.afterAll(async () => {
  await customer?.context().close();
  await owner?.context().close();
});

test("TC-CUS-01 Registration creates a customer account", async () => {
  await customer.goto("/register");
  await customer.locator("#firstName").fill(CUSTOMER.firstName);
  await customer.locator("#lastName").fill(CUSTOMER.lastName);
  await customer.locator("#email").fill(CUSTOMER.email);
  await customer.locator("#phoneNumber").fill(CUSTOMER.phoneNumber);
  await customer.locator("#password").fill(CUSTOMER.password);
  await customer.locator("#confirmPassword").fill(CUSTOMER.password);
  await customer.getByRole("button", { name: "Create account" }).click();

  await expect(customer).toHaveURL(/\/login$/);
  await expect(customer.locator("#toast")).toContainText("Account created. Please log in.");
});

test("TC-CUS-03 Login with invalid credentials is refused", async () => {
  await customer.goto("/login");
  await customer.locator("#email").fill(CUSTOMER.email);
  await customer.locator("#password").fill("Wrong#Password1");
  await customer.getByRole("button", { name: "Log in" }).click();

  await expect(customer.getByRole("alert")).toContainText("Invalid email or password.");
  await expect(customer).toHaveURL(/\/login$/);
});

test("TC-CUS-02 Login with valid credentials opens the customer account", async () => {
  await customer.goto("/login");
  await customer.locator("#email").fill(CUSTOMER.email);
  await customer.locator("#password").fill(CUSTOMER.password);
  await customer.getByRole("button", { name: "Log in" }).click();

  await expect(customer).toHaveURL(/\/$/);
  await expect(customer.locator("#toast")).toContainText("Login successful!");
});

test("TC-CUS-04 Booking a predefined package confirms the booking", async () => {
  await startServiceBooking(customer);
  const card = customer.locator(".pkg-card", { hasText: POND_PACKAGE.name });
  await card.click();
  await expect(card).toHaveAttribute("aria-pressed", "true");
  await expect(customer.getByRole("heading", { name: `${POND_PACKAGE.name} details` })).toBeVisible();

  const { ref, dayLabel } = await finishServiceBooking(customer, { reference: DEPOSIT_REFERENCE });
  state.packageRef = ref;
  state.bookedDayLabel = dayLabel;

  expect(ref).toMatch(/\S/);
  await expect(summaryLine(customer, "Booking status")).toContainText("Confirmed");
  await expect(summaryLine(customer, "Package")).toContainText(POND_PACKAGE.name);
  await expect(summaryLine(customer, "50% down payment submitted")).toContainText(peso(POND_PACKAGE.price / 2));
});

test("TC-CUS-08 The 50% down payment receipt waits for verification", async () => {
  // The receipt was uploaded with the booking in TC-CUS-04.
  await expect(summaryLine(customer, "Payment status")).toContainText("Verification Pending");

  await customer.getByRole("button", { name: /Track My Booking/ }).click();
  const card = customer.locator(".booking-card", { hasText: state.packageRef });
  await expect(summaryLine(card, "Submitted reference")).toContainText(`${DEPOSIT_REFERENCE} · gcash-receipt.png`);
});

test("TC-CUS-05 A custom pond is priced from its size, layers and filtration", async () => {
  await startServiceBooking(customer);
  await customer.locator(".pkg-card", { hasText: "Custom Pond Design" }).click();
  await expect(customer.getByRole("heading", { name: "Customize your pond" })).toBeVisible();

  await customer.locator("#layers").selectOption("2 layers");
  await customer.locator("#filtration").selectOption("Yes");
  await customer.locator("#pondWidth").fill("2");
  await customer.locator("#pondHeight").fill("3");
  await customer.locator("#pondHeight").blur();

  // 2 m × 3 m × 2 layers × ₱450 + ₱1,500 filtration = ₱6,900.
  await expect(customer.locator("#pondArea")).toHaveText("6.00 m²");
  await expect(customer.locator("#pondEstimate")).toHaveText(peso(6900));

  await finishServiceBooking(customer, { reference: "E2E2000000001" });
  await expect(summaryLine(customer, "Booking status")).toContainText("Confirmed");
  await expect(summaryLine(customer, "Package")).toContainText("Custom Pond Design");
  await expect(summaryLine(customer, "50% down payment submitted")).toContainText(peso(3450));
});

test("TC-CUS-06 A farm visit can be booked", async () => {
  await customer.goto("/booking");
  await customer.getByRole("button", { name: /Select Visitation/ }).click();
  await expect(customer.getByRole("heading", { name: "Select a visit date" })).toBeVisible();
  await pickAvailableDate(customer);
  await customer.getByRole("button", { name: /Continue to Details/ }).click();

  await expect(customer.locator("#vEmail")).toHaveValue(CUSTOMER.email);
  await customer.locator("#vVisitors").selectOption("3");
  await customer.getByRole("button", { name: /Continue to Review/ }).click();
  await customer.getByRole("button", { name: /Submit Visitation Booking/ }).click();

  await expect(customer.getByRole("heading", { name: "Visitation booked" })).toBeVisible();
  await expect(summaryLine(customer, "Visitors")).toContainText("3");
  state.visitRef = (await summaryLine(customer, "Reference number").locator("strong").innerText()).trim();
});

test("TC-CUS-07 Only available dates can be chosen, and a booked date is unavailable", async () => {
  await startServiceBooking(customer);
  await customer.getByRole("button", { name: /Continue to Date/ }).click();
  await expect(customer.getByText("Loading available dates…")).toHaveCount(0);

  // The date reserved in TC-CUS-04 now shows as unavailable.
  const bookedDay = customer.locator(`.cal-day[aria-label="${state.bookedDayLabel.replace(": Available", ": Unavailable")}"]`);
  await expect(bookedDay).toHaveClass(/is-unavailable/);
  await expect(bookedDay).not.toHaveAttribute("role", "button");

  // Weekdays and past dates cannot be picked either.
  const notSelectable = customer.locator('.cal-day[title="Not selectable"]').first();
  await expect(notSelectable).not.toHaveAttribute("role", "button");

  // Continuing without a date is refused.
  await customer.getByRole("button", { name: /Continue to Details/ }).click();
  await expect.poll(() => alerts.length).toBe(1);
  expect(takeAlerts()).toEqual(["Please choose an available weekend date."]);
  await expect(customer.getByRole("heading", { name: "Choose your service date" })).toBeVisible();
});

test("TC-CUS-09 My Bookings shows the booking and payment status", async () => {
  await customer.goto("/mybookings");
  const card = customer.locator(".booking-card", { hasText: state.packageRef });
  await expect(card.getByText("Booking: Confirmed")).toBeVisible();
  await expect(card.getByText("Payment: Verification Pending")).toBeVisible();
  await expect(customer.getByText("2 service bookings")).toBeVisible();
  await expect(customer.getByText("1 visitation")).toBeVisible();
});

test("TC-ADM-01 Admin login opens the dashboard", async () => {
  await owner.goto("/admin-login");
  await owner.locator("#admin-email").fill(ADMIN.email);
  await owner.locator("#admin-password").fill(ADMIN.password);
  await owner.getByRole("button", { name: "Log in" }).click();

  await expect(owner).toHaveURL(/\/admin$/);
  await expect(owner.locator("h1.admin-title")).toHaveText("Dashboard");
});

test("TC-ADM-02 The admin can view customer bookings", async () => {
  await openAdminTab(owner, "Package Bookings");
  const row = bookingRow(owner, state.packageRef);
  await expect(row).toContainText(POND_PACKAGE.name);
  await expect(row).toContainText(`${CUSTOMER.firstName} ${CUSTOMER.lastName}`);
  await expect(row).toContainText("Confirmed");
  await expect(row).toContainText("Verification Pending");
  await expect(owner.locator("tbody tr", { hasText: "Custom Pond Design" })).toHaveCount(1);

  // The farm visit from TC-CUS-06 is listed, with a badge until it is done.
  await expect(sidebarBadge(owner, "Visitations")).toHaveText("1");
  await openAdminTab(owner, "Visitations");
  const visit = bookingRow(owner, state.visitRef);
  await expect(visit).toContainText(`${CUSTOMER.firstName} ${CUSTOMER.lastName}`);
  await expect(visit).toContainText("Confirmed");
  await openAdminTab(owner, "Package Bookings");
});

test("TC-ADM-03 Verifying the down payment marks it Partially Paid", async () => {
  await verifyWaitingPayment(owner, state.packageRef, "Verify down payment");
  const row = bookingRow(owner, state.packageRef);
  await expect(row).toContainText("Partially Paid");
  await expect(row).toContainText(`Paid ${peso(1500)}`);
});

test("TC-ADM-04 The admin moves the booking from Confirmed to Ongoing to Completed", async () => {
  const row = bookingRow(owner, state.packageRef);
  await confirmNextStep(owner, state.packageRef, "Start service", "Start service");
  await expect(row.locator(".badge").first()).toHaveText("Ongoing");

  await confirmNextStep(owner, state.packageRef, "Mark service completed", "Mark completed");
  await expect(row.locator(".badge").first()).toHaveText("Completed");
});

test("TC-ADM-05 A ₱500 delivery fee gives a ₱3,500 total and a ₱2,000 balance", async () => {
  // Marking the service completed opens the delivery fee form.
  const dialog = owner.getByRole("dialog", { name: "Delivery fee" });
  await expect(dialog).toBeVisible();
  await dialog.locator("#deliveryFeeInput").fill("500");
  await expect(dialog.locator("#pricePreview")).toContainText(`New total: ${peso(3500)}`);
  await expect(dialog.locator("#pricePreview")).toContainText(`Outstanding balance the customer pays: ${peso(2000)}`);
  await dialog.getByRole("button", { name: "Save & notify customer" }).click();
  await expect(dialog).toHaveCount(0);

  const row = bookingRow(owner, state.packageRef);
  await expect(row).toContainText(peso(3500));
  await expect(row).toContainText(`Left ${peso(2000)}`);
  await expect(row).toContainText(`Delivery: ${peso(500)}`);
});

test("TC-CUS-10 The customer sees the service progress, delivery fee and balance", async () => {
  await customer.goto("/mybookings");
  const card = customer.locator(".booking-card", { hasText: state.packageRef });
  await expect(card.getByText("Booking: Completed")).toBeVisible();
  await expect(card.getByText("Payment: Partially Paid")).toBeVisible();
  await expect(card.locator('[aria-current="step"]')).toHaveText("Delivery & balance");
  await expect(summaryLine(card, "Delivery fee")).toContainText(peso(500));
  await expect(summaryLine(card, "Total")).toContainText(peso(3500));
  await expect(summaryLine(card, "Outstanding balance")).toContainText(peso(2000));
});

test("TC-CUS-11 The customer uploads the final payment receipt", async () => {
  const card = customer.locator(".booking-card", { hasText: state.packageRef });
  await card.getByRole("button", { name: `Pay outstanding balance · ${peso(2000)}` }).click();
  await expect(customer.getByRole("heading", { name: "Pay Outstanding Balance" })).toBeVisible();
  await expect(customer.locator(".amount-due")).toContainText(peso(2000));

  await customer.locator("#gcashReference").fill(BALANCE_REFERENCE);
  await customer.locator("#gcashProof").setInputFiles({
    name: "gcash-balance.png",
    mimeType: "image/png",
    buffer: RECEIPT_PNG,
  });
  await customer.getByRole("button", { name: /Submit Receipt/ }).click();

  await expect(customer.locator("#toast")).toContainText("Receipt submitted for verification");
  const updated = customer.locator(".booking-card", { hasText: state.packageRef });
  await expect(updated.getByText("Payment: Verification Pending")).toBeVisible();
});

test("TC-ADM-06 Verifying the final payment marks the booking Paid", async () => {
  await owner.getByRole("button", { name: "Refresh" }).click();
  await verifyWaitingPayment(owner, state.packageRef, "Verify balance payment");
  const row = bookingRow(owner, state.packageRef);
  await expect(row).toContainText("Paid");
  await expect(row).toContainText(`Paid ${peso(3500)} · Left ${peso(0)}`);
});

test("TC-ADM-07 The completed and paid booking needs no further action", async () => {
  const row = bookingRow(owner, state.packageRef);
  await expect(row.locator('td[data-label="Next step"]')).toHaveText("All done");
  await expect(row.locator(".badge").first()).toHaveText("Completed");

  await customer.reload();
  const card = customer.locator(".booking-card", { hasText: state.packageRef });
  await expect(card.getByText("Payment: Paid")).toBeVisible();
  await expect(card.getByText("Service completed and fully paid. Thank you!")).toBeVisible();

  // Marking the farm visit completed clears its Visitations badge.
  await openAdminTab(owner, "Visitations");
  const visit = bookingRow(owner, state.visitRef);
  await visit.getByRole("button", { name: "Mark completed" }).click();
  await owner.getByRole("alertdialog").getByRole("button", { name: "Mark completed" }).click();
  await expect(visit).toContainText("Completed");
  await expect(sidebarBadge(owner, "Visitations")).toHaveCount(0);
});

test("TC-ADM-08 The admin can view the customer's records", async () => {
  await openAdminTab(owner, "Customers");
  const row = owner.locator("tr", { hasText: `${CUSTOMER.firstName} ${CUSTOMER.lastName}` });
  await expect(row).toContainText(CUSTOMER.email);
  await row.getByRole("button", { name: "View" }).click();

  const dialog = owner.getByRole("dialog", { name: `${CUSTOMER.firstName} ${CUSTOMER.lastName}` });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Service bookings (2)")).toBeVisible();
  await expect(dialog.getByText("Farm visits (1)")).toBeVisible();
  await expect(dialog).toContainText(state.packageRef);
  await dialog.getByRole("button", { name: "Close" }).first().click();
});

test("TC-ADM-09 Verified payments appear in the sales records", async () => {
  await openAdminTab(owner, "Sales Records");
  const history = owner.locator("section", { hasText: "Verified payment history" });
  const rows = history.locator("tbody tr", { hasText: state.packageRef });
  await expect(rows).toHaveCount(2);
  await expect(history.locator("tr", { hasText: BALANCE_REFERENCE })).toContainText(peso(2000));
  await expect(history.locator("tr", { hasText: DEPOSIT_REFERENCE })).toContainText(peso(1500));
  // Only verified money counts: the custom pond's receipt is still pending.
  const received = owner.locator(".stat", { hasText: "Verified money received" });
  await expect(received.locator(".stat-value")).toHaveText(peso(3500));
});

test("TC-CUS-12 The chatbot answers a frequently asked question", async () => {
  await customer.goto("/");
  await customer.locator("#chatLaunch").click();
  await customer.locator("#chatText").fill("How do I pay the down payment?");
  await customer.getByRole("button", { name: "Send message" }).click();
  await expect(customer.locator("#chatBody")).toContainText(PAYMENT_FAQ.answer);
});

test("TC-ADM-10 A customer cannot open the admin dashboard", async () => {
  await customer.goto("/admin");
  await expect(customer).not.toHaveURL(/\/admin$/);
  await expect(customer.locator("h1.admin-title")).toHaveCount(0);

  const response = await customer.request.get("/api/admin/service-bookings");
  expect(response.status()).toBe(403);
});
