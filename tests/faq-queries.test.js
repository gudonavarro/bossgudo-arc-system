const assert = require("node:assert/strict");
const test = require("node:test");
const { createJiti } = require("jiti");

const jiti = createJiti(__filename);
const {
  FAQ_FIELDS,
  FAQ_STATUSES,
  buildFaqListFilter,
  countFaqsByStatus,
  listFaqs,
} = jiti("../server/utils/faq-queries.js");

test("the list filter has no conditions by default", () => {
  assert.deepEqual(buildFaqListFilter(), {});
  assert.deepEqual([...FAQ_STATUSES], ["all", "active", "inactive"]);
});

test("status filters keep active or inactive FAQs", () => {
  // FAQs without an active flag count as active, like the schema default.
  assert.deepEqual(buildFaqListFilter({ status: "active" }), { active: { $ne: false } });
  assert.deepEqual(buildFaqListFilter({ status: "inactive" }), { active: false });
});

test("every search word must match the question, answer or keywords", () => {
  const filter = buildFaqListFilter({ search: " crayfish  price " });
  assert.equal(filter.$and.length, 2);
  const fields = filter.$and[0].$or.map((condition) => Object.keys(condition)[0]);
  assert.deepEqual(fields, ["question", "answer", "keywords"]);
  assert.ok(filter.$and[0].$or[0].question.test("CRAYFISH sizes"));
});

test("search text is matched literally, not as a pattern", () => {
  const pattern = buildFaqListFilter({ search: "(.*)" }).$and[0].$or[0].question;
  assert.ok(pattern.test("what is (.*)?"));
  assert.ok(!pattern.test("anything"));
});

test("countFaqsByStatus totals active and inactive FAQs", async () => {
  const counts = await countFaqsByStatus({
    aggregate: async () => [{ _id: true, count: 7 }, { _id: false, count: 2 }],
  });
  assert.deepEqual(counts, { total: 9, active: 7, inactive: 2 });
  assert.deepEqual(await countFaqsByStatus({ aggregate: async () => [] }), { total: 0, active: 0, inactive: 0 });
});

test("listFaqs returns the filtered FAQs with their link and the counts", async () => {
  let call;
  const faqModel = {
    find(filter) {
      call = { filter };
      const query = {
        select(fields) { call.fields = fields; return query; },
        sort(order) { call.order = order; return query; },
        lean: async () => [{ _id: "1", question: "Q", link: { label: "Shop", href: "/shop" } }],
      };
      return query;
    },
    aggregate: async () => [{ _id: true, count: 1 }],
  };
  const result = await listFaqs(faqModel, { search: "shop", status: "active" });
  assert.equal(result.faqs[0].link.href, "/shop");
  assert.deepEqual(result.counts, { total: 1, active: 1, inactive: 0 });
  assert.equal(call.filter.active.$ne, false);
  assert.match(call.fields, /\blink\b/);
  assert.equal(call.fields, FAQ_FIELDS);
  assert.deepEqual(call.order, { createdAt: -1, _id: 1 });
});
