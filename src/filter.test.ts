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
  it("returns tier1 for known reputable domains", () => {
    const result = scoreDomain("reuters.com");
    expect(result.category).toBe("tier1");
    expect(result.reason).toContain("wire service");
  });

  it("returns tier1 for subdomains of tier1 domains", () => {
    const result = scoreDomain("edition.cnn.com");
    expect(result.category).toBe("tier1");
  });

  it("returns tier2 for .edu domains", () => {
    const result = scoreDomain("cs.someuniversity.edu");
    expect(result.category).toBe("tier2");
    expect(result.reason).toContain("Educational");
  });

  it("returns tier2 for .gov domains", () => {
    const result = scoreDomain("data.gov");
    expect(result.category).toBe("tier2");
  });

  it("returns tier3 for unknown domains", () => {
    const result = scoreDomain("randomsite.xyz");
    expect(result.category).toBe("tier3");
  });

  it("returns unknown for blocked domains", () => {
    const result = scoreDomain("pinterest.com");
    expect(result.category).toBe("unknown");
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

  it("filters out blocked domains", () => {
    const { sources } = filterSources(makeSources(), "OpenAI");
    const domains = sources.map((s) => extractDomain(s.url));
    expect(domains).not.toContain("pinterest.com");
  });

  it("filters out tier3 when minTier is tier2", () => {
    const { sources } = filterSources(makeSources(), "OpenAI", { minTier: "tier2" });
    const tiers = sources.map((s) => s.reputation.category);
    expect(tiers).not.toContain("tier3");
  });

  it("includes tier3 when minTier is tier3", () => {
    const { sources } = filterSources(makeSources(), "OpenAI", { minTier: "tier3" });
    const tiers = sources.map((s) => s.reputation.category);
    expect(tiers).toContain("tier3");
  });

  it("sorts by tier then relevance", () => {
    const { sources } = filterSources(makeSources(), "OpenAI", { minTier: "tier3" });
    expect(sources.length).toBeGreaterThan(0);
    // First result should be tier1 (reuters)
    expect(sources[0].reputation.category).toBe("tier1");
  });

  it("respects allowDomains override", () => {
    const { sources } = filterSources(makeSources(), "OpenAI", {
      minTier: "tier1",
      allowDomains: ["randomsite.xyz"],
    });
    const domains = sources.map((s) => extractDomain(s.url));
    expect(domains).toContain("randomsite.xyz");
  });

  it("respects blockDomains override", () => {
    const { sources } = filterSources(makeSources(), "OpenAI", {
      minTier: "tier3",
      blockDomains: ["reuters.com"],
    });
    const domains = sources.map((s) => extractDomain(s.url));
    expect(domains).not.toContain("reuters.com");
  });
});
