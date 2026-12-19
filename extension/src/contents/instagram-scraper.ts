import type { PlasmoCSConfig } from "plasmo";

import { BATCH_SIZE, MAX_BATCHES_PER_RUN, MAX_EMPTY_SCROLLS, SCROLL_DELAY_MAX_MS, SCROLL_DELAY_MIN_MS } from "../constants";
import type { ContentScriptMessage, IngestScrapedBatchMessage, IngestScrapedBatchResponse, ScrapeSavedBatchesResponse } from "../types";
import { computeJitterDelayMs, sleep } from "../utils/delay";
import { chunkUnseenPosts, detectAuthOrChallenge, extractSavedPostsFromDocument } from "../utils/instagram";

export const config: PlasmoCSConfig = {
  matches: ["https://www.instagram.com/*"],
  run_at: "document_idle",
};

let stopRequested = false;

async function sendBatchToBackground(urls: string[]): Promise<IngestScrapedBatchResponse | null> {
  const message: IngestScrapedBatchMessage = {
    type: "INGEST_SCRAPED_BATCH",
    urls,
  };
  return (await chrome.runtime.sendMessage(message).catch(() => null)) as IngestScrapedBatchResponse | null;
}

async function runScrapeLoop(options: { batchSize: number; maxBatches: number; maxEmptyScrolls: number }): Promise<ScrapeSavedBatchesResponse> {
  const seenIds = new Set<string>();
  let batchesSent = 0;
  let urlsSubmitted = 0;
  let queuedCount = 0;
  let deduplicatedCount = 0;
  let failedCount = 0;
  let emptyScrolls = 0;

  while (!stopRequested) {
    const issue = detectAuthOrChallenge(window.location.href, document);
    if (issue) {
      const mappedStatus = issue === "login_required" ? "auth_required" : "challenge";
      return {
        status: mappedStatus,
        stopReason: mappedStatus,
        batchesSent,
        urlsSubmitted,
        queuedCount,
        deduplicatedCount,
        failedCount,
      };
    }

    const visiblePosts = extractSavedPostsFromDocument(document);
    const batch = chunkUnseenPosts(visiblePosts, seenIds, options.batchSize);

    if (batch.length > 0) {
      emptyScrolls = 0;
      for (const post of batch) {
        seenIds.add(post.shortcode);
      }

      const urls = batch.map((post) => post.url);
      const workerReply = await sendBatchToBackground(urls);
      batchesSent += 1;
      urlsSubmitted += urls.length;

      if (!workerReply) {
        return {
          status: "error",
          stopReason: "worker_error",
          batchesSent,
          urlsSubmitted,
          queuedCount,
          deduplicatedCount,
          failedCount,
          error: "Background worker did not respond",
        };
      }

      if (!workerReply.ok) {
        if (workerReply.errorStatus === 401) {
          return {
            status: "unauthorized",
            stopReason: "unauthorized",
            batchesSent,
            urlsSubmitted,
            queuedCount,
            deduplicatedCount,
            failedCount,
            error: workerReply.error,
          };
        }
        if (workerReply.errorStatus === 429) {
          return {
            status: "rate_limited",
            stopReason: "rate_limited",
            batchesSent,
            urlsSubmitted,
            queuedCount,
            deduplicatedCount,
            failedCount,
            error: workerReply.error,
            retryAfterSeconds: workerReply.retryAfterSeconds,
          };
        }
        return {
          status: "error",
          stopReason: "worker_error",
          batchesSent,
          urlsSubmitted,
          queuedCount,
          deduplicatedCount,
          failedCount,
          error: workerReply.error ?? "Failed to ingest batch",
        };
      }

      if (workerReply.response) {
        queuedCount += workerReply.response.queuedCount;
        deduplicatedCount += workerReply.response.deduplicatedCount;
        failedCount += workerReply.response.failedCount;

        if (workerReply.response.allDeduplicated) {
          return {
            status: "done",
            stopReason: "all_deduplicated",
            batchesSent,
            urlsSubmitted,
            queuedCount,
            deduplicatedCount,
            failedCount,
          };
        }
      }

      if (workerReply.stop) {
        return {
          status: "stopped",
          stopReason: "stopped",
          batchesSent,
          urlsSubmitted,
          queuedCount,
          deduplicatedCount,
          failedCount,
        };
      }

      if (batchesSent >= options.maxBatches) {
        return {
          status: "done",
          stopReason: "max_batches",
          batchesSent,
          urlsSubmitted,
          queuedCount,
          deduplicatedCount,
          failedCount,
        };
      }
    } else {
      emptyScrolls += 1;
      if (emptyScrolls >= options.maxEmptyScrolls) {
        return {
          status: "done",
          stopReason: "empty_scrolls",
          batchesSent,
          urlsSubmitted,
          queuedCount,
          deduplicatedCount,
          failedCount,
        };
      }
    }

    if (stopRequested) {
      break;
    }

    window.scrollBy(0, window.innerHeight * 2);
    await sleep(computeJitterDelayMs(SCROLL_DELAY_MIN_MS, SCROLL_DELAY_MAX_MS));
  }

  return {
    status: "stopped",
    stopReason: "stopped",
    batchesSent,
    urlsSubmitted,
    queuedCount,
    deduplicatedCount,
    failedCount,
  };
}

chrome.runtime.onMessage.addListener((rawMessage: ContentScriptMessage, _sender, sendResponse) => {
  if (!rawMessage || typeof rawMessage !== "object" || !("type" in rawMessage)) {
    return;
  }

  if (rawMessage.type === "STOP_SCRAPE") {
    stopRequested = true;
    sendResponse({ ok: true });
    return;
  }

  if (rawMessage.type === "CHECK_AUTH") {
    const issue = detectAuthOrChallenge(window.location.href, document);
    sendResponse({ loggedIn: issue === null, issue });
    return;
  }

  if (rawMessage.type === "SCRAPE_SAVED_BATCHES") {
    stopRequested = false;
    const batchSize = rawMessage.batchSize ?? BATCH_SIZE;
    const maxBatches = rawMessage.maxBatches ?? MAX_BATCHES_PER_RUN;
    const maxEmptyScrolls = rawMessage.maxEmptyScrolls ?? MAX_EMPTY_SCROLLS;

    void runScrapeLoop({ batchSize, maxBatches, maxEmptyScrolls }).then(sendResponse);
    return true;
  }
});
