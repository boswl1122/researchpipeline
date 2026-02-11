import { Command } from "commander";
import * as fs from "fs";
import * as path from "path";
import { runPipeline, PipelineOptions } from "./pipeline";
import { ResearchQuery } from "./types";
import { renderDocumentAsMarkdown, renderDocumentAsJson } from "./formatter";

const program = new Command();

program
  .name("boswell-research")
  .description("Research pipeline: fetch, filter, clean, and format sources about a person or company")
  .version("1.0.0");

program
  .command("research")
  .description("Run the full research pipeline for a given subject")
  .argument("<subject>", "The person or company name to research")
  .option("-t, --type <type>", "Subject type: person, company, or auto", "auto")
  .option("-m, --max-sources <n>", "Maximum sources to fetch", "30")
  .option("--min-score <score>", "Minimum reputation score (0-100)", "40")
  .option("--min-tier <tier>", "Minimum reputation tier: tier1, tier2, tier3 (deprecated, use --min-score)")
  .option("--min-relevance <score>", "Minimum relevance score (0-1)", "0.3")
  .option("--locale <locale>", "Locale hint for boosting regional sources (e.g. \"New Orleans, LA\")")
  .option("--trade-pubs <domains...>", "Additional domains to treat as gold-standard for this run")
  .option("-o, --output <dir>", "Output directory for documents", "./output")
  .option("-f, --format <fmt>", "Output format: markdown, json, both", "markdown")
  .option("--urls <urls...>", "Skip search and use these URLs directly")
  .option("--concurrency <n>", "Max concurrent page fetches", "5")
  .action(async (subject: string, opts) => {
    const query: ResearchQuery = {
      subject,
      subjectType: opts.type as ResearchQuery["subjectType"],
      maxSources: parseInt(opts.maxSources, 10),
      locale: opts.locale,
    };

    const pipelineOpts: PipelineOptions = {
      filterOptions: {
        minScore: opts.minTier ? undefined : parseInt(opts.minScore, 10),
        minTier: opts.minTier,
        minRelevance: parseFloat(opts.minRelevance),
        locale: opts.locale,
        tradePubDomains: opts.tradePubs,
      },
      cleanConcurrency: parseInt(opts.concurrency, 10),
      manualUrls: opts.urls,
      onStageComplete: (stage, message) => {
        console.log(`[${stage.toUpperCase()}] ${message}`);
      },
    };

    const effectiveMinScore = opts.minTier
      ? { tier1: 80, tier2: 60, tier3: 40 }[opts.minTier as string] ?? 40
      : parseInt(opts.minScore, 10);

    console.log(`\nBoswell Research Pipeline`);
    console.log(`========================`);
    console.log(`Subject: ${subject}`);
    console.log(`Type: ${opts.type}`);
    console.log(`Max sources: ${opts.maxSources}`);
    console.log(`Min score: ${effectiveMinScore}${opts.minTier ? ` (from --min-tier ${opts.minTier})` : ""}`);
    if (opts.locale) console.log(`Locale: ${opts.locale}`);
    if (opts.tradePubs) console.log(`Trade pubs: ${opts.tradePubs.join(", ")}`);
    console.log(`Output: ${opts.output} (${opts.format})\n`);

    try {
      const result = await runPipeline(query, pipelineOpts);

      // Write documents to output directory.
      const outDir = path.resolve(opts.output);
      fs.mkdirSync(outDir, { recursive: true });

      for (const doc of result.documents) {
        const safeName = doc.source.domain.replace(/[^a-z0-9]/gi, "_");
        const baseFilename = `${safeName}_${doc.id.slice(0, 8)}`;

        if (opts.format === "markdown" || opts.format === "both") {
          const mdPath = path.join(outDir, `${baseFilename}.md`);
          fs.writeFileSync(mdPath, renderDocumentAsMarkdown(doc), "utf-8");
        }

        if (opts.format === "json" || opts.format === "both") {
          const jsonPath = path.join(outDir, `${baseFilename}.json`);
          fs.writeFileSync(jsonPath, renderDocumentAsJson(doc), "utf-8");
        }
      }

      // Write pipeline summary.
      const summaryPath = path.join(outDir, "_summary.json");
      const summary = {
        query: result.query,
        totalSourcesFetched: result.totalSourcesFetched,
        totalSourcesAfterFilter: result.totalSourcesAfterFilter,
        totalDocumentsProduced: result.totalDocumentsProduced,
        errors: result.errors,
        startedAt: result.startedAt,
        completedAt: result.completedAt,
        documentFiles: result.documents.map((d) => ({
          id: d.id,
          title: d.source.title,
          domain: d.source.domain,
          tier: d.source.reputationTier,
          contentType: d.contentType,
          wordCount: d.metadata.wordCount,
        })),
      };
      fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2), "utf-8");

      // Print summary.
      console.log(`\n--- Pipeline Complete ---`);
      console.log(`Sources fetched:  ${result.totalSourcesFetched}`);
      console.log(`After filtering:  ${result.totalSourcesAfterFilter}`);
      console.log(`Documents output: ${result.totalDocumentsProduced}`);
      console.log(`Output directory: ${outDir}`);

      if (result.errors.length > 0) {
        console.log(`\nWarnings/Errors (${result.errors.length}):`);
        for (const err of result.errors.slice(0, 10)) {
          console.log(`  [${err.stage}] ${err.message}`);
        }
        if (result.errors.length > 10) {
          console.log(`  ... and ${result.errors.length - 10} more`);
        }
      }
    } catch (err) {
      console.error("Pipeline failed:", err);
      process.exit(1);
    }
  });

program
  .command("list-tiers")
  .description("Show the domain reputation scoring system")
  .action(() => {
    console.log("Dynamic Reputation Scoring (0–100)");
    console.log("==================================\n");
    console.log("Score 100  — Gold-standard domains (curated list including Boswell regional sources)");
    console.log("Score 80   — .gov domains");
    console.log("Score 75   — .edu / .ac domains");
    console.log("Score 55   — .org / publication-pattern / news domains");
    console.log("Score 50   — Neutral baseline (everything not otherwise categorized)");
    console.log("Score 10   — Soft-blocked (content farms, SEO spam, AI aggregators)");
    console.log("Score 0    — Hard-blocked (never included)\n");
    console.log("Boosts:");
    console.log("  +15  Multi-provider cross-reference (Google + Bing)");
    console.log("  +10  Multi-query cross-reference");
    console.log("  +10  Locale match\n");
    console.log("Category mapping: 80-100=tier1, 60-79=tier2, 40-59=tier3, 0-39=unknown\n");
    console.log("Hard-blocked: pinterest, facebook, instagram, tiktok, reddit, quora, yelp, tripadvisor, youtube");
    console.log("Soft-blocked: content farms, SEO spam, AI aggregators, domain squatters, blogspot, medium, substack");
  });

program.parse();
