/**
 * FAQ queries for the admin Assistant FAQs page. FAQs live in the existing
 * `faqs` collection, the same records the chatbot matches against, so
 * anything saved here is what the assistant uses.
 */

const FAQ_STATUSES = Object.freeze(["all", "active", "inactive"]);
const FAQ_FIELDS =
  "question keywords answer link active createdBy updatedBy createdAt updatedAt";
const MAX_SEARCH_TERMS = 5;

function escapeRegExp(text) {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

/**
 * Builds the list filter. Every search word must appear in the question,
 * the answer or one of the keywords. "Active" uses the chatbot's own rule
 * (`active: true`, see server/api/chatbot/message.post.js), so the admin
 * page shows exactly the FAQs the assistant can answer with.
 */
function buildFaqListFilter({ search = "", status = "all" } = {}) {
  const filter = {};
  if (status === "active") filter.active = true;
  if (status === "inactive") filter.active = { $ne: true };

  const terms = search.trim().split(/\s+/).filter(Boolean).slice(0, MAX_SEARCH_TERMS);
  if (terms.length > 0) {
    filter.$and = terms.map((term) => {
      const pattern = new RegExp(escapeRegExp(term), "i");
      return { $or: [{ question: pattern }, { answer: pattern }, { keywords: pattern }] };
    });
  }
  return filter;
}

/** Active and inactive totals across all FAQs, for the page header. */
async function countFaqsByStatus(faqModel) {
  const groups = await faqModel.aggregate([
    { $group: { _id: { $eq: ["$active", true] }, count: { $sum: 1 } } },
  ]);
  const active = groups.find((group) => group._id === true)?.count ?? 0;
  const inactive = groups.find((group) => group._id === false)?.count ?? 0;
  return { total: active + inactive, active, inactive };
}

/** FAQs matching the search and status, newest first, with status counts. */
async function listFaqs(faqModel, { search = "", status = "all" } = {}) {
  const [faqs, counts] = await Promise.all([
    faqModel
      .find(buildFaqListFilter({ search, status }))
      .select(FAQ_FIELDS)
      .sort({ createdAt: -1, _id: 1 })
      .lean(),
    countFaqsByStatus(faqModel),
  ]);
  return { faqs, counts };
}

export { FAQ_FIELDS, FAQ_STATUSES, buildFaqListFilter, countFaqsByStatus, listFaqs };
