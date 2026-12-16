import type { transcribeAudio } from "../services/ai/sttService.js";
import type { analyzeVideoContext } from "../services/ai/visionService.js";
import type { downloadVideo } from "../services/media/downloader.js";
import type { extractAudio, extractFrames } from "../services/media/mediaExtractor.js";
import type { hasAudioStream } from "../services/media/mediaProbe.js";
import type { sendWebhookNotification } from "../services/notifications/webhookService.js";
import type { AiClients } from "./ai.js";
import type { IResumeDatabaseService } from "./database.js";
import type { Logger } from "./logger.js";

export interface JobProcessorServices {
  downloadVideo: typeof downloadVideo;
  hasAudioStream: typeof hasAudioStream;
  extractAudio: typeof extractAudio;
  transcribeAudio: typeof transcribeAudio;
  extractFrames: typeof extractFrames;
  analyzeVideoContext: typeof analyzeVideoContext;
  sendWebhookNotification: typeof sendWebhookNotification;
}

export interface ProcessJobOptions {
  databaseService?: IResumeDatabaseService;
  aiClients?: AiClients;
  tempDir?: string;
  services?: JobProcessorServices;
  logger?: Logger;
}

export interface WorkerDispatcherOptions {
  databaseService?: IResumeDatabaseService;
  aiClients?: AiClients;
  maxConcurrency?: number;
  tempDir?: string;
  services?: JobProcessorServices;
  pollIntervalMs?: number;
  logger?: Logger;
}
