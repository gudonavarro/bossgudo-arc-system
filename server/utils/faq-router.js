import express from "express";
import { createRequire } from "node:module";
import { FAQ_FIELDS, FAQ_STATUSES, listFaqs } from "./faq-queries.js";

const require = createRequire(import.meta.url);
const path = require("node:path");
const serverUtilsPath = (fileName) =>
  path.resolve(process.cwd(), "server", "utils", fileName);
const { createAuthenticationMiddleware } = require(
  serverUtilsPath("authenticate.js"),
);
const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;
const MAX_SEARCH_LENGTH = 100;
// A page on this website, such as /shop.
// eslint-disable-next-line no-control-regex -- control characters are refused on purpose
const SITE_PATH_PATTERN = /^\/(?!\/)[^\s\\\u0000-\u001f\u007f]*$/;
// eslint-disable-next-line no-control-regex -- control characters are refused on purpose
const UNSAFE_URL_CHARACTERS = /[\s\\\u0000-\u001f\u007f]/;

/**
 * A secure outside address, such as the farm's Facebook page. Only https
 * links with a host and no embedded username or password are accepted, so
 * javascript:, data:, plain http and similar addresses are refused.
 * Returns the normalized address, or null.
 */
function externalLinkHref(href) {
  if (UNSAFE_URL_CHARACTERS.test(href)) return null;
  try {
    const url = new URL(href);
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

function getErrorName(error) {
  return error instanceof Error ? error.name : "UnknownError";
}

function validateQuestion(question) {
  const value = typeof question === "string" ? question.trim() : "";
  if (!value || value.length > 300) {
    return {
      error: "Question is required and must be at most 300 characters.",
    };
  }
  return { value };
}

function validateAnswer(answer) {
  const value = typeof answer === "string" ? answer.trim() : "";
  if (!value || value.length > 5000) {
    return { error: "Answer is required and must be at most 5000 characters." };
  }
  return { value };
}

function validateKeywords(keywords) {
  if (!Array.isArray(keywords) || keywords.length === 0 || keywords.length > 30) {
    return { error: "Provide between 1 and 30 keywords." };
  }

  const values = [];
  const seenKeywords = new Set();
  for (const rawKeyword of keywords) {
    if (typeof rawKeyword !== "string") {
      return { error: "Each keyword must be text." };
    }
    const keyword = rawKeyword.trim();
    if (!keyword || keyword.length > 80) {
      return {
        error: "Each keyword is required and must be at most 80 characters.",
      };
    }
    const normalizedKeyword = keyword.toLowerCase();
    if (!seenKeywords.has(normalizedKeyword)) {
      seenKeywords.add(normalizedKeyword);
      values.push(keyword);
    }
  }
  return { value: values };
}

/** Reads the list query: optional search text and status filter. */
function parseFaqListQuery(query) {
  for (const key of ["search", "status"]) {
    if (query[key] !== undefined && typeof query[key] !== "string") {
      return { error: `${key} must be a single value.` };
    }
  }
  const search = (query.search ?? "").trim();
  if (search.length > MAX_SEARCH_LENGTH) {
    return { error: `Search must be at most ${MAX_SEARCH_LENGTH} characters.` };
  }
  const status = query.status ?? "all";
  if (!FAQ_STATUSES.includes(status)) {
    return { error: "Status must be all, active or inactive." };
  }
  return { value: { search, status } };
}

/**
 * Optional link shown with the answer: a label and either a page on this
 * site (/shop) or a secure outside address (https://...).
 */
function validateLink(link) {
  if (link === null) return { value: null };
  if (!link || typeof link !== "object" || Array.isArray(link)) {
    return { error: "Link must have a label and a page address." };
  }
  const label = typeof link.label === "string" ? link.label.trim() : "";
  const href = typeof link.href === "string" ? link.href.trim() : "";
  if (!label || label.length > 80) {
    return { error: "Link label is required and must be at most 80 characters." };
  }
  const error = "Link must be a page on this website, such as /shop, or a secure address starting with https://.";
  if (!href || href.length > 500) return { error };
  if (SITE_PATH_PATTERN.test(href)) return { value: { label, href } };
  const external = externalLinkHref(href);
  if (!external || external.length > 500) return { error };
  return { value: { label, href: external } };
}

function escapeRegExp(text) {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

/**
 * True when another FAQ already has this question (ignoring letter case and
 * extra spaces), so the same question is not saved twice.
 */
async function hasDuplicateQuestion(faqModel, question, excludeId) {
  const words = question.trim().split(/\s+/).map(escapeRegExp);
  const filter = { question: new RegExp(`^\\s*${words.join("\\s+")}\\s*$`, "i") };
  if (excludeId) filter._id = { $ne: excludeId };
  return Boolean(await faqModel.exists(filter));
}
const DUPLICATE_QUESTION_MESSAGE = "An FAQ with this question already exists. Edit that FAQ instead.";

function validateFaqInput(body, { partial = false } = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Provide FAQ details." };
  }

  const value = {};
  const fields = [
    ["question", validateQuestion],
    ["answer", validateAnswer],
    ["keywords", validateKeywords],
  ];
  for (const [field, validate] of fields) {
    if (partial && body[field] === undefined) continue;
    const validation = validate(body[field]);
    if (validation.error) return validation;
    value[field] = validation.value;
  }

  if (body.active !== undefined) {
    if (typeof body.active !== "boolean") {
      return { error: "Active must be a boolean." };
    }
    value.active = body.active;
  }
  if (body.link !== undefined) {
    const link = validateLink(body.link);
    if (link.error) return link;
    value.link = link.value;
  }
  if (partial && Object.keys(value).length === 0) {
    return { error: "Provide at least one FAQ field to update." };
  }

  return { value };
}

function createFaqRouter() {
  const router = express.Router();
  const authenticateAdmin = createAuthenticationMiddleware({
    requiredRole: "admin",
  });

  router.use(authenticateAdmin);
  router.use((_request, response, next) => {
    response.set("Cache-Control", "no-store");
    next();
  });

  router.get("/", async (request, response) => {
    const query = parseFaqListQuery(request.query);
    if (query.error) {
      return response.status(400).json({ error: query.error });
    }
    try {
      const { faqs, counts } = await listFaqs(request.faqModel, query.value);
      return response.status(200).json({ faqs, counts });
    } catch (error) {
      console.error("FAQ list request failed:", getErrorName(error));
      return response.status(503).json({
        error: "FAQ data is temporarily unavailable.",
      });
    }
  });

  router.get("/:id", async (request, response) => {
    const { id } = request.params;
    if (!OBJECT_ID_PATTERN.test(id)) {
      return response.status(400).json({ error: "Invalid FAQ id." });
    }

    try {
      const faq = await request.faqModel
        .findById(id)
        .select(FAQ_FIELDS)
        .lean();
      if (!faq) {
        return response.status(404).json({ error: "FAQ not found." });
      }
      return response.status(200).json({ faq });
    } catch (error) {
      console.error("FAQ lookup request failed:", getErrorName(error));
      return response.status(503).json({
        error: "FAQ data is temporarily unavailable.",
      });
    }
  });

  router.post("/", async (request, response) => {
    const validation = validateFaqInput(request.body);
    if (validation.error) {
      return response.status(400).json({ error: validation.error });
    }

    try {
      if (await hasDuplicateQuestion(request.faqModel, validation.value.question)) {
        return response.status(409).json({ error: DUPLICATE_QUESTION_MESSAGE });
      }
      const faq = await request.faqModel.create({
        ...validation.value,
        createdBy: request.authUser.id,
        updatedBy: request.authUser.id,
      });
      return response.status(201).json({ faq });
    } catch (error) {
      if (getErrorName(error) === "ValidationError") {
        return response.status(400).json({ error: "Invalid FAQ details." });
      }
      console.error("FAQ creation request failed:", getErrorName(error));
      return response.status(503).json({
        error: "FAQ data is temporarily unavailable.",
      });
    }
  });

  router.patch("/:id", async (request, response) => {
    const { id } = request.params;
    if (!OBJECT_ID_PATTERN.test(id)) {
      return response.status(400).json({ error: "Invalid FAQ id." });
    }
    const validation = validateFaqInput(request.body, { partial: true });
    if (validation.error) {
      return response.status(400).json({ error: validation.error });
    }

    try {
      if (
        validation.value.question &&
        (await hasDuplicateQuestion(request.faqModel, validation.value.question, id))
      ) {
        return response.status(409).json({ error: DUPLICATE_QUESTION_MESSAGE });
      }
      const faq = await request.faqModel.findByIdAndUpdate(
        id,
        {
          $set: {
            ...validation.value,
            updatedBy: request.authUser.id,
          },
        },
        { returnDocument: "after", runValidators: true },
      ).select(FAQ_FIELDS).lean();
      if (!faq) {
        return response.status(404).json({ error: "FAQ not found." });
      }
      return response.status(200).json({ faq });
    } catch (error) {
      if (getErrorName(error) === "ValidationError") {
        return response.status(400).json({ error: "Invalid FAQ details." });
      }
      console.error("FAQ update request failed:", getErrorName(error));
      return response.status(503).json({
        error: "FAQ data is temporarily unavailable.",
      });
    }
  });

  router.delete("/:id", async (request, response) => {
    const { id } = request.params;
    if (!OBJECT_ID_PATTERN.test(id)) {
      return response.status(400).json({ error: "Invalid FAQ id." });
    }

    try {
      const faq = await request.faqModel.findByIdAndDelete(id).lean();
      if (!faq) {
        return response.status(404).json({ error: "FAQ not found." });
      }
      return response.status(200).json({ message: "FAQ deleted." });
    } catch (error) {
      console.error("FAQ deletion request failed:", getErrorName(error));
      return response.status(503).json({
        error: "FAQ data is temporarily unavailable.",
      });
    }
  });

  router.use((_request, response) => {
    return response.status(404).json({ error: "Not found." });
  });

  return router;
}

export {
  createFaqRouter,
  hasDuplicateQuestion,
  parseFaqListQuery,
  validateFaqInput,
  validateLink,
};
