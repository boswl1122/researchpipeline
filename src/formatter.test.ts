import { formatDocument, formatDocuments, renderDocumentAsMarkdown, renderDocumentAsJson } from "./formatter";
import { CleanedContent, FilteredSource } from "./types";

function makeCleanedContent(overrides: Partial<CleanedContent> = {}): CleanedContent {
  const source: FilteredSource = {
    url: "https://www.reuters.com/article/test-article",
    title: "Test Article About OpenAI",
    snippet: "A snippet about OpenAI",
    provider: "google",
    fetchedAt: "2024-01-15T10:00:00Z",
    reputation: { domain: "reuters.com", score: 100, category: "tier1", reason: "Major wire service" },
    relevanceScore: 0.95,
  };

  return {
    source,
    contentType: "article",
    body: "This is the cleaned article body about OpenAI and their latest developments in AI research.",
    metadata: {
      author: "Jane Reporter",
      publishedDate: "2024-01-15",
      wordCount: 15,
      language: "en",
      tags: ["AI", "OpenAI"],
    },
    ...overrides,
  };
}

describe("formatDocument", () => {
  it("creates a ResearchDocument with a unique id", () => {
    const doc = formatDocument(makeCleanedContent(), "OpenAI");
    expect(doc.id).toBeDefined();
    expect(doc.id.length).toBeGreaterThan(0);
  });

  it("preserves subject, source info, and content", () => {
    const doc = formatDocument(makeCleanedContent(), "OpenAI");
    expect(doc.subject).toBe("OpenAI");
    expect(doc.source.url).toBe("https://www.reuters.com/article/test-article");
    expect(doc.source.domain).toBe("reuters.com");
    expect(doc.source.reputationTier).toBe("tier1");
    expect(doc.body).toContain("OpenAI");
  });

  it("includes a generatedAt timestamp", () => {
    const doc = formatDocument(makeCleanedContent(), "OpenAI");
    expect(doc.generatedAt).toBeDefined();
    expect(new Date(doc.generatedAt).getTime()).not.toBeNaN();
  });
});

describe("formatDocuments", () => {
  it("formats multiple items", () => {
    const items = [makeCleanedContent(), makeCleanedContent()];
    const { documents, errors } = formatDocuments(items, "OpenAI");
    expect(documents).toHaveLength(2);
    expect(errors).toHaveLength(0);
  });

  it("each document gets a unique id", () => {
    const items = [makeCleanedContent(), makeCleanedContent()];
    const { documents } = formatDocuments(items, "OpenAI");
    expect(documents[0].id).not.toBe(documents[1].id);
  });
});

describe("renderDocumentAsMarkdown", () => {
  it("produces a markdown string with headers", () => {
    const doc = formatDocument(makeCleanedContent(), "OpenAI");
    const md = renderDocumentAsMarkdown(doc);
    expect(md).toContain("# Test Article About OpenAI");
    expect(md).toContain("## Source Information");
    expect(md).toContain("## Metadata");
    expect(md).toContain("## Content");
    expect(md).toContain("**Author:** Jane Reporter");
    expect(md).toContain("reuters.com");
  });
});

describe("renderDocumentAsJson", () => {
  it("produces valid JSON", () => {
    const doc = formatDocument(makeCleanedContent(), "OpenAI");
    const jsonStr = renderDocumentAsJson(doc);
    const parsed = JSON.parse(jsonStr);
    expect(parsed.id).toBe(doc.id);
    expect(parsed.subject).toBe("OpenAI");
  });
});
