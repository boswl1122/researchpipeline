/** The initial query a user provides to the pipeline. */
export interface ResearchQuery {
  /** The person or company name to research. */
  subject: string;
  /** Optional category hint: "person" | "company" | "auto". Defaults to "auto". */
  subjectType?: "person" | "company" | "auto";
  /** Maximum number of sources to fetch before filtering. */
  maxSources?: number;
  /** Optional locale hint (e.g. "New Orleans, LA") to boost regional sources. */
  locale?: string;
}

/** A raw source discovered during the fetch stage. */
export interface RawSource {
  url: string;
  title: string;
  snippet: string;
  /** The search engine or provider that returned this result. */
  provider: string;
  /** The search query that produced this result (used for cross-reference scoring). */
  searchQuery?: string;
  fetchedAt: string;
}

/** Metadata extracted about a source's domain reputation. */
export interface DomainReputation {
  domain: string;
  /** Dynamic reputation score (0–100). */
  score: number;
  /** Derived category label for backward compatibility. */
  category: "tier1" | "tier2" | "tier3" | "unknown";
  /** Human-readable reason for the score assignment. */
  reason: string;
}

/** A source that passed the filtering stage. */
export interface FilteredSource extends RawSource {
  reputation: DomainReputation;
  relevanceScore: number;
}

/** Content types the pipeline can handle. */
export type ContentType = "article" | "press_release" | "profile" | "filing" | "social_media" | "other";

/** The result of scraping and cleaning a single source. */
export interface CleanedContent {
  source: FilteredSource;
  contentType: ContentType;
  /** The cleaned plain-text or markdown body. */
  body: string;
  /** Extracted metadata (author, date, etc). */
  metadata: ContentMetadata;
}

export interface ContentMetadata {
  author?: string;
  publishedDate?: string;
  lastModified?: string;
  wordCount: number;
  language?: string;
  tags?: string[];
}

/** A fully formatted research document ready for output. */
export interface ResearchDocument {
  id: string;
  subject: string;
  source: {
    url: string;
    title: string;
    domain: string;
    reputationTier: string;
    reputationScore: number;
  };
  contentType: ContentType;
  metadata: ContentMetadata;
  body: string;
  generatedAt: string;
}

/** Summary statistics for a pipeline run. */
export interface PipelineResult {
  query: ResearchQuery;
  totalSourcesFetched: number;
  totalSourcesAfterFilter: number;
  totalDocumentsProduced: number;
  documents: ResearchDocument[];
  errors: PipelineError[];
  startedAt: string;
  completedAt: string;
}

export interface PipelineError {
  stage: "fetch" | "filter" | "clean" | "format";
  url?: string;
  message: string;
}
