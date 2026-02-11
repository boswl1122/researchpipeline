import axios from "axios";
import * as cheerio from "cheerio";
import TurndownService from "turndown";
import { FilteredSource, CleanedContent, ContentType, ContentMetadata, PipelineError } from "./types";

const USER_AGENT =
  "Mozilla/5.0 (compatible; BoswellResearchBot/1.0; +https://github.com/boswell)";

const turndown = new TurndownService({
  headingStyle: "atx",
  codeBlockStyle: "fenced",
});

// Remove script, style, nav, footer, and other non-content elements.
const STRIP_SELECTORS = [
  "script",
  "style",
  "noscript",
  "nav",
  "footer",
  "header",
  "aside",
  "iframe",
  ".ad",
  ".ads",
  ".advertisement",
  ".social-share",
  ".comment",
  ".comments",
  ".sidebar",
  "#sidebar",
  ".cookie-banner",
  ".popup",
  ".modal",
  "[role='navigation']",
  "[role='banner']",
  "[role='complementary']",
];

/** Detect content type based on URL patterns and page content. */
function detectContentType(url: string, $: cheerio.CheerioAPI): ContentType {
  const urlLower = url.toLowerCase();

  if (urlLower.includes("sec.gov") || urlLower.includes("filing")) return "filing";
  if (urlLower.includes("press-release") || urlLower.includes("pressrelease") || urlLower.includes("prnewswire") || urlLower.includes("businesswire")) return "press_release";
  if (urlLower.includes("linkedin.com/in/") || urlLower.includes("/profile") || urlLower.includes("/about")) return "profile";
  if (urlLower.includes("twitter.com") || urlLower.includes("x.com")) return "social_media";

  // Check meta tags for article type.
  const ogType = $('meta[property="og:type"]').attr("content") || "";
  if (ogType === "article" || ogType === "news") return "article";

  return "article"; // default
}

/** Extract metadata from the page. */
function extractMetadata($: cheerio.CheerioAPI): Omit<ContentMetadata, "wordCount"> {
  const author =
    $('meta[name="author"]').attr("content") ||
    $('meta[property="article:author"]').attr("content") ||
    $('[rel="author"]').first().text().trim() ||
    undefined;

  const publishedDate =
    $('meta[property="article:published_time"]').attr("content") ||
    $('meta[name="date"]').attr("content") ||
    $("time[datetime]").first().attr("datetime") ||
    undefined;

  const lastModified =
    $('meta[property="article:modified_time"]').attr("content") ||
    undefined;

  const language =
    $("html").attr("lang") || undefined;

  const tagElements = $('meta[name="keywords"]').attr("content");
  const tags = tagElements
    ? tagElements.split(",").map((t) => t.trim()).filter(Boolean)
    : undefined;

  return { author, publishedDate, lastModified, language, tags };
}

/** Find the main content container in the page. */
function findMainContent($: cheerio.CheerioAPI): string {
  // Try common article/content selectors in priority order.
  const contentSelectors = [
    "article",
    '[role="main"]',
    "main",
    ".article-body",
    ".article-content",
    ".post-content",
    ".entry-content",
    ".story-body",
    "#article-body",
    ".content",
  ];

  for (const selector of contentSelectors) {
    const el = $(selector).first();
    if (el.length && el.text().trim().length > 200) {
      return el.html() || "";
    }
  }

  // Fallback: use the body.
  return $("body").html() || "";
}

/** Clean HTML and convert to markdown. */
function htmlToCleanMarkdown($: cheerio.CheerioAPI, rawHtml: string): string {
  // Load the content fragment and strip non-content elements.
  const $fragment = cheerio.load(rawHtml);
  for (const sel of STRIP_SELECTORS) {
    $fragment(sel).remove();
  }

  const cleanedHtml = $fragment.html() || "";
  let markdown = turndown.turndown(cleanedHtml);

  // Normalize whitespace: collapse 3+ newlines into 2.
  markdown = markdown.replace(/\n{3,}/g, "\n\n");
  // Remove lines that are only whitespace.
  markdown = markdown
    .split("\n")
    .map((l) => l.trimEnd())
    .join("\n")
    .trim();

  return markdown;
}

/** Fetch and clean a single source. */
export async function cleanSource(
  source: FilteredSource,
): Promise<CleanedContent> {
  const response = await axios.get(source.url, {
    headers: { "User-Agent": USER_AGENT },
    timeout: 20_000,
    maxRedirects: 5,
    // Accept text responses only.
    responseType: "text",
  });

  const html = response.data as string;
  const $ = cheerio.load(html);

  const contentType = detectContentType(source.url, $);
  const partialMeta = extractMetadata($);
  const mainHtml = findMainContent($);
  const body = htmlToCleanMarkdown($, mainHtml);

  const metadata: ContentMetadata = {
    ...partialMeta,
    wordCount: body.split(/\s+/).filter(Boolean).length,
  };

  return { source, contentType, body, metadata };
}

export interface CleanResult {
  cleaned: CleanedContent[];
  errors: PipelineError[];
}

/**
 * Clean all filtered sources concurrently (with a concurrency limit).
 */
export async function cleanSources(
  sources: FilteredSource[],
  concurrency = 5,
): Promise<CleanResult> {
  const cleaned: CleanedContent[] = [];
  const errors: PipelineError[] = [];

  // Process in batches to respect concurrency limit.
  for (let i = 0; i < sources.length; i += concurrency) {
    const batch = sources.slice(i, i + concurrency);
    const results = await Promise.allSettled(batch.map((s) => cleanSource(s)));

    for (let j = 0; j < results.length; j++) {
      const result = results[j];
      if (result.status === "fulfilled") {
        // Only keep documents that have meaningful content.
        if (result.value.body.length >= 100) {
          cleaned.push(result.value);
        } else {
          errors.push({
            stage: "clean",
            url: batch[j].url,
            message: "Content too short after cleaning (< 100 chars)",
          });
        }
      } else {
        errors.push({
          stage: "clean",
          url: batch[j].url,
          message: result.reason?.message || String(result.reason),
        });
      }
    }
  }

  return { cleaned, errors };
}
