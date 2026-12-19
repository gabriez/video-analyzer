import { describe, expect, it } from "vitest";

import { computeJitterDelayMs } from "../utils/delay";

describe("computeJitterDelayMs", () => {
  it("computes deterministic values with an injected RNG", () => {
    expect(computeJitterDelayMs(1500, 4500, () => 0)).toBe(1500);
    expect(computeJitterDelayMs(1500, 4500, () => 0.5)).toBe(3000);
    expect(computeJitterDelayMs(1500, 4500, () => 1)).toBe(4500);
  });

  it("clamps out-of-range RNG values to [minMs, maxMs]", () => {
    expect(computeJitterDelayMs(100, 200, () => -0.5)).toBe(100);
    expect(computeJitterDelayMs(100, 200, () => 1.5)).toBe(200);
  });

  it("throws on invalid bounds", () => {
    expect(() => computeJitterDelayMs(-1, 100)).toThrow("non-negative");
    expect(() => computeJitterDelayMs(500, 100)).toThrow("greater than or equal");
    expect(() => computeJitterDelayMs(Number.NaN, 100)).toThrow("finite");
  });
});
