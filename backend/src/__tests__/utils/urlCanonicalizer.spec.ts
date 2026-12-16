import { describe, expect, it } from "vitest";

import { canonicalizeMediaUrl } from "../../utils/urlCanonicalizer.js";

describe("URL Canonicalizer", () => {
  it("should canonicalize YouTube watch, short youtu.be, and Shorts URLs", () => {
    expect(canonicalizeMediaUrl("https://youtu.be/dQw4w9WgXcQ?si=tracking123&t=42")).toEqual({
      platform: "youtube",
      canonicalUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    });

    expect(canonicalizeMediaUrl("https://m.youtube.com/watch?v=abc123&utm_source=share&feature=shared")).toEqual({
      platform: "youtube",
      canonicalUrl: "https://www.youtube.com/watch?v=abc123",
    });

    expect(canonicalizeMediaUrl("https://youtube.com/shorts/xyz789/?si=123")).toEqual({
      platform: "youtube",
      canonicalUrl: "https://www.youtube.com/shorts/xyz789",
    });
  });

  it("should canonicalize TikTok URLs and strip tracking params", () => {
    expect(canonicalizeMediaUrl("https://www.tiktok.com/@creator/video/1234567890?_t=abc&_r=1&is_from_webapp=1")).toEqual({
      platform: "tiktok",
      canonicalUrl: "https://www.tiktok.com/@creator/video/1234567890",
    });

    expect(canonicalizeMediaUrl("https://vm.tiktok.com/ZM12345/?_t=999")).toEqual({
      platform: "tiktok",
      canonicalUrl: "https://vm.tiktok.com/ZM12345",
    });
  });

  it("should canonicalize Instagram reel and post URLs", () => {
    expect(canonicalizeMediaUrl("https://instagram.com/reel/C12345/?igsh=MzRlODBiNWFlZA==")).toEqual({
      platform: "instagram",
      canonicalUrl: "https://www.instagram.com/reel/C12345",
    });

    expect(canonicalizeMediaUrl("https://www.instagram.com/p/C99999/?utm_source=ig_web_copy_link&img_index=2")).toEqual({
      platform: "instagram",
      canonicalUrl: "https://www.instagram.com/p/C99999",
    });
  });

  it("should canonicalize X / Twitter URLs", () => {
    expect(canonicalizeMediaUrl("https://twitter.com/user/status/1800000000?s=20&t=xyz&utm_campaign=test")).toEqual({
      platform: "x",
      canonicalUrl: "https://x.com/user/status/1800000000",
    });

    expect(canonicalizeMediaUrl("https://mobile.twitter.com/user/status/1800000000/")).toEqual({
      platform: "x",
      canonicalUrl: "https://x.com/user/status/1800000000",
    });
  });

  it("should reject empty or invalid URLs", () => {
    expect(() => canonicalizeMediaUrl("")).toThrow();
    expect(() => canonicalizeMediaUrl("not-a-url")).toThrow();
    expect(() => canonicalizeMediaUrl("ftp://example.com/file")).toThrow();
  });
});
