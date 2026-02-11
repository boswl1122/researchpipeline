import { extractDomain, scoreDomain, computeRelevance, filterSources } from "./filter";
import { RawSource } from "./types";

describe("extractDomain", () => {
  it("extracts domain from a standard URL", () => {
    expect(extractDomain("https://www.nytimes.com/2024/article")).toBe("nytimes.com");
  });

  it("strips www prefix", () => {
    expect(extractDomain("https://www.bbc.com/news")).toBe("bbc.com");
  });

  it("handles subdomains", () => {
    expect(extractDomain("https://edition.cnn.com/story")).toBe("edition.cnn.com");
  });

  it("returns empty string for invalid URLs", () => {
    expect(extractDomain("not-a-url")).toBe("");
  });
});

describe("scoreDomain", () => {
  it("returns score 100 and tier1 for gold-standard domains", () => {
    const result = scoreDomain("reuters.com");
    expect(result.score).toBe(100);
    expect(result.category).toBe("tier1");
    expect(result.reason).toContain("wire service");
  });

  it("returns score 100 for subdomains of gold-standard domains", () => {
    const result = scoreDomain("edition.cnn.com");
    expect(result.score).toBe(100);
    expect(result.category).toBe("tier1");
  });

  it("returns score 100 for Boswell regional sources", () => {
    const nola = scoreDomain("nola.com");
    expect(nola.score).toBe(100);
    expect(nola.category).toBe("tier1");

    const bizno = scoreDomain("bizneworleans.com");
    expect(bizno.score).toBe(100);
    expect(bizno.category).toBe("tier1");

    const advocate = scoreDomain("theadvocate.com");
    expect(advocate.score).toBe(100);

    const bizjournals = scoreDomain("bizjournals.com");
    expect(bizjournals.score).toBe(100);

    const laweekly = scoreDomain("louisianaweekly.com");
    expect(laweekly.score).toBe(100);

    const illuminator = scoreDomain("louisianailluminator.com");
    expect(illuminator.score).toBe(100);

    const gambit = scoreDomain("gambitweekly.com");
    expect(gambit.score).toBe(100);
  });

  it("returns score 75 for .edu domains", () => {
    const result = scoreDomain("cs.someuniversity.edu");
    expect(result.score).toBe(75);
    expect(result.category).toBe("tier2");
    expect(result.reason).toContain("Educational");
  });

  it("returns score 80 for .gov domains", () => {
    const result = scoreDomain("data.gov");
    expect(result.score).toBe(80);
    expect(result.category).toBe("tier1");
  });

  it("returns score 50 (tier3) for unknown domains", () => {
    const result = scoreDomain("randomsite.xyz");
    expect(result.score).toBe(50);
    expect(result.category).toBe("tier3");
  });

  it("returns score 0 (unknown) for hard-blocked domains", () => {
    const result = scoreDomain("pinterest.com");
    expect(result.score).toBe(0);
    expect(result.category).toBe("unknown");
  });

  it("returns low score for soft-blocked domains", () => {
    const ehow = scoreDomain("ehow.com");
    expect(ehow.score).toBe(10);
    expect(ehow.category).toBe("unknown");
    expect(ehow.reason).toContain("Soft-blocked");

    const blogspot = scoreDomain("myblog.blogspot.com");
    expect(blogspot.score).toBe(10);
    expect(blogspot.category).toBe("unknown");
  });

  it("returns score 55 for .org domains", () => {
    const result = scoreDomain("somecharity.org");
    expect(result.score).toBe(55);
    expect(result.category).toBe("tier3");
  });

  it("returns score 55 for publication-pattern domains", () => {
    const result = scoreDomain("cityjournal.info");
    expect(result.score).toBe(55);
    expect(result.category).toBe("tier3");
  });
});

describe("computeRelevance", () => {
  const makeSource = (title: string, snippet: string): RawSource => ({
    url: "https://example.com",
    title,
    snippet,
    provider: "test",
    fetchedAt: new Date().toISOString(),
  });

  it("returns 1.0 for exact subject match", () => {
    const source = makeSource("OpenAI Company Profile", "All about OpenAI");
    expect(computeRelevance(source, "OpenAI")).toBe(1.0);
  });

  it("returns partial score for partial term matches", () => {
    const source = makeSource("Tech News Today", "Latest in technology");
    const score = computeRelevance(source, "Tech News Update");
    expect(score).toBeGreaterThan(0);
    expect(score).toBeLessThan(1);
  });

  it("returns 0 when no terms match", () => {
    const source = makeSource("Cooking Recipes", "How to bake a cake");
    expect(computeRelevance(source, "Quantum Computing")).toBe(0);
  });
});

describe("filterSources", () => {
  const makeSources = (): RawSource[] => [
    {
      url: "https://www.reuters.com/article/openai",
      title: "OpenAI News",
      snippet: "OpenAI announces new product",
      provider: "google",
      fetchedAt: new Date().toISOString(),
    },
    {
      url: "https://www.randomsite.xyz/openai",
      title: "OpenAI info",
      snippet: "Some info about OpenAI",
      provider: "google",
      fetchedAt: new Date().toISOString(),
    },
    {
      url: "https://www.pinterest.com/openai",
      title: "OpenAI pins",
      snippet: "OpenAI on Pinterest",
      provider: "bing",
      fetchedAt: new Date().toISOString(),
    },
    {
      url: "https://news.someuniversity.edu/openai-research",
      title: "OpenAI Research",
      snippet: "OpenAI research paper",
      provider: "google",
      fetchedAt: new Date().toISOString(),
    },
  ];

  it("filters out hard-blocked domains", () => {
    const { sources } = filterSources(makeSources(), "OpenAI", { minScore: 0 });
    const domains = sources.map((s) => extractDomain(s.url));
    expect(domains).not.toContain("pinterest.com");
  });

  it("filters out sources below minScore", () => {
    const { sources } = filterSources(makeSources(), "OpenAI", { minScore: 60 });
    // randomsite.xyz has score 50 (neutral baseline) which is below 60
    const domains = sources.map((s) => extractDomain(s.url));
    expect(domains).not.toContain("randomsite.xyz");
  });

  it("includes low-score sources when minScore is low enough", () => {
    const { sources } = filterSources(makeSources(), "OpenAI", { minScore: 40 });
    const domains = sources.map((s) => extractDomain(s.url));
    expect(domains).toContain("randomsite.xyz");
  });

  it("supports deprecated minTier for backward compatibility", () => {
    // minTier: "tier2" maps to minScore: 60
    const { sources } = filterSources(makeSources(), "OpenAI", { minTier: "tier2" });
    const domains = sources.map((s) => extractDomain(s.url));
    // randomsite.xyz is score 50 (<60), should be excluded
    expect(domains).not.toContain("randomsite.xyz");

    // minTier: "tier3" maps to minScore: 40
    const { sources: sources2 } = filterSources(makeSources(), "OpenAI", { minTier: "tier3" });
    const domains2 = sources2.map((s) => extractDomain(s.url));
    expect(domains2).toContain("randomsite.xyz");
  });

  it("sorts by score descending then relevance descending", () => {
    const { sources } = filterSources(makeSources(), "OpenAI", { minScore: 40 });
    expect(sources.length).toBeGreaterThan(0);
    // First result should be highest score (reuters = 100)
    expect(sources[0].reputation.score).toBe(100);
    expect(sources[0].reputation.category).toBe("tier1");
  });

  it("respects allowDomains override", () => {
    const { sources } = filterSources(makeSources(), "OpenAI", {
      minScore: 80,
      allowDomains: ["randomsite.xyz"],
    });
    const domains = sources.map((s) => extractDomain(s.url));
    expect(domains).toContain("randomsite.xyz");
  });

  it("respects blockDomains override", () => {
    const { sources } = filterSources(makeSources(), "OpenAI", {
      minScore: 40,
      blockDomains: ["reuters.com"],
    });
    const domains = sources.map((s) => extractDomain(s.url));
    expect(domains).not.toContain("reuters.com");
  });
});

describe("cross-reference boosting", () => {
  it("boosts score when domain appears from multiple providers", () => {
    const sources: RawSource[] = [
      {
        url: "https://example-news.com/article1",
        title: "OpenAI News",
        snippet: "OpenAI announces new product",
        provider: "google",
        searchQuery: "OpenAI",
        fetchedAt: new Date().toISOString(),
      },
      {
        url: "https://example-news.com/article2",
        title: "OpenAI Update",
        snippet: "OpenAI product update",
        provider: "bing",
        searchQuery: "OpenAI",
        fetchedAt: new Date().toISOString(),
      },
    ];

    const { sources: filtered } = filterSources(sources, "OpenAI", { minScore: 0 });
    // example-news.com has base score 55 (matches "news" pattern)
    // + 15 for multi-provider cross-reference = 70
    expect(filtered.length).toBeGreaterThan(0);
    expect(filtered[0].reputation.score).toBe(70);
    expect(filtered[0].reputation.category).toBe("tier2");
    expect(filtered[0].reputation.reason).toContain("multi-provider");
  });

  it("boosts score when domain appears across multiple queries", () => {
    const sources: RawSource[] = [
      {
        url: "https://example-news.com/article1",
        title: "OpenAI News",
        snippet: "OpenAI announces new product",
        provider: "google",
        searchQuery: "OpenAI company",
        fetchedAt: new Date().toISOString(),
      },
      {
        url: "https://example-news.com/article2",
        title: "OpenAI CEO",
        snippet: "OpenAI CEO interview",
        provider: "google",
        searchQuery: "OpenAI CEO interview",
        fetchedAt: new Date().toISOString(),
      },
    ];

    const { sources: filtered } = filterSources(sources, "OpenAI", { minScore: 0 });
    // example-news.com: base 55 + 10 multi-query = 65
    expect(filtered.length).toBeGreaterThan(0);
    expect(filtered[0].reputation.score).toBe(65);
    expect(filtered[0].reputation.reason).toContain("multi-query");
  });

  it("stacks provider and query boosts", () => {
    const sources: RawSource[] = [
      {
        url: "https://example-news.com/a1",
        title: "OpenAI News",
        snippet: "OpenAI product",
        provider: "google",
        searchQuery: "OpenAI company",
        fetchedAt: new Date().toISOString(),
      },
      {
        url: "https://example-news.com/a2",
        title: "OpenAI Update",
        snippet: "OpenAI update",
        provider: "bing",
        searchQuery: "OpenAI news",
        fetchedAt: new Date().toISOString(),
      },
    ];

    const { sources: filtered } = filterSources(sources, "OpenAI", { minScore: 0 });
    // example-news.com: base 55 + 15 (multi-provider) + 10 (multi-query) = 80
    expect(filtered[0].reputation.score).toBe(80);
    expect(filtered[0].reputation.category).toBe("tier1");
  });
});

describe("locale boosting", () => {
  it("boosts domains matching locale keywords", () => {
    const sources: RawSource[] = [
      {
        url: "https://nola-business-report.com/article",
        title: "OpenAI in New Orleans",
        snippet: "OpenAI opens office in New Orleans",
        provider: "google",
        fetchedAt: new Date().toISOString(),
      },
    ];

    const { sources: filtered } = filterSources(sources, "OpenAI", {
      minScore: 0,
      locale: "New Orleans, LA",
    });
    // nola-business-report.com: base 50 + 10 locale boost = 60
    expect(filtered.length).toBe(1);
    expect(filtered[0].reputation.score).toBe(60);
    expect(filtered[0].reputation.reason).toContain("locale match");
  });

  it("expands state abbreviations for locale matching", () => {
    const sources: RawSource[] = [
      {
        url: "https://louisiana-tech-news.com/article",
        title: "OpenAI in Louisiana",
        snippet: "OpenAI Louisiana operations",
        provider: "google",
        fetchedAt: new Date().toISOString(),
      },
    ];

    const { sources: filtered } = filterSources(sources, "OpenAI", {
      minScore: 0,
      locale: "New Orleans, LA",
    });
    // louisiana-tech-news.com: base 55 (matches "news" pattern) + 10 locale = 65
    expect(filtered.length).toBe(1);
    expect(filtered[0].reputation.score).toBe(65);
    expect(filtered[0].reputation.reason).toContain("locale match");
  });

  it("does not boost non-matching domains", () => {
    const sources: RawSource[] = [
      {
        url: "https://randomsite.xyz/article",
        title: "OpenAI info",
        snippet: "About OpenAI",
        provider: "google",
        fetchedAt: new Date().toISOString(),
      },
    ];

    const { sources: filtered } = filterSources(sources, "OpenAI", {
      minScore: 0,
      locale: "New Orleans, LA",
    });
    expect(filtered.length).toBe(1);
    expect(filtered[0].reputation.score).toBe(50);
  });
});

describe("tradePubDomains", () => {
  it("treats trade pub domains as gold-standard", () => {
    const sources: RawSource[] = [
      {
        url: "https://specialtrade.pub/article",
        title: "OpenAI Industry Report",
        snippet: "OpenAI industry analysis",
        provider: "google",
        fetchedAt: new Date().toISOString(),
      },
    ];

    const { sources: filtered } = filterSources(sources, "OpenAI", {
      minScore: 0,
      tradePubDomains: ["specialtrade.pub"],
    });

    expect(filtered.length).toBe(1);
    expect(filtered[0].reputation.score).toBe(100);
    expect(filtered[0].reputation.reason).toContain("trade publication override");
  });
});

describe("soft-blocked domains", () => {
  it("gives low score to content farms", () => {
    const sources: RawSource[] = [
      {
        url: "https://www.ehow.com/how-to-openai",
        title: "How to Use OpenAI",
        snippet: "Learn about OpenAI",
        provider: "google",
        fetchedAt: new Date().toISOString(),
      },
    ];

    // With default minScore (40), soft-blocked (score 10) gets filtered
    const { sources: filtered } = filterSources(sources, "OpenAI");
    expect(filtered.length).toBe(0);

    // With minScore 0, it comes through but with low score
    const { sources: filtered2 } = filterSources(sources, "OpenAI", { minScore: 0 });
    expect(filtered2.length).toBe(1);
    expect(filtered2[0].reputation.score).toBe(10);
    expect(filtered2[0].reputation.category).toBe("unknown");
  });
});
