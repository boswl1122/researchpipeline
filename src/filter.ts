import { RawSource, FilteredSource, DomainReputation, PipelineError } from "./types";

/**
 * Tier 1 — Highly reputable, well-known sources.
 * Major news outlets, government sites, established business publications.
 */
const TIER1_DOMAINS: Record<string, string> = {
  "reuters.com": "Major wire service",
  "apnews.com": "Major wire service",
  "bbc.com": "Public broadcaster",
  "bbc.co.uk": "Public broadcaster",
  "nytimes.com": "Major newspaper of record",
  "washingtonpost.com": "Major newspaper",
  "wsj.com": "Major financial newspaper",
  "ft.com": "Major financial newspaper",
  "economist.com": "Major economics publication",
  "bloomberg.com": "Major financial news",
  "cnbc.com": "Major financial news",
  "forbes.com": "Major business publication",
  "fortune.com": "Major business publication",
  "harvard.edu": "Major university",
  "mit.edu": "Major university",
  "stanford.edu": "Major university",
  "sec.gov": "US Securities and Exchange Commission",
  "gov.uk": "UK Government",
  "europa.eu": "European Union",
  "who.int": "World Health Organization",
  "un.org": "United Nations",
  "nature.com": "Major scientific journal",
  "science.org": "Major scientific journal",
  "techcrunch.com": "Major tech publication",
  "wired.com": "Major tech publication",
  "theguardian.com": "Major newspaper",
  "npr.org": "Public radio",
  "pbs.org": "Public broadcasting",
  "cnn.com": "Major news network",
  "crunchbase.com": "Business data platform",
  "linkedin.com": "Professional network",
  "wikipedia.org": "Encyclopedia (verify independently)",
};

/**
 * Tier 2 — Generally reputable but may have editorial bias or
 * less rigorous fact-checking than Tier 1.
 */
const TIER2_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\.edu$/, reason: "Educational institution" },
  { pattern: /\.gov$/, reason: "Government domain" },
  { pattern: /\.gov\.[a-z]{2}$/, reason: "Government domain" },
  { pattern: /\.ac\.[a-z]{2}$/, reason: "Academic institution" },
  { pattern: /\.org$/, reason: "Non-profit / organization domain" },
  { pattern: /news/, reason: "News-related domain" },
  { pattern: /journal|review|times|post|herald|tribune/, reason: "Publication-style domain" },
];

/**
 * Blocklist — domains we never want to include.
 */
const BLOCKED_DOMAINS = new Set([
  "pinterest.com",
  "facebook.com",
  "instagram.com",
  "tiktok.com",
  "reddit.com",
  "quora.com",
  "yelp.com",
  "tripadvisor.com",
  "youtube.com",
]);

/** Extract the registrable domain from a URL. */
export function extractDomain(url: string): string {
  try {
    const hostname = new URL(url).hostname.replace(/^www\./, "");
    return hostname;
  } catch {
    return "";
  }
}

/** Score a domain's reputation. */
export function scoreDomain(domain: string): DomainReputation {
  if (BLOCKED_DOMAINS.has(domain)) {
    return { domain, category: "unknown", reason: "Blocked domain" };
  }

  // Check Tier 1 exact matches (also match subdomains like "edition.cnn.com").
  for (const [tier1Domain, reason] of Object.entries(TIER1_DOMAINS)) {
    if (domain === tier1Domain || domain.endsWith(`.${tier1Domain}`)) {
      return { domain, category: "tier1", reason };
    }
  }

  // Check Tier 2 patterns.
  for (const { pattern, reason } of TIER2_PATTERNS) {
    if (pattern.test(domain)) {
      return { domain, category: "tier2", reason };
    }
  }

  return { domain, category: "tier3", reason: "Unrecognized domain" };
}

/**
 * Compute a simple relevance score (0–1) based on how well the source
 * title/snippet match the research subject.
 */
export function computeRelevance(source: RawSource, subject: string): number {
  const subjectLower = subject.toLowerCase();
  const terms = subjectLower.split(/\s+/).filter((t) => t.length > 2);
  const text = `${source.title} ${source.snippet}`.toLowerCase();

  if (text.includes(subjectLower)) return 1.0;

  let matchedTerms = 0;
  for (const term of terms) {
    if (text.includes(term)) matchedTerms++;
  }

  return terms.length > 0 ? matchedTerms / terms.length : 0;
}

export interface FilterOptions {
  /** Minimum reputation tier to include. "tier1" = only tier1, "tier2" = tier1+tier2, "tier3" = all. */
  minTier?: "tier1" | "tier2" | "tier3";
  /** Minimum relevance score (0–1). */
  minRelevance?: number;
  /** Additional domains to always allow regardless of tier. */
  allowDomains?: string[];
  /** Additional domains to always block. */
  blockDomains?: string[];
}

const TIER_RANK: Record<string, number> = { tier1: 1, tier2: 2, tier3: 3, unknown: 4 };

export interface FilterResult {
  sources: FilteredSource[];
  errors: PipelineError[];
}

/**
 * Filter raw sources by domain reputation and relevance.
 */
export function filterSources(
  rawSources: RawSource[],
  subject: string,
  options: FilterOptions = {},
): FilterResult {
  const {
    minTier = "tier2",
    minRelevance = 0.3,
    allowDomains = [],
    blockDomains = [],
  } = options;

  const allowSet = new Set(allowDomains.map((d) => d.toLowerCase()));
  const blockSet = new Set(blockDomains.map((d) => d.toLowerCase()));
  const maxTierRank = TIER_RANK[minTier] ?? 3;

  const filtered: FilteredSource[] = [];
  const errors: PipelineError[] = [];

  for (const source of rawSources) {
    const domain = extractDomain(source.url);

    if (!domain) {
      errors.push({ stage: "filter", url: source.url, message: "Could not parse domain" });
      continue;
    }

    if (blockSet.has(domain) || BLOCKED_DOMAINS.has(domain)) {
      continue;
    }

    const reputation = scoreDomain(domain);
    const relevanceScore = computeRelevance(source, subject);

    // Allow explicitly allowed domains regardless of tier.
    const isAllowed = allowSet.has(domain);

    if (!isAllowed) {
      const tierRank = TIER_RANK[reputation.category] ?? 4;
      if (tierRank > maxTierRank) continue;
      if (relevanceScore < minRelevance) continue;
    }

    filtered.push({
      ...source,
      reputation,
      relevanceScore,
    });
  }

  // Sort by tier (best first), then by relevance descending.
  filtered.sort((a, b) => {
    const tierDiff = (TIER_RANK[a.reputation.category] ?? 4) - (TIER_RANK[b.reputation.category] ?? 4);
    if (tierDiff !== 0) return tierDiff;
    return b.relevanceScore - a.relevanceScore;
  });

  return { sources: filtered, errors };
}
