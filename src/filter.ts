import { RawSource, FilteredSource, DomainReputation, PipelineError } from "./types";

// ---------------------------------------------------------------------------
// Gold-standard domains — automatically receive max score (100).
// These are the curated, hand-verified sources. Expanded to include
// Boswell-relevant regional, business-journal, and trade domains.
// ---------------------------------------------------------------------------
const GOLD_STANDARD_DOMAINS: Record<string, string> = {
  // Major wire services & newspapers
  "reuters.com": "Major wire service",
  "apnews.com": "Major wire service",
  "bbc.com": "Public broadcaster",
  "bbc.co.uk": "Public broadcaster",
  "nytimes.com": "Major newspaper of record",
  "washingtonpost.com": "Major newspaper",
  "wsj.com": "Major financial newspaper",
  "ft.com": "Major financial newspaper",
  "economist.com": "Major economics publication",
  "theguardian.com": "Major newspaper",
  "cnn.com": "Major news network",
  "npr.org": "Public radio",
  "pbs.org": "Public broadcasting",

  // Financial & business
  "bloomberg.com": "Major financial news",
  "cnbc.com": "Major financial news",
  "forbes.com": "Major business publication",
  "fortune.com": "Major business publication",

  // Government & international
  "sec.gov": "US Securities and Exchange Commission",
  "gov.uk": "UK Government",
  "europa.eu": "European Union",
  "who.int": "World Health Organization",
  "un.org": "United Nations",

  // Academic & scientific
  "harvard.edu": "Major university",
  "mit.edu": "Major university",
  "stanford.edu": "Major university",
  "nature.com": "Major scientific journal",
  "science.org": "Major scientific journal",

  // Tech publications
  "techcrunch.com": "Major tech publication",
  "wired.com": "Major tech publication",

  // Reference & professional
  "crunchbase.com": "Business data platform",
  "linkedin.com": "Professional network",
  "wikipedia.org": "Encyclopedia (verify independently)",

  // --- Boswell-relevant regional sources ---
  "nola.com": "New Orleans Times-Picayune / NOLA.com",
  "bizneworleans.com": "Biz New Orleans magazine",
  "theadvocate.com": "The Advocate (Baton Rouge / New Orleans)",
  "bizjournals.com": "American City Business Journals network",
  "louisianaweekly.com": "Louisiana Weekly",
  "louisianailluminator.com": "Louisiana Illuminator (nonprofit news)",
  "gambitweekly.com": "Gambit (New Orleans alt-weekly)",
};

// ---------------------------------------------------------------------------
// Hard-blocked domains — never included, period.
// Social media, UGC platforms, review sites.
// ---------------------------------------------------------------------------
const HARD_BLOCKED_DOMAINS = new Set([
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

// ---------------------------------------------------------------------------
// Soft-blocked patterns — content farms, SEO spam, AI aggregators, and
// expired-domain squatters. These get a heavy score penalty (-40) rather than
// an outright block, so they effectively disappear under default thresholds.
// ---------------------------------------------------------------------------
const SOFT_BLOCK_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  // Content farms & SEO spam
  { pattern: /ehow\.com$/, reason: "Content farm" },
  { pattern: /about\.com$/, reason: "Content farm" },
  { pattern: /hubpages\.com$/, reason: "Content farm" },
  { pattern: /buzzfeed\.com$/, reason: "Low-quality aggregator" },
  { pattern: /dailymail\.co\.uk$/, reason: "Tabloid with reliability concerns" },
  { pattern: /examiner\.com$/, reason: "Former content farm" },
  { pattern: /suite101\.com$/, reason: "Content farm" },
  { pattern: /articlesbase\.com$/, reason: "Content farm" },
  { pattern: /ezinearticles\.com$/, reason: "Content farm" },
  { pattern: /helium\.com$/, reason: "Content farm" },

  // AI-generated aggregator sites (pattern-based)
  { pattern: /\b(ai-?generated|auto-?blog|seo-?content)\b/i, reason: "AI aggregator pattern" },

  // Expired domain squatters / parking pages
  { pattern: /^(www\.)?parked/i, reason: "Parked domain" },
  { pattern: /domainmarket|hugedomains|afternic|sedo\.com$/i, reason: "Domain marketplace" },

  // Scraper / mirror sites
  { pattern: /\.blogspot\.com$/, reason: "User-generated blog platform" },
  { pattern: /medium\.com$/, reason: "Open publishing platform (variable quality)" },
  { pattern: /substack\.com$/, reason: "Open publishing platform (variable quality)" },
];

// ---------------------------------------------------------------------------
// Positive-signal patterns — boost base score for domains matching known
// reputable TLD or naming conventions.
// ---------------------------------------------------------------------------
const POSITIVE_SIGNAL_PATTERNS: Array<{ pattern: RegExp; baseScore: number; reason: string }> = [
  { pattern: /\.gov$/, baseScore: 80, reason: "Government domain" },
  { pattern: /\.gov\.[a-z]{2}$/, baseScore: 80, reason: "Government domain" },
  { pattern: /\.edu$/, baseScore: 75, reason: "Educational institution" },
  { pattern: /\.ac\.[a-z]{2}$/, baseScore: 75, reason: "Academic institution" },
  { pattern: /\.org$/, baseScore: 55, reason: "Non-profit / organization domain" },
  { pattern: /journal|review|times|post|herald|tribune/i, baseScore: 55, reason: "Publication-style domain" },
  { pattern: /news/i, baseScore: 55, reason: "News-related domain" },
];

// ---------------------------------------------------------------------------
// Locale keyword map — maps locale strings to sets of keywords that appear
// in regional source domains or names.
// ---------------------------------------------------------------------------
function buildLocaleKeywords(locale: string): string[] {
  const lower = locale.toLowerCase();
  const keywords: string[] = [];

  // Extract city/region/state tokens from the locale string.
  // e.g. "New Orleans, LA" → ["new orleans", "new", "orleans", "la", "louisiana", "nola"]
  const parts = lower.split(/[,;]+/).map((s) => s.trim()).filter(Boolean);
  for (const part of parts) {
    keywords.push(part);
    keywords.push(...part.split(/\s+/));
  }

  // Expand common state abbreviations to full names.
  const stateExpansions: Record<string, string[]> = {
    la: ["louisiana", "nola"],
    ny: ["new york", "nyc"],
    ca: ["california"],
    tx: ["texas"],
    fl: ["florida"],
    il: ["illinois", "chicago"],
    pa: ["pennsylvania", "philly"],
    ma: ["massachusetts", "boston"],
    ga: ["georgia", "atlanta"],
    wa: ["washington", "seattle"],
  };

  for (const part of parts) {
    const trimmed = part.trim();
    if (stateExpansions[trimmed]) {
      keywords.push(...stateExpansions[trimmed]);
    }
  }

  return [...new Set(keywords)].filter((k) => k.length > 1);
}

// ---------------------------------------------------------------------------
// Domain extraction
// ---------------------------------------------------------------------------
/** Extract the registrable domain from a URL. */
export function extractDomain(url: string): string {
  try {
    const hostname = new URL(url).hostname.replace(/^www\./, "");
    return hostname;
  } catch {
    return "";
  }
}

// ---------------------------------------------------------------------------
// Domain scoring — the core of the dynamic reputation system
// ---------------------------------------------------------------------------

/**
 * Derive a backward-compatible category label from a numeric score.
 *   80–100 → tier1 (excellent)
 *   60–79  → tier2 (good)
 *   40–59  → tier3 (fair)
 *   0–39   → unknown (low / penalized)
 */
function categoryFromScore(score: number): DomainReputation["category"] {
  if (score >= 80) return "tier1";
  if (score >= 60) return "tier2";
  if (score >= 40) return "tier3";
  return "unknown";
}

/**
 * Score a single domain's base reputation (before cross-reference or locale
 * boosts). Returns a DomainReputation with a numeric score 0–100.
 */
export function scoreDomain(domain: string): DomainReputation {
  // 1. Hard block check.
  if (HARD_BLOCKED_DOMAINS.has(domain)) {
    return { domain, score: 0, category: "unknown", reason: "Blocked domain" };
  }

  // 2. Gold-standard exact match (including subdomains like edition.cnn.com).
  for (const [goldDomain, reason] of Object.entries(GOLD_STANDARD_DOMAINS)) {
    if (domain === goldDomain || domain.endsWith(`.${goldDomain}`)) {
      return { domain, score: 100, category: "tier1", reason };
    }
  }

  // 3. Soft-block penalty check.
  for (const { pattern, reason } of SOFT_BLOCK_PATTERNS) {
    if (pattern.test(domain)) {
      const score = Math.max(0, 50 - 40); // 10
      return { domain, score, category: categoryFromScore(score), reason: `Soft-blocked: ${reason}` };
    }
  }

  // 4. Positive-signal patterns.
  for (const { pattern, baseScore, reason } of POSITIVE_SIGNAL_PATTERNS) {
    if (pattern.test(domain)) {
      return { domain, score: baseScore, category: categoryFromScore(baseScore), reason };
    }
  }

  // 5. Neutral baseline — everything else starts at 50.
  return { domain, score: 50, category: "tier3", reason: "No specific reputation signals" };
}

// ---------------------------------------------------------------------------
// Cross-reference frequency analysis
// ---------------------------------------------------------------------------

interface CrossRefStats {
  /** Number of distinct search providers that returned this domain. */
  providerCount: number;
  /** Number of distinct search queries that returned this domain. */
  queryCount: number;
}

/**
 * Analyze raw sources to compute cross-reference statistics per domain.
 * A domain appearing across multiple providers (Google + Bing) or multiple
 * queries is more likely to be genuinely relevant/reputable.
 */
function buildCrossRefMap(rawSources: RawSource[]): Map<string, CrossRefStats> {
  const domainProviders = new Map<string, Set<string>>();
  const domainQueries = new Map<string, Set<string>>();

  for (const source of rawSources) {
    const domain = extractDomain(source.url);
    if (!domain) continue;

    if (!domainProviders.has(domain)) domainProviders.set(domain, new Set());
    domainProviders.get(domain)!.add(source.provider);

    if (source.searchQuery) {
      if (!domainQueries.has(domain)) domainQueries.set(domain, new Set());
      domainQueries.get(domain)!.add(source.searchQuery);
    }
  }

  const result = new Map<string, CrossRefStats>();
  for (const domain of domainProviders.keys()) {
    result.set(domain, {
      providerCount: domainProviders.get(domain)!.size,
      queryCount: domainQueries.get(domain)?.size ?? 0,
    });
  }
  return result;
}

// ---------------------------------------------------------------------------
// Locale boost
// ---------------------------------------------------------------------------

/**
 * Compute a locale boost for a domain. If the domain name contains locale
 * keywords (e.g. "nola" in nola.com for locale "New Orleans, LA"), add points.
 */
function computeLocaleBoost(domain: string, localeKeywords: string[]): number {
  if (localeKeywords.length === 0) return 0;

  const domainLower = domain.toLowerCase();
  for (const keyword of localeKeywords) {
    if (domainLower.includes(keyword)) {
      return 10;
    }
  }
  return 0;
}

// ---------------------------------------------------------------------------
// Relevance scoring (unchanged logic, same API)
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Filter options & main filter function
// ---------------------------------------------------------------------------

export interface FilterOptions {
  /**
   * Minimum reputation score (0–100) to include a source.
   * Replaces the old tier-based filter. Default: 40 (allows anything
   * that isn't blocked or soft-blocked).
   */
  minScore?: number;
  /**
   * @deprecated Use minScore instead. Kept for backward compatibility.
   * Mapped: tier1→80, tier2→60, tier3→40.
   */
  minTier?: "tier1" | "tier2" | "tier3";
  /** Minimum relevance score (0–1). */
  minRelevance?: number;
  /** Additional domains to always allow regardless of score. */
  allowDomains?: string[];
  /** Additional domains to always block. */
  blockDomains?: string[];
  /** Locale hint for boosting regional sources (e.g. "New Orleans, LA"). */
  locale?: string;
  /** Additional domains to treat as gold-standard for this run. */
  tradePubDomains?: string[];
}

const TIER_TO_MIN_SCORE: Record<string, number> = { tier1: 80, tier2: 60, tier3: 40 };

export interface FilterResult {
  sources: FilteredSource[];
  errors: PipelineError[];
}

/**
 * Filter raw sources by dynamic reputation score and relevance.
 *
 * Scoring formula per domain:
 *   base score (from scoreDomain)
 *   + cross-reference provider boost  (+15 if ≥2 providers)
 *   + cross-reference query boost     (+10 if ≥2 queries)
 *   + locale boost                    (+10 if domain matches locale keywords)
 *   + trade-pub override              (set to 100 if in tradePubDomains)
 *   clamped to [0, 100]
 */
export function filterSources(
  rawSources: RawSource[],
  subject: string,
  options: FilterOptions = {},
): FilterResult {
  const {
    minScore: explicitMinScore,
    minTier,
    minRelevance = 0.3,
    allowDomains = [],
    blockDomains = [],
    locale,
    tradePubDomains = [],
  } = options;

  // Resolve effective minimum score.
  const minScore = explicitMinScore ?? (minTier ? TIER_TO_MIN_SCORE[minTier] ?? 40 : 40);

  const allowSet = new Set(allowDomains.map((d) => d.toLowerCase()));
  const blockSet = new Set(blockDomains.map((d) => d.toLowerCase()));
  const tradePubSet = new Set(tradePubDomains.map((d) => d.toLowerCase()));

  // Build cross-reference map.
  const crossRefMap = buildCrossRefMap(rawSources);

  // Build locale keywords.
  const localeKeywords = locale ? buildLocaleKeywords(locale) : [];

  const filtered: FilteredSource[] = [];
  const errors: PipelineError[] = [];

  // Track already-seen URLs to avoid duplicates in output.
  const seenUrls = new Set<string>();

  for (const source of rawSources) {
    const domain = extractDomain(source.url);

    if (!domain) {
      errors.push({ stage: "filter", url: source.url, message: "Could not parse domain" });
      continue;
    }

    // Deduplicate by URL.
    const normalizedUrl = source.url.replace(/\/$/, "").toLowerCase();
    if (seenUrls.has(normalizedUrl)) continue;
    seenUrls.add(normalizedUrl);

    // Hard block.
    if (blockSet.has(domain) || HARD_BLOCKED_DOMAINS.has(domain)) {
      continue;
    }

    // --- Compute dynamic score ---
    let reputation = scoreDomain(domain);
    let finalScore = reputation.score;
    const boostReasons: string[] = [];

    // Trade-pub override.
    if (tradePubSet.has(domain)) {
      finalScore = 100;
      boostReasons.push("trade publication override");
    }

    // Cross-reference boosts.
    const crossRef = crossRefMap.get(domain);
    if (crossRef) {
      if (crossRef.providerCount >= 2) {
        finalScore += 15;
        boostReasons.push("multi-provider cross-reference");
      }
      if (crossRef.queryCount >= 2) {
        finalScore += 10;
        boostReasons.push("multi-query cross-reference");
      }
    }

    // Locale boost.
    const localeBoost = computeLocaleBoost(domain, localeKeywords);
    if (localeBoost > 0) {
      finalScore += localeBoost;
      boostReasons.push("locale match");
    }

    // Clamp.
    finalScore = Math.min(100, Math.max(0, finalScore));

    // Build final reputation with boosts applied.
    const reason = boostReasons.length > 0
      ? `${reputation.reason} [+${boostReasons.join(", ")}]`
      : reputation.reason;

    reputation = {
      domain,
      score: finalScore,
      category: categoryFromScore(finalScore),
      reason,
    };

    const relevanceScore = computeRelevance(source, subject);

    // Allow explicitly allowed domains regardless of score.
    const isAllowed = allowSet.has(domain);

    if (!isAllowed) {
      if (finalScore < minScore) continue;
      if (relevanceScore < minRelevance) continue;
    }

    filtered.push({
      ...source,
      reputation,
      relevanceScore,
    });
  }

  // Sort by score descending (primary), then relevance descending (secondary).
  filtered.sort((a, b) => {
    const scoreDiff = b.reputation.score - a.reputation.score;
    if (scoreDiff !== 0) return scoreDiff;
    return b.relevanceScore - a.relevanceScore;
  });

  return { sources: filtered, errors };
}
