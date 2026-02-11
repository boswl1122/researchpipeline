import { ResearchQuery, PipelineResult, PipelineError } from "./types";
import { fetchSources, createManualSources } from "./fetcher";
import { filterSources, FilterOptions } from "./filter";
import { cleanSources } from "./cleaner";
import { formatDocuments } from "./formatter";

export interface PipelineOptions {
  /** Filter options for the reputation/relevance stage. */
  filterOptions?: FilterOptions;
  /** Concurrency limit for fetching page content. */
  cleanConcurrency?: number;
  /** If provided, skip the search stage and use these URLs directly. */
  manualUrls?: string[];
  /** Called after each stage completes so callers can track progress. */
  onStageComplete?: (stage: string, message: string) => void;
}

/**
 * Run the full research pipeline end-to-end:
 *   1. Fetch sources (search engines or manual URLs)
 *   2. Filter by reputation + relevance
 *   3. Scrape & clean each page
 *   4. Format into individual research documents
 */
export async function runPipeline(
  query: ResearchQuery,
  options: PipelineOptions = {},
): Promise<PipelineResult> {
  const startedAt = new Date().toISOString();
  const allErrors: PipelineError[] = [];
  const notify = options.onStageComplete ?? (() => {});

  // --- Stage 1: Fetch ---
  notify("fetch", `Searching for sources about "${query.subject}"...`);

  let rawSources;
  if (options.manualUrls?.length) {
    rawSources = createManualSources(options.manualUrls, query.subject);
  } else {
    const fetchResult = await fetchSources(query);
    rawSources = fetchResult.sources;
    allErrors.push(...fetchResult.errors);
  }

  notify("fetch", `Found ${rawSources.length} raw sources`);

  // --- Stage 2: Filter ---
  notify("filter", "Filtering sources by reputation and relevance...");

  // Merge locale from query into filter options if not already set.
  const filterOpts = { ...options.filterOptions };
  if (query.locale && !filterOpts.locale) {
    filterOpts.locale = query.locale;
  }

  const filterResult = filterSources(rawSources, query.subject, filterOpts);
  allErrors.push(...filterResult.errors);

  notify("filter", `${filterResult.sources.length} sources passed filters`);

  // --- Stage 3: Clean ---
  notify("clean", "Fetching and cleaning source content...");

  const cleanResult = await cleanSources(
    filterResult.sources,
    options.cleanConcurrency ?? 5,
  );
  allErrors.push(...cleanResult.errors);

  notify("clean", `Cleaned ${cleanResult.cleaned.length} sources`);

  // --- Stage 4: Format ---
  notify("format", "Formatting research documents...");

  const formatResult = formatDocuments(cleanResult.cleaned, query.subject);
  allErrors.push(...formatResult.errors);

  notify("format", `Produced ${formatResult.documents.length} documents`);

  const completedAt = new Date().toISOString();

  return {
    query,
    totalSourcesFetched: rawSources.length,
    totalSourcesAfterFilter: filterResult.sources.length,
    totalDocumentsProduced: formatResult.documents.length,
    documents: formatResult.documents,
    errors: allErrors,
    startedAt,
    completedAt,
  };
}
