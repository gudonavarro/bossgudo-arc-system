const assert = require("node:assert/strict");
const test = require("node:test");
const { createJiti } = require("jiti");

const jiti = createJiti(__filename);
const {
  FALLBACK_REPLIES,
  classifyUnansweredMessage,
  findBestFaqMatch,
  getChatbotResponse,
  normalizeChatMessage,
} = jiti("../server/utils/chatbot.service.js");
const {
  CONTACT_ANSWER,
  CONTACT_KEYWORDS,
  CONTACT_QUESTION,
} = jiti("../server/utils/faq-seed.js");

/** The reply expected when no FAQ answers, for the given reason. */
function fallback(reason) {
  const { answer, highlight } = FALLBACK_REPLIES[reason];
  return { matched: false, reason, answer, ...(highlight ? { highlight: { ...highlight } } : {}) };
}

const pricingFaq = {
  _id: "faq-pricing",
  question: "How much crayfish?",
  keywords: [
    "crayfish",
    "craylings",
    "juvenile",
    "breeder",
    "breeder trio",
    "breeder quadro",
    "kilo order",
    "crayfish price",
    "crayfish cost",
    "price list",
  ],
  answer: "Stored crayfish price list.",
  active: true,
};

const setupFaq = {
  _id: "faq-setup",
  question: "How much setup?",
  keywords: [
    "setup",
    "pond setup",
    "setup price",
    "setup cost",
    "how much setup",
    "PVC setup",
    "slotted angle bar setup",
    "pond package",
  ],
  answer: "You can view our available pond setups in our Shop.",
  link: { label: "View Setups", href: "/shop" },
  active: true,
};

const contactFaq = {
  _id: "faq-contact",
  question: CONTACT_QUESTION,
  keywords: CONTACT_KEYWORDS,
  answer: CONTACT_ANSWER,
  active: true,
};

test("normalizes case, punctuation, and repeated whitespace", () => {
  assert.equal(
    normalizeChatMessage("  HOW much... crayfish?!  "),
    "how much crayfish",
  );
});

test("matches the exact question, meaningful phrases, and configured keywords", () => {
  for (const message of [
    "How much crayfish?",
    "Could you tell me: how much crayfish, please?",
    "What is the price of craylings?",
    "How much are the juveniles?",
    "How much is the breeder trio?",
    "Do you sell breeder quadro?",
    "What is your kilo order price?",
    "Magkano ang crayfish?",
  ]) {
    assert.equal(
      findBestFaqMatch(message, [pricingFaq]),
      pricingFaq,
      `expected pricing FAQ to match: ${message}`,
    );
  }
});

test("does not match generic-only or unrelated messages", () => {
  for (const message of [
    "How much?",
    "What is the price?",
    "Hello.",
    "How do I book?",
  ]) {
    assert.equal(findBestFaqMatch(message, [pricingFaq]), null, message);
  }

  const genericQuestionFaq = {
    question: "How much?",
    keywords: ["price"],
    answer: "A generic answer.",
  };
  assert.equal(findBestFaqMatch("How much?", [genericQuestionFaq]), null);
});

test("gives the default reply when most of the question is not covered by an FAQ", () => {
  const arcFaq = {
    _id: "faq-arc",
    question: "What is ARC (Australian Red Claw crayfish)?",
    keywords: ["arc", "red claw", "redclaw", "australian red claw", "crayfish species"],
    answer: "ARC stands for Australian Red Claw.",
    active: true,
  };
  const faqs = [pricingFaq, arcFaq, setupFaq, contactFaq];
  for (const [message, reason] of [
    ["What is the difference of crayfish and shark?", "no-answer"],
    ["Can crayfish live with goldfish and turtles?", "no-answer"],
    ["Do you sell sharks or tuna?", "unrelated"],
  ]) {
    assert.deepEqual(getChatbotResponse(message, faqs), fallback(reason), message);
  }

  // Questions the FAQs do cover still get their answers.
  assert.equal(findBestFaqMatch("What is red claw crayfish?", faqs), arcFaq);
  assert.equal(findBestFaqMatch("Hello, how much is the crayfish po?", faqs), pricingFaq);
});

test("one shared word out of two is not enough for an answer", () => {
  const afterSalesFaq = {
    _id: "faq-after-sales",
    question: "Do you offer after-sales support?",
    keywords: ["after sales", "support", "help after setup", "maintenance"],
    answer: "After-sales answer.",
    active: true,
  };
  const visitFaq = {
    _id: "faq-visit",
    question: "How do I book a farm visitation?",
    keywords: ["farm visit", "visit", "book visit", "see the farm"],
    answer: "Visit answer.",
    active: true,
  };
  const faqs = [pricingFaq, afterSalesFaq, visitFaq];
  for (const message of [
    "Can you help me with my homework?",
    "Is it raining at the farm?",
    "What do crayfish eat?",
    "Do you sell tilapia?",
  ]) {
    assert.equal(findBestFaqMatch(message, faqs), null, message);
  }
  assert.equal(findBestFaqMatch("I want to know the price of crayfish po", faqs), pricingFaq);
  assert.equal(findBestFaqMatch("Can I visit the farm?", faqs), visitFaq);
});

test("a price question is answered only by an FAQ about prices", () => {
  const arcFaq = {
    _id: "faq-arc",
    question: "What is ARC (Australian Red Claw crayfish)?",
    keywords: ["arc", "red claw", "crayfish species"],
    answer: "ARC answer.",
    active: true,
  };
  // Without a price list, price questions get the "no answer" reply.
  for (const message of ["how much crayfish", "Magkano po ang crayfish?", "crayfish price"]) {
    assert.deepEqual(getChatbotResponse(message, [arcFaq]), fallback("no-answer"), message);
  }
  assert.equal(findBestFaqMatch("What is crayfish?", [arcFaq]), arcFaq);

  // With one, they get it.
  assert.equal(findBestFaqMatch("how much crayfish", [arcFaq, pricingFaq]), pricingFaq);
  assert.equal(findBestFaqMatch("How much is the pond setup?", [arcFaq, setupFaq]), setupFaq);
});

test("a tie goes to the FAQ that covers more of the question, then shares more words", () => {
  const arcFaq = {
    _id: "faq-arc",
    question: "What is ARC (Australian Red Claw crayfish)?",
    keywords: ["arc", "red claw", "crayfish species"],
    answer: "ARC answer.",
    active: true,
  };
  const requireFaq = {
    _id: "faq-require",
    question: "Do you require a down payment?",
    keywords: ["down payment", "deposit", "refundable"],
    answer: "Require answer.",
    active: true,
  };
  const amountFaq = {
    _id: "faq-amount",
    question: "How much is the required down payment?",
    keywords: ["down payment amount", "how much down payment", "balance"],
    answer: "Amount answer.",
    active: true,
  };
  const faqs = [pricingFaq, arcFaq, requireFaq, amountFaq];
  assert.equal(findBestFaqMatch("What is crayfish?", faqs), arcFaq);
  assert.equal(findBestFaqMatch("How much crayfish?", faqs), pricingFaq);
  assert.equal(findBestFaqMatch("How much is the down payment?", faqs), amountFaq);
  assert.equal(findBestFaqMatch("Is the down payment refundable?", faqs), requireFaq);
});

test("uses partial meaningful words only alongside enough matching evidence", () => {
  const faq = {
    _id: "faq-partial",
    question: "Crayfish pricing",
    keywords: ["crayfish", "juvenile", "craylings"],
    answer: "Stored answer.",
  };
  assert.equal(findBestFaqMatch("crayfi juveniles craylin", [faq]), faq);
  assert.equal(findBestFaqMatch("crayfi", [faq]), null);
});

test("a partial word must match the start of a keyword", () => {
  const faq = {
    _id: "faq-location",
    question: "Where is the farm?",
    keywords: ["location", "address"],
    answer: "Location answer.",
  };
  // "locati" is the start of "location"; "allocation" only contains it.
  assert.equal(findBestFaqMatch("What is your address and locati?", [faq]), faq);
  assert.equal(findBestFaqMatch("What is your address allocation?", [faq]), null);
});

test("words such as farm do not count against an FAQ that covers the rest", () => {
  const deliveryFaq = {
    _id: "faq-delivery",
    question: "Do you deliver crayfish?",
    keywords: ["delivery", "deliver"],
    answer: "Delivery answer.",
  };
  assert.equal(findBestFaqMatch("Can you deliver to my farm?", [deliveryFaq]), deliveryFaq);
  // "farm" alone is still not enough for an unrelated question.
  assert.equal(findBestFaqMatch("Is it raining at the farm?", [deliveryFaq]), null);
});

test("ranks multiple matching keywords above a single keyword", () => {
  const singleKeywordFaq = {
    _id: "faq-single",
    question: "Crayfish orders",
    keywords: ["crayfish"],
    answer: "Single-keyword answer.",
  };
  const multipleKeywordFaq = {
    _id: "faq-multiple",
    question: "Crayfish and craylings",
    keywords: ["crayfish", "craylings"],
    answer: "Multiple-keyword answer.",
  };

  assert.equal(
    findBestFaqMatch("crayfish craylings", [
      singleKeywordFaq,
      multipleKeywordFaq,
    ]),
    multipleKeywordFaq,
  );
});

test("returns only the stored answer and FAQ id, or the specified fallback", () => {
  assert.deepEqual(getChatbotResponse("How much crayfish?", [pricingFaq]), {
    matched: true,
    answer: pricingFaq.answer,
    faqId: pricingFaq._id,
  });
  assert.deepEqual(getChatbotResponse("How much?", [pricingFaq]), fallback("unclear"));
});

test("an unanswered question gets the reply for its reason", () => {
  for (const [message, reason] of [
    // Nothing to go on.
    ["Hello", "unclear"],
    ["Hi, good morning po", "unclear"],
    ["Thank you", "unclear"],
    ["How much?", "unclear"],
    ["?", "unclear"],
    ["asdfghjkl", "unclear"],
    // Only the owner can confirm it.
    ["Do you deliver to Mindanao?", "needs-owner"],
    ["Can I get a discount for bulk orders?", "needs-owner"],
    ["Can I reschedule my booking?", "needs-owner"],
    ["Do you have stock of breeders?", "needs-owner"],
    // About the farm, but no FAQ covers it.
    ["What do crayfish eat?", "no-answer"],
    ["How much is a farm visit?", "no-answer"],
    ["Do you accept PayPal?", "no-answer"],
    ["What time do you open?", "no-answer"],
    // Not about the farm.
    ["What is the weather today?", "unrelated"],
    ["Who is the president of the Philippines?", "unrelated"],
    ["Can you help me with my homework?", "unrelated"],
    ["How do I cook adobo?", "unrelated"],
  ]) {
    assert.equal(classifyUnansweredMessage(message), reason, message);
    assert.deepEqual(getChatbotResponse(message, []), fallback(reason), message);
  }
});

test("the replies use the prescribed wording and link to the farm's Facebook page", () => {
  assert.equal(
    FALLBACK_REPLIES["no-answer"].answer,
    "Sorry, I don't have enough information to answer that question. You may contact the BossGudo team for further assistance.",
  );
  assert.equal(
    FALLBACK_REPLIES.unrelated.answer,
    "I'm sorry, but I can only assist with inquiries related to BossGudo A.R.C. Aqua Farm, including our products, services, bookings, and farm information.",
  );
  for (const reason of ["no-answer", "needs-owner"]) {
    const { answer, highlight } = FALLBACK_REPLIES[reason];
    assert.ok(answer.includes(highlight.text), `the highlighted text is part of the ${reason} reply`);
    assert.equal(highlight.href, "https://www.facebook.com/profile.php?id=61575088857931");
  }
  // Matched answers never carry a fallback highlight or reason.
  const matched = getChatbotResponse("How much crayfish?", [pricingFaq]);
  assert.equal(matched.highlight, undefined);
  assert.equal(matched.reason, undefined);
});

test("returns stored setup links for the supported setup-price questions", () => {
  for (const message of [
    "How much setup?",
    "How much is the pond setup?",
    "What are your setup prices?",
    "How much does setup cost?",
  ]) {
    assert.deepEqual(getChatbotResponse(message, [setupFaq]), {
      matched: true,
      answer: setupFaq.answer,
      faqId: setupFaq._id,
      link: setupFaq.link,
    });
  }
});

test("matches the stored contact FAQ for location and contact questions", () => {
  for (const message of [
    "Where is your farm?",
    "What is your address?",
    "Where are you located?",
    "How can I contact you?",
    "What is your contact number?",
    "Where can I find you?",
    "Are you near EPZA?",
  ]) {
    assert.deepEqual(getChatbotResponse(message, [contactFaq]), {
      matched: true,
      answer: CONTACT_ANSWER,
      faqId: contactFaq._id,
    }, message);
  }
});

test("excludes inactive FAQs and applies stable score tie-breaking", () => {
  const inactive = { ...pricingFaq, active: false };
  assert.equal(findBestFaqMatch("crayfish", [inactive]), null);

  const first = {
    _id: "faq-b",
    question: "How much are craylings?",
    keywords: ["crayfish"],
    answer: "B",
  };
  const second = {
    _id: "faq-a",
    question: "How much are craylings?",
    keywords: ["crayfish"],
    answer: "A",
  };
  assert.equal(findBestFaqMatch("crayfish", [first, second]), second);
  assert.equal(findBestFaqMatch("crayfish", [second, first]), second);
});
