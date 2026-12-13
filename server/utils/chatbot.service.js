const FALLBACK_ANSWER =
  "Sorry, I couldn't find an exact answer to your question. You may try rephrasing your inquiry or contact Boss Gudo A.R.C. Aqua Farm directly for further assistance.";
const MINIMUM_MATCH_SCORE = 25;
/**
 * Share of the question's meaningful words that an FAQ's keywords or question
 * must cover. Without it, one shared word was enough: "What is the difference
 * of crayfish and shark?" got the ARC answer just because it says "crayfish".
 * At 0.6, a question with two meaningful words needs both covered, so "What
 * do crayfish eat?" or "Is it raining at the farm?" get the default reply.
 */
const MINIMUM_WORD_COVERAGE = 0.6;
/**
 * In the fallback reply, the farm name links to the farm's Facebook page
 * (the same page as FARM.facebook in app/utils/site.ts). The chat window
 * highlights this text inside the answer and opens the link in a new tab.
 */
const FALLBACK_CONTACT = Object.freeze({
  text: "Boss Gudo A.R.C. Aqua Farm",
  href: "https://www.facebook.com/profile.php?id=61575088857931",
});

/**
 * Words that say nothing about the topic: question words, greetings and
 * filler. They are ignored both in matching and when counting how much of a
 * question an FAQ covers.
 */
const GENERIC_WORDS = new Set([
  "a",
  "akin",
  "ako",
  "am",
  "an",
  "and",
  "ang",
  "any",
  "are",
  "ask",
  "at",
  "ate",
  "ba",
  "be",
  "by",
  "can",
  "cost",
  "costs",
  "could",
  "did",
  "do",
  "does",
  "for",
  "from",
  "get",
  "good",
  "has",
  "have",
  "hello",
  "hey",
  "hi",
  "how",
  "i",
  "if",
  "im",
  "in",
  "is",
  "it",
  "just",
  "ka",
  "kayo",
  "know",
  "ko",
  "kuya",
  "lang",
  "like",
  "ma",
  "maam",
  "magkano",
  "mam",
  "me",
  "meron",
  "mo",
  "much",
  "my",
  "naman",
  "near",
  "need",
  "ng",
  "nga",
  "ninyo",
  "niyo",
  "of",
  "ok",
  "okay",
  "on",
  "or",
  "our",
  "pa",
  "please",
  "pls",
  "po",
  "price",
  "prices",
  "sa",
  "sir",
  "so",
  "some",
  "still",
  "tell",
  "thank",
  "thanks",
  "that",
  "the",
  "there",
  "this",
  "to",
  "us",
  "want",
  "was",
  "we",
  "were",
  "what",
  "when",
  "where",
  "which",
  "who",
  "why",
  "will",
  "with",
  "would",
  "you",
  "your",
  "yung",
]);

export function normalizeChatMessage(value) {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function getMeaningfulWords(value) {
  return normalizeChatMessage(value)
    .split(" ")
    .filter((word) => word && !GENERIC_WORDS.has(word));
}

function compareStrings(left, right) {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function getFaqId(faq) {
  return String(faq._id ?? faq.id ?? "");
}

function containsWholePhrase(message, phrase) {
  const phraseIndex = message.indexOf(phrase);
  return (
    phraseIndex !== -1 &&
    (phraseIndex === 0 || message[phraseIndex - 1] === " ") &&
    (phraseIndex + phrase.length === message.length ||
      message[phraseIndex + phrase.length] === " ")
  );
}

/** "juveniles" for the keyword "juvenile". */
function isPluralOf(word, keywordWord) {
  return (
    keywordWord.length >= 4 &&
    word.length > keywordWord.length &&
    word.length <= keywordWord.length + 2 &&
    word.startsWith(keywordWord) &&
    word.endsWith("s")
  );
}

/** "crayfi" for the keyword "crayfish", or the other way round. */
function isPartialOf(word, keywordWord) {
  return (
    keywordWord.length >= 5 &&
    word.length >= 5 &&
    (word.includes(keywordWord) || keywordWord.includes(word))
  );
}

/** How one message word matches one keyword word: "exact", "partial" or "". */
function compareWords(word, keywordWord) {
  if (word === keywordWord || isPluralOf(word, keywordWord)) return "exact";
  if (isPartialOf(word, keywordWord)) return "partial";
  return "";
}

function getKeywordWordMatch(messageWords, keywordWord) {
  let match = "";
  for (const word of messageWords) {
    const wordMatch = compareWords(word, keywordWord);
    if (wordMatch === "exact") return "exact";
    if (wordMatch) match = wordMatch;
  }
  return match;
}

/**
 * The share of the message's distinct meaningful words that appear in the
 * FAQ's keywords or question.
 */
function getWordCoverage(messageWords, faq) {
  const faqWords = new Set(getMeaningfulWords(faq.question));
  for (const keyword of Array.isArray(faq.keywords) ? faq.keywords : []) {
    if (typeof keyword !== "string") continue;
    for (const word of getMeaningfulWords(keyword)) faqWords.add(word);
  }
  const distinctWords = [...new Set(messageWords)];
  const covered = distinctWords.filter((word) =>
    [...faqWords].some((faqWord) => compareWords(word, faqWord) !== ""),
  );
  return covered.length / distinctWords.length;
}

function getExactKeywordScore(matchedWords) {
  if (matchedWords.size > 1) return 40;
  if (matchedWords.size === 1) return 25;
  return 0;
}

function getKeywordScore(messageWords, messagePhrase, keywords) {
  let phraseScore = 0;
  const matchedWords = new Set();
  const partialWords = new Set();

  for (const keyword of keywords) {
    if (typeof keyword !== "string") continue;
    const keywordWords = getMeaningfulWords(keyword);
    if (keywordWords.length === 0) continue;

    if (
      keywordWords.length > 1 &&
      containsWholePhrase(messagePhrase, keywordWords.join(" "))
    ) {
      phraseScore = 60;
    }

    for (const keywordWord of keywordWords) {
      const match = getKeywordWordMatch(messageWords, keywordWord);
      if (match === "exact") {
        matchedWords.add(keywordWord);
      } else if (match === "partial") {
        partialWords.add(keywordWord);
      }
    }
  }

  const wordScore =
    getExactKeywordScore(matchedWords) + partialWords.size * 10;
  return Math.max(phraseScore, wordScore);
}

/**
 * Words that ask how much something costs. "how much", "price", "cost" and
 * "magkano" are generic words that never match a topic on their own, so the
 * price question is detected here instead.
 */
const PRICE_WORDS = new Set([
  "amount",
  "cost",
  "costs",
  "fee",
  "fees",
  "halaga",
  "magkano",
  "presyo",
  "price",
  "prices",
  "pricing",
  "rate",
  "rates",
]);

/** Whether normalized text asks about price ("how much", "price", "magkano"…). */
function asksAboutPrice(normalizedText) {
  return (
    containsWholePhrase(normalizedText, "how much") ||
    normalizedText.split(" ").some((word) => PRICE_WORDS.has(word))
  );
}

/** Whether an FAQ's question or keywords are about price. */
function faqIsAboutPrice(faq) {
  const keywords = Array.isArray(faq.keywords) ? faq.keywords : [];
  return [faq.question, ...keywords].some(
    (text) => typeof text === "string" && asksAboutPrice(normalizeChatMessage(text)),
  );
}

function scoreFaqMatch(message, faq) {
  if (faq.active === false || typeof faq.question !== "string") {
    return 0;
  }

  const normalizedMessage = normalizeChatMessage(message);
  const normalizedQuestion = normalizeChatMessage(faq.question);
  const messageWords = getMeaningfulWords(message);
  if (messageWords.length === 0) {
    return 0;
  }
  if (normalizedMessage === normalizedQuestion) {
    return 100;
  }

  // A price question is answered only by an FAQ about prices: with no price
  // list saved, "How much crayfish?" must not get the ARC description.
  if (asksAboutPrice(normalizedMessage) && !faqIsAboutPrice(faq)) {
    return 0;
  }

  const messagePhrase = messageWords.join(" ");
  const questionWords = getMeaningfulWords(faq.question);
  const questionPhrase = normalizeChatMessage(faq.question);
  const score = getKeywordScore(messageWords, messagePhrase, faq.keywords);

  if (
    questionWords.length > 0 &&
    containsWholePhrase(normalizedMessage, questionPhrase)
  ) {
    return Math.max(score, 80);
  }

  // Shared keywords are not enough when most of the question is about
  // something the FAQ does not cover.
  return getWordCoverage(messageWords, faq) >= MINIMUM_WORD_COVERAGE ? score : 0;
}

/**
 * Breaks a tie between FAQs with the same score: the one whose question shares
 * more words with the message wins, question words included. "What is
 * crayfish?" then gets "What is ARC…?" rather than "How much crayfish?", and
 * "How much is the down payment?" gets "How much is the required down
 * payment?" rather than "Do you require a down payment?".
 */
function countSharedQuestionWords(messageWords, question) {
  if (typeof question !== "string") return 0;
  const questionWords = new Set(normalizeChatMessage(question).split(" "));
  let shared = 0;
  for (const word of questionWords) {
    if (word && messageWords.has(word)) shared += 1;
  }
  return shared;
}

export function findBestFaqMatch(message, faqs) {
  if (typeof message !== "string" || !Array.isArray(faqs)) {
    return null;
  }

  const allWords = new Set(normalizeChatMessage(message).split(" "));
  const meaningfulWords = getMeaningfulWords(message);
  return faqs
    .map((faq) => ({ faq, score: scoreFaqMatch(message, faq) }))
    .filter(({ score }) => score >= MINIMUM_MATCH_SCORE)
    .map((match) => ({
      ...match,
      coverage: getWordCoverage(meaningfulWords, match.faq),
      sharedWords: countSharedQuestionWords(allWords, match.faq.question),
    }))
    .sort((left, right) => {
      const scoreOrder = right.score - left.score;
      if (scoreOrder !== 0) return scoreOrder;
      // "Is the down payment refundable?" goes to the FAQ that also has
      // "refundable" as a keyword.
      const coverageOrder = right.coverage - left.coverage;
      if (coverageOrder !== 0) return coverageOrder;
      const sharedOrder = right.sharedWords - left.sharedWords;
      if (sharedOrder !== 0) return sharedOrder;
      const questionOrder = compareStrings(
        normalizeChatMessage(left.faq.question),
        normalizeChatMessage(right.faq.question),
      );
      if (questionOrder !== 0) return questionOrder;
      return compareStrings(getFaqId(left.faq), getFaqId(right.faq));
    })
    .map(({ faq }) => faq)[0] ?? null;
}

export function getChatbotResponse(message, faqs) {
  const matchedFaq = findBestFaqMatch(message, faqs);
  if (!matchedFaq || typeof matchedFaq.answer !== "string") {
    return {
      matched: false,
      answer: FALLBACK_ANSWER,
      highlight: { ...FALLBACK_CONTACT },
    };
  }
  const response = {
    matched: true,
    answer: matchedFaq.answer,
    faqId: getFaqId(matchedFaq),
  };
  if (
    matchedFaq.link &&
    typeof matchedFaq.link.label === "string" &&
    typeof matchedFaq.link.href === "string"
  ) {
    response.link = {
      label: matchedFaq.link.label,
      href: matchedFaq.link.href,
    };
  }
  return response;
}

export { FALLBACK_ANSWER, FALLBACK_CONTACT, MINIMUM_MATCH_SCORE, MINIMUM_WORD_COVERAGE };
