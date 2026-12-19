/**
 * Returns a jittered integer delay in milliseconds within [minMs, maxMs].
 */
export function computeJitterDelayMs(minMs: number, maxMs: number, randomFn: () => number = Math.random): number {
  if (!Number.isFinite(minMs) || !Number.isFinite(maxMs)) {
    throw new Error("Delay bounds must be finite numbers");
  }
  if (minMs < 0 || maxMs < 0) {
    throw new Error("Delay bounds must be non-negative");
  }
  if (maxMs < minMs) {
    throw new Error("maxMs must be greater than or equal to minMs");
  }

  const sample = Math.min(1, Math.max(0, randomFn()));
  return Math.round(minMs + (maxMs - minMs) * sample);
}

/**
 * Resolves after the specified delay in milliseconds.
 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
