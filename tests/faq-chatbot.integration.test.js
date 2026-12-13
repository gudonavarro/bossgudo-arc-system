/*
 * Admin FAQ changes and chatbot answers, against a real MongoDB server.
 *
 * Skipped unless MONGODB_TEST_URI is set, for example:
 *   MONGODB_TEST_URI=mongodb://127.0.0.1:27017 npm test
 *
 * Each run creates its own database named bossgudo_test_faqs_<random> and
 * drops only that database afterwards.
 */
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const express = require("express");
const mongoose = require("mongoose");
const request = require("supertest");
const test = require("node:test");
const { createJiti } = require("jiti");

const jiti = createJiti(__filename);
const { getFaqModel } = jiti("../server/models/faq.js");
const { createFaqRouter } = jiti("../server/utils/faq-router.js");
const { createChatbotMessageHandler } = jiti("../server/api/chatbot/message.post.js");
const { FALLBACK_REPLIES } = jiti("../server/utils/chatbot.service.js");

const uri = process.env.MONGODB_TEST_URI;
const skip = uri ? false : "set MONGODB_TEST_URI to run against a real MongoDB";
const adminId = new mongoose.Types.ObjectId().toString();

test("admin FAQ changes reach the chatbot through MongoDB", { skip }, async (t) => {
  const dbName = `bossgudo_test_faqs_${crypto.randomBytes(4).toString("hex")}`;
  const connection = await mongoose.createConnection(uri, { dbName, serverSelectionTimeoutMS: 5000 }).asPromise();
  assert.ok(connection.name.startsWith("bossgudo_test_faqs_"));
  t.after(async () => {
    await connection.dropDatabase();
    await connection.close();
  });
  const Faq = getFaqModel(connection);

  // The real admin router with a signed-in administrator.
  const token = crypto.randomBytes(32).toString("base64url");
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.faqModel = Faq;
    req.authCollections = {
      sessions: { findOne: async () => ({ _id: "s", userId: adminId, expiresAt: new Date(Date.now() + 60_000), createdAt: new Date() }) },
      users: { findOne: async () => ({ _id: adminId, firstName: "Farm", lastName: "Owner", role: "admin", isActive: true }) },
    };
    next();
  });
  app.use("/api/admin/faqs", createFaqRouter());
  const admin = (method, path = "") =>
    request(app)[method](`/api/admin/faqs${path}`).set("Cookie", `bossgudo_session=${token}`);

  // The real chatbot handler, reading the same collection.
  const chatbot = createChatbotMessageHandler({
    readRequestBody: async (event) => event.body,
    connect: async () => connection,
    getRuntimeConfig: () => ({}),
  });
  const ask = (message) => chatbot({ body: { message } });

  let faqId;
  await t.test("a new FAQ is saved and the chatbot answers with it", async () => {
    const created = await admin("post")
      .send({
        question: "Do you deliver crayfish?",
        keywords: ["delivery", "deliver"],
        answer: "Yes, within Cavite.",
        link: { label: "Book now", href: "/booking" },
      })
      .expect(201);
    faqId = String(created.body.faq._id);
    const stored = await Faq.findById(faqId).lean();
    assert.equal(stored.answer, "Yes, within Cavite.");
    assert.equal(String(stored.createdBy), adminId);

    const reply = await ask("Can you deliver to my farm?");
    assert.equal(reply.matched, true);
    assert.equal(reply.faqId, faqId);
    assert.equal(reply.answer, "Yes, within Cavite.");
    assert.deepEqual(reply.link, { label: "Book now", href: "/booking" });
  });

  await t.test("the same question cannot be added twice", async () => {
    await admin("post")
      .send({ question: "do you DELIVER crayfish?", keywords: ["x"], answer: "Duplicate." })
      .expect(409);
    assert.equal(await Faq.countDocuments({}), 1);
  });

  await t.test("list, search and counts come from the database", async () => {
    await admin("post").send({ question: "Where is the farm?", keywords: ["location"], answer: "General Trias." }).expect(201);
    const list = await admin("get").expect(200);
    assert.equal(list.body.faqs.length, 2);
    assert.deepEqual(list.body.counts, { total: 2, active: 2, inactive: 0 });
    const search = await admin("get", "?search=cavite").expect(200);
    assert.deepEqual(search.body.faqs.map((faq) => faq.question), ["Do you deliver crayfish?"]);
  });

  await t.test("edited answers and keywords are used right away", async () => {
    await admin("patch", `/${faqId}`)
      .send({ answer: "Yes, anywhere in Luzon.", keywords: ["shipping"], link: null })
      .expect(200);
    const byOldKeyword = await ask("Can you deliver to my farm?");
    assert.equal(byOldKeyword.matched, false, "the removed keyword no longer matches");
    const byNewKeyword = await ask("How does shipping work?");
    assert.equal(byNewKeyword.answer, "Yes, anywhere in Luzon.");
    assert.equal(byNewKeyword.link, undefined, "the removed link is gone");
  });

  await t.test("an inactive FAQ is not matched, and works again once reactivated", async () => {
    await admin("patch", `/${faqId}`).send({ active: false }).expect(200);
    const inactive = await ask("How does shipping work?");
    assert.equal(inactive.matched, false);
    // Shipping is for the owner to confirm when no FAQ answers it.
    assert.equal(inactive.answer, FALLBACK_REPLIES["needs-owner"].answer);
    const filtered = await admin("get", "?status=inactive").expect(200);
    assert.deepEqual(filtered.body.faqs.map((faq) => String(faq._id)), [faqId]);
    assert.deepEqual(filtered.body.counts, { total: 2, active: 1, inactive: 1 });

    await admin("patch", `/${faqId}`).send({ active: true }).expect(200);
    assert.equal((await ask("How does shipping work?")).matched, true);
  });

  await t.test("a deleted FAQ is removed and never matched", async () => {
    await admin("delete", `/${faqId}`).expect(200);
    assert.equal(await Faq.findById(faqId).lean(), null);
    assert.equal((await ask("How does shipping work?")).matched, false);
    await admin("get", `/${faqId}`).expect(404);
    // The other FAQ still answers.
    assert.equal((await ask("Where is the farm location?")).answer, "General Trias.");
  });
});
