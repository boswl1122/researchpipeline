import axios from "axios";
import * as cheerio from "cheerio";
import { ResearchQuery, RawSource, PipelineError } from "./types";

/**
 * Build search URLs for multiple providers/engines.
 * In production you'd use proper API keys; here we scrape public search pages
 * and also support plugging in a custom search function.
 */

const USER_AGENT =
  "Mozilla/5.0 (compatible; BoswellResearchBot/1.0; +https://github.com/boswell)";

const DEFAULT_MAX_SOURCES = 30;

/** Builds a set of search queries tailored to the subject type. */
function buildSearchQueries(query: ResearchQuery): string[] {
  const { subject, subjectType } = query;
  const type = subjectType ?? "auto";

  const base = [subject];

  if (type === "person" || type === "auto") {
    base.push(
      `"${subject}" biography`,
      `"${subject}" interview`,
      `"${subject}" news`,
    );
  }
  if (type === "company" || type === "auto") {
    base.push(
      `"${subject}" company`,
      `"${subject}" press release`,
      `"${subject}" SEC filing`,
      `"${subject}" news`,
    );
  }

  return [...new Set(base)];
}

/** Scrape Google search results page and extract links. */
async function scrapeGoogleResults(
  searchTerm: string,
  numResults: number,
): Promise<RawSource[]> {
  const url = `https://www.google.com/search?q=${encodeURIComponent(searchTerm)}&num=${numResults}`;

  const response = await axios.get(url, {
    headers: { "User-Agent": USER_AGENT },
    timeout: 15_000,
  });

  const $ = cheerio.load(response.data);
  const results: RawSource[] = [];

  $("div.g").each((_i, el) => {
    const anchor = $(el).find("a").first();
    const href = anchor.attr("href");
    const title = $(el).find("h3").first().text().trim();
    const snippet = $(el).find("div.VwiC3b, div[data-sncf]").first().text().trim();

    if (href && href.startsWith("http") && title) {
      results.push({
        url: href,
        title,
        snippet: snippet || "",
        provider: "google",
        searchQuery: searchTerm,
        fetchedAt: new Date().toISOString(),
      });
    }
  });

  return results;
}

/** Scrape Bing search results as a fallback/supplement. */
async function scrapeBingResults(
  searchTerm: string,
  numResults: number,
): Promise<RawSource[]> {
  const url = `https://www.bing.com/search?q=${encodeURIComponent(searchTerm)}&count=${numResults}`;

  const response = await axios.get(url, {
    headers: { "User-Agent": USER_AGENT },
    timeout: 15_000,
  });

  const $ = cheerio.load(response.data);
  const results: RawSource[] = [];

  $("li.b_algo").each((_i, el) => {
    const anchor = $(el).find("h2 a").first();
    const href = anchor.attr("href");
    const title = anchor.text().trim();
    const snippet = $(el).find("p").first().text().trim();

    if (href && href.startsWith("http") && title) {
      results.push({
        url: href,
        title,
        snippet: snippet || "",
        provider: "bing",
        searchQuery: searchTerm,
        fetchedAt: new Date().toISOString(),
      });
    }
  });

  return results;
}

/** Deduplicate sources by URL. */
function deduplicateSources(sources: RawSource[]): RawSource[] {
  const seen = new Set<string>();
  return sources.filter((s) => {
    const normalized = s.url.replace(/\/$/, "").toLowerCase();
    if (seen.has(normalized)) return false;
    seen.add(normalized);
    return true;
  });
}

export interface FetchResult {
  sources: RawSource[];
  errors: PipelineError[];
}

/**
 * Main fetch function: queries multiple search engines, deduplicates, and
 * returns raw sources for the given research query.
 */
export async function fetchSources(query: ResearchQuery): Promise<FetchResult> {
  const maxSources = query.maxSources ?? DEFAULT_MAX_SOURCES;
  const searchQueries = buildSearchQueries(query);
  const perQueryLimit = Math.ceil(maxSources / searchQueries.length);
  const allSources: RawSource[] = [];
  const errors: PipelineError[] = [];

  const fetchers = [scrapeGoogleResults, scrapeBingResults];

  for (const searchTerm of searchQueries) {
    for (const fetcher of fetchers) {
      try {
        const results = await fetcher(searchTerm, perQueryLimit);
        allSources.push(...results);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        errors.push({
          stage: "fetch",
          message: `Search failed for "${searchTerm}": ${message}`,
        });
      }
    }
  }

  const deduplicated = deduplicateSources(allSources).slice(0, maxSources);

  return { sources: deduplicated, errors };
}

/**
 * Allows injecting custom sources (e.g. from an API or a local file)
 * so the rest of the pipeline can still process them.
 */
export function createManualSources(
  urls: string[],
  subject: string,
): RawSource[] {
  return urls.map((url) => ({
    url,
    title: subject,
    snippet: "",
    provider: "manual",
    fetchedAt: new Date().toISOString(),
  }));
}
