import express from "express";
import * as path from "path";
import { runPipeline, PipelineOptions } from "./pipeline";
import { ResearchQuery, PipelineResult } from "./types";

const app = express();
app.use(express.json());

// Serve static frontend files.
app.use(express.static(path.join(__dirname, "..", "public")));

/** In-memory store for running and completed jobs. */
interface Job {
  id: string;
  status: "running" | "completed" | "failed";
  events: Array<{ stage: string; message: string; timestamp: string }>;
  result?: PipelineResult;
  error?: string;
}

const jobs = new Map<string, Job>();
let jobCounter = 0;

/**
 * POST /api/research
 * Start a new research pipeline job.
 * Body: { subject, subjectType?, maxSources?, minTier?, minRelevance?, urls?, concurrency? }
 * Returns: { jobId }
 */
app.post("/api/research", (req, res) => {
  const {
    subject,
    subjectType = "auto",
    maxSources = 30,
    minTier = "tier2",
    minRelevance = 0.3,
    urls,
    concurrency = 5,
  } = req.body;

  if (!subject || typeof subject !== "string" || subject.trim().length === 0) {
    res.status(400).json({ error: "subject is required" });
    return;
  }

  const jobId = `job_${++jobCounter}_${Date.now()}`;
  const job: Job = { id: jobId, status: "running", events: [] };
  jobs.set(jobId, job);

  const query: ResearchQuery = {
    subject: subject.trim(),
    subjectType,
    maxSources: Number(maxSources),
  };

  const pipelineOpts: PipelineOptions = {
    filterOptions: {
      minTier,
      minRelevance: Number(minRelevance),
    },
    cleanConcurrency: Number(concurrency),
    manualUrls: urls && Array.isArray(urls) ? urls : undefined,
    onStageComplete: (stage: string, message: string) => {
      job.events.push({ stage, message, timestamp: new Date().toISOString() });
    },
  };

  // Run pipeline in background — don't await.
  runPipeline(query, pipelineOpts)
    .then((result) => {
      job.status = "completed";
      job.result = result;
    })
    .catch((err) => {
      job.status = "failed";
      job.error = err instanceof Error ? err.message : String(err);
    });

  res.json({ jobId });
});

/**
 * GET /api/research/:jobId/events
 * SSE stream of pipeline progress events.
 * Sends all buffered events immediately, then polls for new ones.
 * Closes when the job completes or fails.
 */
app.get("/api/research/:jobId/events", (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) {
    res.status(404).json({ error: "Job not found" });
    return;
  }

  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });

  let sentCount = 0;

  const interval = setInterval(() => {
    // Send any new events.
    while (sentCount < job.events.length) {
      const event = job.events[sentCount];
      res.write(`data: ${JSON.stringify({ type: "progress", ...event })}\n\n`);
      sentCount++;
    }

    // If the job finished, send the final event and close.
    if (job.status === "completed") {
      res.write(`data: ${JSON.stringify({ type: "complete", result: job.result })}\n\n`);
      clearInterval(interval);
      res.end();
    } else if (job.status === "failed") {
      res.write(`data: ${JSON.stringify({ type: "error", error: job.error })}\n\n`);
      clearInterval(interval);
      res.end();
    }
  }, 200);

  // Clean up if the client disconnects.
  req.on("close", () => {
    clearInterval(interval);
  });
});

/**
 * GET /api/research/:jobId
 * Get the current state of a job (polling alternative to SSE).
 */
app.get("/api/research/:jobId", (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) {
    res.status(404).json({ error: "Job not found" });
    return;
  }

  res.json({
    id: job.id,
    status: job.status,
    events: job.events,
    result: job.status === "completed" ? job.result : undefined,
    error: job.error,
  });
});

// SPA fallback — serve index.html for any unmatched route.
app.get("/{*splat}", (_req, res) => {
  res.sendFile(path.join(__dirname, "..", "public", "index.html"));
});

const PORT = process.env.PORT ?? 3000;
app.listen(PORT, () => {
  console.log(`Boswell Research Pipeline — Frontend running at http://localhost:${PORT}`);
});
