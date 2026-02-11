import { v4 as uuidv4 } from "uuid";
import { CleanedContent, ResearchDocument, PipelineError } from "./types";
import { extractDomain } from "./filter";

/**
 * Format a single cleaned content item into a structured ResearchDocument.
 */
export function formatDocument(
  content: CleanedContent,
  subject: string,
): ResearchDocument {
  return {
    id: uuidv4(),
    subject,
    source: {
      url: content.source.url,
      title: content.source.title,
      domain: extractDomain(content.source.url),
      reputationTier: content.source.reputation.category,
      reputationScore: content.source.reputation.score,
    },
    contentType: content.contentType,
    metadata: content.metadata,
    body: content.body,
    generatedAt: new Date().toISOString(),
  };
}

export interface FormatResult {
  documents: ResearchDocument[];
  errors: PipelineError[];
}

/**
 * Format all cleaned content into research documents.
 */
export function formatDocuments(
  cleanedItems: CleanedContent[],
  subject: string,
): FormatResult {
  const documents: ResearchDocument[] = [];
  const errors: PipelineError[] = [];

  for (const item of cleanedItems) {
    try {
      documents.push(formatDocument(item, subject));
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      errors.push({
        stage: "format",
        url: item.source.url,
        message,
      });
    }
  }

  return { documents, errors };
}

/**
 * Render a ResearchDocument as a self-contained markdown string
 * suitable for writing to a .md file.
 */
export function renderDocumentAsMarkdown(doc: ResearchDocument): string {
  const lines: string[] = [];

  lines.push(`# ${doc.source.title}`);
  lines.push("");
  lines.push("## Source Information");
  lines.push("");
  lines.push(`- **Subject:** ${doc.subject}`);
  lines.push(`- **URL:** ${doc.source.url}`);
  lines.push(`- **Domain:** ${doc.source.domain}`);
  lines.push(`- **Reputation Tier:** ${doc.source.reputationTier} (score: ${doc.source.reputationScore})`);
  lines.push(`- **Content Type:** ${doc.contentType}`);
  lines.push(`- **Document ID:** ${doc.id}`);
  lines.push(`- **Generated At:** ${doc.generatedAt}`);
  lines.push("");

  lines.push("## Metadata");
  lines.push("");
  if (doc.metadata.author) lines.push(`- **Author:** ${doc.metadata.author}`);
  if (doc.metadata.publishedDate) lines.push(`- **Published:** ${doc.metadata.publishedDate}`);
  if (doc.metadata.lastModified) lines.push(`- **Last Modified:** ${doc.metadata.lastModified}`);
  lines.push(`- **Word Count:** ${doc.metadata.wordCount}`);
  if (doc.metadata.language) lines.push(`- **Language:** ${doc.metadata.language}`);
  if (doc.metadata.tags?.length) lines.push(`- **Tags:** ${doc.metadata.tags.join(", ")}`);
  lines.push("");

  lines.push("## Content");
  lines.push("");
  lines.push(doc.body);
  lines.push("");

  return lines.join("\n");
}

/**
 * Render a ResearchDocument as a JSON string.
 */
export function renderDocumentAsJson(doc: ResearchDocument): string {
  return JSON.stringify(doc, null, 2);
}
