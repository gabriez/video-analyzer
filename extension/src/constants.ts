export const MIN_SYNC_INTERVAL_MINUTES = 30;
export const DEFAULT_SYNC_INTERVAL_MINUTES = 120;

export const BATCH_SIZE = 6;
export const MAX_BATCHES_PER_RUN = 3;
export const MAX_EMPTY_SCROLLS = 3;

export const SYNC_LOCK_TTL_MS = 5 * 60_000;
export const SYNC_ALARM_NAME = "instagram-saved-periodic-sync";

export const SCROLL_DELAY_MIN_MS = 1500;
export const SCROLL_DELAY_MAX_MS = 4500;

export const INSTAGRAM_BASE_URL = "https://www.instagram.com";
export const SAVED_POST_LINK_SELECTOR = 'a[href*="/p/"], a[href*="/reel/"], a[href*="/tv/"]';
