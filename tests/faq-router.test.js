const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const express = require("express");
const request = require("supertest");
const test = require("node:test");
const { createJiti } = require("jiti");

const jiti = createJiti(__filename);
const { createFaqRouter, validateFaqInput, validateLink } = jiti(
  "../server/utils/faq-router.js",
);
const adminId = "111111111111111111111111";
const faqId = "aaaaaaaaaaaaaaaaaaaaaaaa";

function createFaqApp({
  role = "admin",
  faqRecords = [createFaq()],
  findError = null,
  createError = null,
  userActive = true,
} = {}) {
  const token = crypto.randomBytes(32).toString("base64url");
  const session = {
    _id: "session-1",
    userId: adminId,
    tokenHash: crypto.createHash("sha256").update(token).digest("hex"),
    expiresAt: new Date(Date.now() + 60_000),
    createdAt: new Date(),
  };
  const queryCalls = [];
  const createCalls = [];
  const updateCalls = [];
  const deleteCalls = [];
  const faqModel = {
    find(filter) {
      queryCalls.push({ operation: "find", filter });
      if (findError) throw findError;
      return {
        select(fields) {
          assert.match(fields, /question/);
          return {
            sort(order) {
              assert.deepEqual(order, { createdAt: -1, _id: 1 });
              return { lean: async () => faqRecords };
            },
          };
        },
      };
    },
    async exists(filter) {
      queryCalls.push({ operation: "exists", filter });
      const found = faqRecords.find(
        (faq) =>
          filter.question.test(faq.question) &&
          (!filter._id || faq._id.toString() !== filter._id.$ne),
      );
      return found ? { _id: found._id } : null;
    },
    async aggregate() {
      if (findError) throw findError;
      const active = faqRecords.filter((faq) => faq.active === true).length;
      return [
        { _id: true, count: active },
        { _id: false, count: faqRecords.length - active },
      ];
    },
    findById(id) {
      queryCalls.push({ operation: "findById", id });
      return {
        select(fields) {
          assert.match(fields, /answer/);
          return {
            lean: async () =>
              faqRecords.find((faq) => faq._id.toString() === id) ?? null,
          };
        },
      };
    },
    async create(fields) {
      createCalls.push(fields);
      if (createError) throw createError;
      return createFaq(fields);
    },
    findByIdAndUpdate(id, update, options) {
      updateCalls.push({ id, update, options });
      const existing = faqRecords.find((faq) => faq._id.toString() === id);
      return {
        select(fields) {
          assert.match(fields, /updatedBy/);
          return {
            lean: async () =>
              existing
                ? { ...existing, ...update.$set }
                : null,
          };
        },
      };
    },
    findByIdAndDelete(id) {
      deleteCalls.push(id);
      return {
        lean: async () =>
          faqRecords.find((faq) => faq._id.toString() === id) ?? null,
      };
    },
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.faqModel = faqModel;
    req.authCollections = {
      sessions: { findOne: async () => session },
      users: {
        findOne: async () => ({
          _id: adminId,
          firstName: "Admin",
          lastName: "User",
          email: "admin@example.com",
          phoneNumber: "+639171234567",
          role,
          isActive: userActive,
        }),
      },
    };
    next();
  });
  app.use("/api/admin/faqs", createFaqRouter());
  return { app, token, queryCalls, createCalls, updateCalls, deleteCalls };
}

function createFaq(overrides = {}) {
  return {
    _id: faqId,
    question: "How much crayfish?",
    keywords: ["crayfish"],
    answer: "Stored answer.",
    active: true,
    createdBy: adminId,
    updatedBy: adminId,
    ...overrides,
  };
}

test("requires an authenticated administrator", async () => {
  const noSessionApp = express();
  noSessionApp.use("/api/admin/faqs", createFaqRouter());
  await request(noSessionApp)
    .get("/api/admin/faqs")
    .expect(401)
    .expect({ error: "Authentication required." });

  const { app, token } = createFaqApp({ role: "customer" });
  await request(app)
    .get("/api/admin/faqs")
    .set("Cookie", `bossgudo_session=${token}`)
    .expect(403)
    .expect({ error: "Forbidden." });

  const inactiveAdmin = createFaqApp({ userActive: false });
  await request(inactiveAdmin.app)
    .get("/api/admin/faqs")
    .set("Cookie", `bossgudo_session=${inactiveAdmin.token}`)
    .expect(401)
    .expect({ error: "Authentication required." });
});

test("lists FAQs for an administrator without caching the response", async () => {
  const { app, token, queryCalls } = createFaqApp();
  const response = await request(app)
    .get("/api/admin/faqs")
    .set("Cookie", `bossgudo_session=${token}`)
    .expect(200);

  assert.deepEqual(response.body, {
    faqs: [createFaq()],
    counts: { total: 1, active: 1, inactive: 0 },
  });
  assert.deepEqual(queryCalls, [{ operation: "find", filter: {} }]);
  assert.equal(response.headers["cache-control"], "no-store");
});

test("keeps inactive FAQs visible to administrators", async () => {
  const activeFaq = createFaq();
  const inactiveFaq = createFaq({
    _id: "bbbbbbbbbbbbbbbbbbbbbbbb",
    question: "Inactive question",
    active: false,
  });
  const { app, token } = createFaqApp({
    faqRecords: [activeFaq, inactiveFaq],
  });
  const response = await request(app)
    .get("/api/admin/faqs")
    .set("Cookie", `bossgudo_session=${token}`)
    .expect(200);

  assert.deepEqual(response.body.faqs, [activeFaq, inactiveFaq]);
  assert.deepEqual(response.body.counts, { total: 2, active: 1, inactive: 1 });
});

test("passes search and status to the FAQ query and validates them", async () => {
  const { app, token, queryCalls } = createFaqApp();
  await request(app)
    .get("/api/admin/faqs?search=crayfish&status=inactive")
    .set("Cookie", `bossgudo_session=${token}`)
    .expect(200);
  const { filter } = queryCalls.at(-1);
  assert.deepEqual(filter.active, { $ne: true });
  assert.ok(filter.$and[0].$or[0].question.test("Crayfish"));

  for (const query of ["status=hidden", "status=active&status=inactive", `search=${"a".repeat(101)}`]) {
    const response = await request(app)
      .get(`/api/admin/faqs?${query}`)
      .set("Cookie", `bossgudo_session=${token}`)
      .expect(400);
    assert.ok(response.body.error, query);
  }
});

test("reports FAQ database failures without exposing driver details", async () => {
  const { app, token } = createFaqApp({
    findError: new Error("private database connection detail"),
  });
  const originalError = console.error;
  const loggedErrors = [];
  console.error = (...args) => loggedErrors.push(args);
  try {
    await request(app)
      .get("/api/admin/faqs")
      .set("Cookie", `bossgudo_session=${token}`)
      .expect(503)
      .expect({ error: "FAQ data is temporarily unavailable." });
  } finally {
    console.error = originalError;
  }
  assert.deepEqual(loggedErrors, [["FAQ list request failed:", "Error"]]);
});

test("validates FAQ ids and distinguishes missing records", async () => {
  const { app, token, queryCalls } = createFaqApp({ faqRecords: [] });
  await request(app)
    .get("/api/admin/faqs/not-an-id")
    .set("Cookie", `bossgudo_session=${token}`)
    .expect(400)
    .expect({ error: "Invalid FAQ id." });
  await request(app)
    .get(`/api/admin/faqs/${faqId}`)
    .set("Cookie", `bossgudo_session=${token}`)
    .expect(404)
    .expect({ error: "FAQ not found." });
  assert.deepEqual(queryCalls, [{ operation: "findById", id: faqId }]);
});

test("returns a JSON 404 for unsupported FAQ paths", async () => {
  const { app, token } = createFaqApp();
  await request(app)
    .get("/api/admin/faqs/unknown/path")
    .set("Cookie", `bossgudo_session=${token}`)
    .expect(404)
    .expect({ error: "Not found." });
});

test("validates FAQ content and removes duplicate keywords", () => {
  assert.deepEqual(
    validateFaqInput({
      question: "  How much crayfish? ",
      keywords: [" crayfish ", "Crayfish", "juvenile"],
      answer: " Stored answer. ",
    }),
    {
      value: {
        question: "How much crayfish?",
        keywords: ["crayfish", "juvenile"],
        answer: "Stored answer.",
      },
    },
  );
  assert.deepEqual(validateFaqInput({ active: false }, { partial: true }), {
    value: { active: false },
  });
  assert.ok(validateFaqInput({ updatedBy: adminId }, { partial: true }).error);
  assert.ok(
    validateFaqInput({ active: "false" }, { partial: true }).error,
  );
  for (const value of [
    null,
    {},
    { question: "Question", keywords: [], answer: "Answer" },
    {
      question: "Question",
      keywords: ["keyword"],
      answer: "Answer",
      active: "false",
    },
    {
      question: "Question",
      keywords: ["x".repeat(81)],
      answer: "Answer",
    },
  ]) {
    assert.ok(validateFaqInput(value).error);
  }
});

test("creates FAQs with server-controlled audit fields", async () => {
  const { app, token, createCalls } = createFaqApp({ faqRecords: [] });
  const response = await request(app)
    .post("/api/admin/faqs")
    .set("Cookie", `bossgudo_session=${token}`)
    .send({
      question: "How much crayfish?",
      keywords: ["crayfish"],
      answer: "Stored answer.",
      createdBy: "222222222222222222222222",
      updatedBy: "333333333333333333333333",
      createdAt: "2000-01-01",
    })
    .expect(201);

  assert.equal(response.body.faq.createdBy, adminId);
  assert.equal(response.body.faq.updatedBy, adminId);
  assert.deepEqual(createCalls, [
    {
      question: "How much crayfish?",
      keywords: ["crayfish"],
      answer: "Stored answer.",
      createdBy: adminId,
      updatedBy: adminId,
    },
  ]);
});

test("rejects invalid FAQ creation without touching the model", async () => {
  const { app, token, createCalls } = createFaqApp();
  await request(app)
    .post("/api/admin/faqs")
    .set("Cookie", `bossgudo_session=${token}`)
    .send({ question: "Question", keywords: [], answer: "Answer" })
    .expect(400);
  assert.deepEqual(createCalls, []);
});

test("reports FAQ persistence failures without exposing database details", async () => {
  const { app, token } = createFaqApp({
    createError: new Error("private database connection detail"),
  });
  const originalError = console.error;
  const loggedErrors = [];
  console.error = (...args) => loggedErrors.push(args);
  try {
    await request(app)
      .post("/api/admin/faqs")
      .set("Cookie", `bossgudo_session=${token}`)
      .send({
        question: "Question",
        keywords: ["keyword"],
        answer: "Answer",
      })
      .expect(503)
      .expect({ error: "FAQ data is temporarily unavailable." });
  } finally {
    console.error = originalError;
  }
  assert.deepEqual(loggedErrors, [["FAQ creation request failed:", "Error"]]);
});

test("updates FAQ content and activation with server-controlled audit fields", async () => {
  const creatorId = "444444444444444444444444";
  const { app, token, updateCalls } = createFaqApp({
    faqRecords: [createFaq({ createdBy: creatorId })],
  });
  const response = await request(app)
    .patch(`/api/admin/faqs/${faqId}`)
    .set("Cookie", `bossgudo_session=${token}`)
    .send({
      answer: "Updated answer.",
      active: false,
      createdBy: "555555555555555555555555",
      updatedBy: "222222222222222222222222",
    })
    .expect(200);

  assert.equal(response.body.faq.answer, "Updated answer.");
  assert.equal(response.body.faq.active, false);
  assert.equal(response.body.faq.createdBy, creatorId);
  assert.equal(response.body.faq.updatedBy, adminId);
  assert.deepEqual(updateCalls, [
    {
      id: faqId,
      update: {
        $set: {
          answer: "Updated answer.",
          active: false,
          updatedBy: adminId,
        },
      },
      options: { returnDocument: "after", runValidators: true },
    },
  ]);
});

test("rejects empty FAQ updates and reports missing records", async () => {
  const { app, token, updateCalls } = createFaqApp({ faqRecords: [] });
  await request(app)
    .patch(`/api/admin/faqs/${faqId}`)
    .set("Cookie", `bossgudo_session=${token}`)
    .send({ updatedBy: adminId })
    .expect(400);
  await request(app)
    .patch(`/api/admin/faqs/${faqId}`)
    .set("Cookie", `bossgudo_session=${token}`)
    .send({ active: "false" })
    .expect(400);
  await request(app)
    .patch(`/api/admin/faqs/${faqId}`)
    .set("Cookie", `bossgudo_session=${token}`)
    .send({ answer: "Updated." })
    .expect(404)
    .expect({ error: "FAQ not found." });
  assert.equal(updateCalls.length, 1);
});

test("deletes existing FAQs and handles invalid or missing IDs", async () => {
  const { app, token, deleteCalls } = createFaqApp();
  await request(app)
    .delete(`/api/admin/faqs/${faqId}`)
    .set("Cookie", `bossgudo_session=${token}`)
    .expect(200)
    .expect({ message: "FAQ deleted." });
  await request(app)
    .delete("/api/admin/faqs/not-an-id")
    .set("Cookie", `bossgudo_session=${token}`)
    .expect(400)
    .expect({ error: "Invalid FAQ id." });
  assert.deepEqual(deleteCalls, [faqId]);

  const emptyApp = createFaqApp({ faqRecords: [] });
  await request(emptyApp.app)
    .delete(`/api/admin/faqs/${faqId}`)
    .set("Cookie", `bossgudo_session=${emptyApp.token}`)
    .expect(404)
    .expect({ error: "FAQ not found." });
});

test("FAQ links may be a page on this website or a secure outside address", () => {
  assert.deepEqual(validateLink({ label: " View Setups ", href: " /shop " }).value, { label: "View Setups", href: "/shop" });
  assert.deepEqual(
    validateLink({ label: "Facebook", href: "https://www.facebook.com/profile.php?id=61575088857931" }).value,
    { label: "Facebook", href: "https://www.facebook.com/profile.php?id=61575088857931" },
  );
  assert.equal(validateLink({ label: "Maps", href: "HTTPS://Maps.Google.com/?q=farm" }).value.href, "https://maps.google.com/?q=farm", "outside addresses are normalized");
  assert.deepEqual(validateLink(null).value, null);
  for (const href of [
    "//evil.example",
    "http://example.com",
    "javascript:alert(1)",
    "data:text/html,hi",
    "mailto:owner@example.com",
    "https://user:pass@example.com",
    "https://",
    "https://exa mple.com",
    "shop",
    "/a b",
    "/a\\b",
    "/a\bb",
    "/a\u007f",
    "",
  ]) {
    assert.ok(validateLink({ label: "Go", href }).error, JSON.stringify(href));
  }
  assert.ok(validateLink({ label: "", href: "/shop" }).error);
  assert.ok(validateLink({ label: "x".repeat(81), href: "/shop" }).error);
  assert.ok(validateLink({ label: "Go", href: `https://example.com/${"a".repeat(500)}` }).error, "at most 500 characters");
  assert.ok(validateLink("/shop").error);
  assert.equal(
    validateFaqInput({ question: "Q", answer: "A", keywords: ["k"], link: { label: "Go", href: "https://x.example" } }).value.link.href,
    "https://x.example/",
  );
  assert.deepEqual(
    validateFaqInput({ link: null }, { partial: true }).value,
    { link: null },
    "an edit can remove the link",
  );
});

test("creating or renaming to an existing question is refused", async () => {
  const { app, token, createCalls, updateCalls } = createFaqApp({
    faqRecords: [createFaq(), createFaq({ _id: "bbbbbbbbbbbbbbbbbbbbbbbb", question: "Where is the farm?" })],
  });
  const created = await request(app)
    .post("/api/admin/faqs")
    .set("Cookie", `bossgudo_session=${token}`)
    .send({ question: "  how MUCH   crayfish? ", keywords: ["crayfish"], answer: "Another answer." })
    .expect(409);
  assert.match(created.body.error, /already exists/);
  assert.equal(createCalls.length, 0);

  await request(app)
    .patch("/api/admin/faqs/bbbbbbbbbbbbbbbbbbbbbbbb")
    .set("Cookie", `bossgudo_session=${token}`)
    .send({ question: "How much crayfish?" })
    .expect(409);
  assert.equal(updateCalls.length, 0);

  // Saving an FAQ with its own question is not a duplicate.
  await request(app)
    .patch(`/api/admin/faqs/${faqId}`)
    .set("Cookie", `bossgudo_session=${token}`)
    .send({ question: "How much crayfish?", answer: "Updated." })
    .expect(200);
});

test("creates and edits an FAQ link", async () => {
  const { app, token, createCalls, updateCalls } = createFaqApp();
  await request(app)
    .post("/api/admin/faqs")
    .set("Cookie", `bossgudo_session=${token}`)
    .send({ question: "Pond setups?", keywords: ["setup"], answer: "See the shop.", link: { label: "View Setups", href: "/shop" } })
    .expect(201);
  assert.deepEqual(createCalls[0].link, { label: "View Setups", href: "/shop" });
  await request(app)
    .patch(`/api/admin/faqs/${faqId}`)
    .set("Cookie", `bossgudo_session=${token}`)
    .send({ link: null })
    .expect(200);
  assert.equal(updateCalls[0].update.$set.link, null);
});
