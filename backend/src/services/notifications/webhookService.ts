import axios, { AxiosError } from "axios";

import type { DataSource } from "typeorm";

import { getConfig } from "../../config.js";
import { OAuthConnectionRepository } from "../../database/repositories/OAuthConnectionRepository.js";
import { logger as defaultLogger } from "../../logger.js";
import type { WebhookDeliveryOptions, WebhookDeliveryResult, WebhookPayload } from "../../types/webhook.js";

export class WebhookDeliveryError extends Error {
  constructor(
    message: string,
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = "WebhookDeliveryError";
  }
}

export type {
  WebhookDeliveryOptions,
  WebhookDeliveryResult,
  WebhookPayload,
} from "../../types/webhook.js";

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Calculates exponential backoff delay with random jitter.
 * Formula: min(maxDelay, baseDelay * 2^(attempt - 1)) + randomJitter(0, 1000)
 */
export function calculateBackoffDelay(attempt: number, baseDelayMs: number, maxDelayMs: number): number {
  const exponential = baseDelayMs * 2 ** (attempt - 1);
  const capped = Math.min(maxDelayMs, exponential);
  const jitter = Math.floor(Math.random() * 1000);
  return capped + jitter;
}

/**
 * Delivers the completed video analysis payload to the configured webhook endpoint.
 * Implements exponential backoff retry logic with jitter upon 4xx/5xx or network errors.
 *
 * @param payload Webhook data payload
 * @param options Delivery options (custom URL, headers, timeouts, or sleepFn for deterministic testing)
 * @returns WebhookDeliveryResult with success flag and total attempts
 * @throws WebhookDeliveryError when retries are exhausted or configuration is missing
 */
export async function sendWebhookNotification(payload: WebhookPayload, options: WebhookDeliveryOptions = {}): Promise<WebhookDeliveryResult> {
  const webhookLogger = defaultLogger.child({ context: "Webhook", jobId: payload.jobId });
  let webhookUrl = options.webhookUrl;
  let authHeader = options.authHeader;
  let authToken = options.authToken;

  if (!webhookUrl) {
    try {
      const config = getConfig();
      webhookUrl = config.WEBHOOK_URL;
      authHeader = authHeader ?? config.WEBHOOK_AUTH_HEADER;
      authToken = authToken ?? config.WEBHOOK_AUTH_TOKEN;
    } catch {
      // Allowed fallback if options provide overrides
    }
  }

  if (!webhookUrl) {
    throw new WebhookDeliveryError("Webhook delivery URL is not specified or configured in environment");
  }

  const maxAttempts = options.maxAttempts ?? 5;
  const baseDelayMs = options.baseDelayMs ?? 2000;
  const maxDelayMs = options.maxDelayMs ?? 300000;
  const requestTimeoutMs = options.requestTimeoutMs ?? 10000;
  const sleep = options.sleepFn ?? defaultSleep;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  if (authHeader && authToken) {
    headers[authHeader] = authToken;
  }

  let lastError: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      webhookLogger.debug(
        {
          attempt,
          maxAttempts,
          jobId: payload.jobId,
        },
        `Dispatching webhook notification attempt ${attempt}/${maxAttempts} to ${webhookUrl}`,
      );

      const response = await axios.post(webhookUrl, payload, {
        headers,
        timeout: requestTimeoutMs,
      });

      if (response.status >= 200 && response.status < 300) {
        webhookLogger.info(
          {
            attempt,
            statusCode: response.status,
            jobId: payload.jobId,
          },
          `Webhook successfully delivered to ${webhookUrl} on attempt ${attempt}/${maxAttempts}`,
        );
        return {
          success: true,
          attempts: attempt,
        };
      }
    } catch (error) {
      lastError = error;
      const attemptErrMsg = error instanceof AxiosError ? `${error.message} (HTTP ${error.response?.status ?? "N/A"})` : String(error);

      if (attempt < maxAttempts) {
        const delay = calculateBackoffDelay(attempt, baseDelayMs, maxDelayMs);
        webhookLogger.warn(
          {
            attempt,
            maxAttempts,
            delayMs: delay,
            jobId: payload.jobId,
          },
          `Webhook attempt ${attempt}/${maxAttempts} failed: ${attemptErrMsg}. Retrying in ${delay}ms...`,
        );
        await sleep(delay);
      }
    }
  }

  const errorMessage =
    lastError instanceof AxiosError
      ? `HTTP ${lastError.response?.status ?? "NETWORK_ERROR"}: ${lastError.message}`
      : lastError instanceof Error
        ? lastError.message
        : String(lastError);

  webhookLogger.error(
    {
      err: lastError,
      jobId: payload.jobId,
      attempts: maxAttempts,
      webhookUrl,
    },
    `Webhook delivery permanently failed after ${maxAttempts} attempts: ${errorMessage}`,
  );

  throw new WebhookDeliveryError(`Failed to deliver webhook to ${webhookUrl} after ${maxAttempts} attempts. Last error: ${errorMessage}`, lastError);
}

export interface AnalysisCompletedWebhookInput {
  userId: string;
  linkId: string;
  title: string | null;
  summaryTldr: string | null;
  githubPath: string | null;
  githubCommitSha: string | null;
  status: "completed" | "failed";
  errorMessage: string | null;
}

export interface AnalysisCompletedWebhookOptions {
  webhookUrl?: string;
  internalServiceKey?: string;
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  requestTimeoutMs?: number;
  sleepFn?: (ms: number) => Promise<void>;
  postFn?: (url: string, data: unknown, config: { headers: Record<string, string>; timeout: number }) => Promise<{ status: number }>;
}

/**
 * Resolves `telegram_chat_id` for the user from `oauth_connections` and delivers
 * `POST /webhook/analysis-completed` to n8n with `X-Internal-Service-Key` and exponential backoff.
 */
export async function sendAnalysisCompletedWebhook(
  dataSource: DataSource,
  input: AnalysisCompletedWebhookInput,
  options: AnalysisCompletedWebhookOptions = {},
): Promise<WebhookDeliveryResult & { skipped?: boolean }> {
  const connectionRepo = new OAuthConnectionRepository(dataSource);
  const tgConn = await connectionRepo.findByUserAndProvider(input.userId, "telegram");
  const telegramChatId = tgConn?.externalId ?? null;

  if (!telegramChatId) {
    return { success: true, attempts: 0, skipped: true };
  }

  let webhookUrl = options.webhookUrl;
  let internalServiceKey = options.internalServiceKey;

  if (!webhookUrl || !internalServiceKey) {
    try {
      const config = getConfig();
      webhookUrl = webhookUrl ?? config.WEBHOOK_URL;
      internalServiceKey = internalServiceKey ?? config.INTERNAL_SERVICE_KEY;
    } catch {
      // Options may override in tests
    }
  }

  if (!webhookUrl) {
    return { success: true, attempts: 0, skipped: true };
  }

  const targetUrl = webhookUrl.endsWith("/webhook/analysis-completed") ? webhookUrl : `${webhookUrl.replace(/\/+$/, "")}/webhook/analysis-completed`;

  const maxAttempts = options.maxAttempts ?? 5;
  const baseDelayMs = options.baseDelayMs ?? 2000;
  const maxDelayMs = options.maxDelayMs ?? 300_000;
  const requestTimeoutMs = options.requestTimeoutMs ?? 10_000;
  const sleep = options.sleepFn ?? defaultSleep;
  const postFn = options.postFn ?? ((url, data, cfg) => axios.post(url, data, cfg));

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(internalServiceKey ? { "X-Internal-Service-Key": internalServiceKey } : {}),
  };

  const payload = {
    telegram_chat_id: telegramChatId,
    link_id: input.linkId,
    title: input.title,
    summary_tldr: input.summaryTldr,
    github_path: input.githubPath,
    github_commit_sha: input.githubCommitSha,
    status: input.status,
    error_message: input.errorMessage,
  };

  let lastError: unknown = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await postFn(targetUrl, payload, { headers, timeout: requestTimeoutMs });
      if (response.status >= 200 && response.status < 300) {
        return { success: true, attempts: attempt };
      }
      lastError = new Error(`Unexpected HTTP status ${response.status}`);
    } catch (error) {
      lastError = error;
    }

    if (attempt < maxAttempts) {
      const delay = calculateBackoffDelay(attempt, baseDelayMs, maxDelayMs);
      await sleep(delay);
    }
  }

  throw new WebhookDeliveryError(`Failed to deliver analysis-completed webhook to ${targetUrl} after ${maxAttempts} attempts`, lastError);
}
