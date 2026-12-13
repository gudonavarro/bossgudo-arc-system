const assert = require("node:assert/strict");
const test = require("node:test");
const { createJiti } = require("jiti");

const jiti = createJiti(__filename);
const {
  FALLBACK_ANSWER,
  FALLBACK_CONTACT,
  findBestFaqMatch,
  getChatbotResponse,
  normalizeChatMessage,
} = jiti("../server/utils/chatbot.service.js");
const {
  CONTACT_ANSWER,
  CONTACT_KEYWORDS,
  CONTACT_QUESTION,
} = jiti("../server/utils/faq-seed.js");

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
  for (const message of [
    "What is the difference of crayfish and shark?",
    "Can crayfish live with goldfish and turtles?",
    "Do you sell sharks or tuna?",
  ]) {
    assert.deepEqual(getChatbotResponse(message, faqs), {
      matched: false,
      answer: FALLBACK_ANSWER,
      highlight: { ...FALLBACK_CONTACT },
    }, message);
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
  // Without a price list, price questions get the default reply.
  for (const message of ["how much crayfish", "Magkano po ang crayfish?", "crayfish price"]) {
    assert.deepEqual(getChatbotResponse(message, [arcFaq]), {
      matched: false,
      answer: FALLBACK_ANSWER,
      highlight: { ...FALLBACK_CONTACT },
    }, message);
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
  assert.deepEqual(getChatbotResponse("How much?", [pricingFaq]), {
    matched: false,
    answer: FALLBACK_ANSWER,
    highlight: { ...FALLBACK_CONTACT },
  });
});

test("the default reply links the farm name to the farm's Facebook page", () => {
  const { answer, highlight } = getChatbotResponse("Something unrelated", []);
  assert.ok(answer.includes(highlight.text), "the highlighted text is part of the reply");
  assert.equal(highlight.text, "Boss Gudo A.R.C. Aqua Farm");
  assert.equal(highlight.href, "https://www.facebook.com/profile.php?id=61575088857931");
  // Matched answers never carry the fallback highlight.
  assert.equal(getChatbotResponse("How much crayfish?", [pricingFaq]).highlight, undefined);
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
