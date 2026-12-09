/*
 * Made-up test data for the end-to-end tests. None of it is a real person,
 * account or payment. It is loaded into the throwaway test database only.
 */
export const E2E_PORT = 3100;
export const E2E_DATABASE = "bossgudo_e2e";

export const ADMIN = Object.freeze({
  firstName: "Test",
  lastName: "Owner",
  email: "owner.e2e@example.com",
  phoneNumber: "09170000001",
  password: "Owner#Test2026",
});

export const CUSTOMER = Object.freeze({
  firstName: "Juan",
  lastName: "Dela Cruz",
  email: "juan.e2e@example.com",
  phoneNumber: "09170000002",
  password: "Customer#Test2026",
  location: "Blk 1 Lot 2, Sample Street, General Trias, Cavite",
});

/*
 * Priced so the thesis figures work out: ₱3,000 package, ₱1,500 down
 * payment, then a ₱500 delivery fee gives a ₱3,500 total and a ₱2,000
 * balance (TC-ADM-05).
 */
export const POND_PACKAGE = Object.freeze({
  code: "e2e-starter",
  name: "E2E Starter Pond",
  description: "A small pond package used only by the automated tests.",
  price: 3000,
  layers: "1 layer",
  dimensions: "2 m × 2 m",
  freebie: "Free water-test kit",
});

export const PAYMENT_FAQ = Object.freeze({
  question: "How do I pay the down payment?",
  keywords: ["down payment", "downpayment", "gcash", "payment", "pay"],
  answer:
    "Pay the 50% down payment through GCash, then upload your receipt and GCash reference number when you submit your booking.",
  active: true,
});
