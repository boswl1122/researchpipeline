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
  .option("--min-tier <tier>", "Minimum reputation tier: tier1, tier2, tier3", "tier2")
  .option("--min-relevance <score>", "Minimum relevance score (0-1)", "0.3")
  .option("-o, --output <dir>", "Output directory for documents", "./output")
  .option("-f, --format <fmt>", "Output format: markdown, json, both", "markdown")
  .option("--urls <urls...>", "Skip search and use these URLs directly")
  .option("--concurrency <n>", "Max concurrent page fetches", "5")
  .action(async (subject: string, opts) => {
    const query: ResearchQuery = {
      subject,
      subjectType: opts.type as ResearchQuery["subjectType"],
      maxSources: parseInt(opts.maxSources, 10),
    };

    const pipelineOpts: PipelineOptions = {
      filterOptions: {
        minTier: opts.minTier,
        minRelevance: parseFloat(opts.minRelevance),
      },
      cleanConcurrency: parseInt(opts.concurrency, 10),
      manualUrls: opts.urls,
      onStageComplete: (stage, message) => {
        console.log(`[${stage.toUpperCase()}] ${message}`);
      },
    };

    console.log(`\nBoswell Research Pipeline`);
    console.log(`========================`);
    console.log(`Subject: ${subject}`);
    console.log(`Type: ${opts.type}`);
    console.log(`Max sources: ${opts.maxSources}`);
    console.log(`Min tier: ${opts.minTier}`);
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
  .description("Show the domain reputation tier lists")
  .action(() => {
    console.log("Tier 1 (Highly Reputable) — Major outlets, government, academic institutions");
    console.log("Tier 2 (Generally Reputable) — .edu, .gov, .org, news-pattern domains");
    console.log("Tier 3 (Unverified) — Everything else that isn't blocked");
    console.log("\nBlocked: pinterest, facebook, instagram, tiktok, reddit, quora, yelp, tripadvisor, youtube");
  });

program.parse();
