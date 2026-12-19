// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import {
  buildCanonicalPostUrl,
  buildSavedPostsUrl,
  chunkUnseenPosts,
  detectAuthOrChallenge,
  extractSavedPostsFromDocument,
  extractShortcode,
  sanitizeInstagramUsername,
} from "../utils/instagram";

describe("extractShortcode", () => {
  it("extracts shortcodes from /p/, /reel/, and /tv/ paths and full URLs", () => {
    expect(extractShortcode("/p/ABC_123-xyz/")).toBe("ABC_123-xyz");
    expect(extractShortcode("https://www.instagram.com/reel/ReelCode99/?igsh=123")).toBe("ReelCode99");
    expect(extractShortcode("https://www.instagram.com/username/tv/TvItem42/")).toBe("TvItem42");
  });

  it("returns null for non-post URLs and empty strings", () => {
    expect(extractShortcode("")).toBeNull();
    expect(extractShortcode("https://www.instagram.com/explore/")).toBeNull();
    expect(extractShortcode("https://www.instagram.com/accounts/login/")).toBeNull();
    expect(extractShortcode("/stories/someone/12345/")).toBeNull();
  });
});

describe("buildCanonicalPostUrl", () => {
  it("builds canonical URLs for supported post types", () => {
    expect(buildCanonicalPostUrl("p", "AbC123")).toBe("https://www.instagram.com/p/AbC123/");
    expect(buildCanonicalPostUrl("reel", "Rl_99")).toBe("https://www.instagram.com/reel/Rl_99/");
    expect(buildCanonicalPostUrl("tv", "Tv-01")).toBe("https://www.instagram.com/tv/Tv-01/");
  });

  it("defaults unknown types to /p/ and rejects invalid shortcodes", () => {
    expect(buildCanonicalPostUrl("unknown", "Valid1")).toBe("https://www.instagram.com/p/Valid1/");
    expect(() => buildCanonicalPostUrl("p", "bad/code")).toThrow("Invalid Instagram shortcode");
    expect(() => buildCanonicalPostUrl("p", "   ")).toThrow("Invalid Instagram shortcode");
  });
});

describe("sanitizeInstagramUsername & buildSavedPostsUrl", () => {
  it("trims whitespace, strips leading @, and builds saved posts URL", () => {
    expect(sanitizeInstagramUsername("  @my.user_01  ")).toBe("my.user_01");
    expect(buildSavedPostsUrl("@my.user_01")).toBe("https://www.instagram.com/my.user_01/saved/all-posts/");
    expect(buildSavedPostsUrl("plainuser")).toBe("https://www.instagram.com/plainuser/saved/all-posts/");
  });

  it("rejects empty or invalid usernames", () => {
    expect(() => sanitizeInstagramUsername("")).toThrow("Invalid Instagram username");
    expect(() => sanitizeInstagramUsername("@@@")).toThrow("Invalid Instagram username");
    expect(() => buildSavedPostsUrl("bad/user?x=1")).toThrow("Invalid Instagram username");
  });
});

describe("extractSavedPostsFromDocument", () => {
  it("extracts unique posts in DOM order using CSS selectors", () => {
    document.body.innerHTML = `
      <main>
        <a href="/p/AAA111/">Post 1</a>
        <a href="https://www.instagram.com/reel/BBB222/?utm_source=ig">Reel 2</a>
        <a href="/p/AAA111/">Duplicate Post 1</a>
        <a href="/tv/CCC333/">TV 3</a>
        <a href="/explore/">Explore</a>
      </main>
    `;

    expect(extractSavedPostsFromDocument(document)).toEqual([
      { shortcode: "AAA111", type: "p", url: "https://www.instagram.com/p/AAA111/" },
      { shortcode: "BBB222", type: "reel", url: "https://www.instagram.com/reel/BBB222/" },
      { shortcode: "CCC333", type: "tv", url: "https://www.instagram.com/tv/CCC333/" },
    ]);
  });
});

describe("detectAuthOrChallenge", () => {
  it("returns null for a normal logged-in saved posts page", () => {
    document.body.innerHTML = `<main><a href="/p/AAA111/">Post</a></main>`;
    expect(detectAuthOrChallenge("https://www.instagram.com/user/saved/all-posts/", document)).toBeNull();
  });

  it("detects login_required from URL and from login form inputs", () => {
    document.body.innerHTML = "";
    expect(detectAuthOrChallenge("https://www.instagram.com/accounts/login/?next=/user/saved/", document)).toBe("login_required");

    document.body.innerHTML = `<form><input name="username" /><input name="password" /></form>`;
    expect(detectAuthOrChallenge("https://www.instagram.com/user/saved/all-posts/", document)).toBe("login_required");
  });

  it("detects challenge from URL and from checkpoint/captcha DOM elements", () => {
    document.body.innerHTML = "";
    expect(detectAuthOrChallenge("https://www.instagram.com/challenge/action/123/", document)).toBe("challenge");

    document.body.innerHTML = `<iframe src="https://www.google.com/recaptcha/api2/anchor"></iframe>`;
    expect(detectAuthOrChallenge("https://www.instagram.com/user/saved/all-posts/", document)).toBe("challenge");
  });
});

describe("chunkUnseenPosts", () => {
  const posts = [
    { shortcode: "A1", type: "p" as const, url: "https://www.instagram.com/p/A1/" },
    { shortcode: "A2", type: "p" as const, url: "https://www.instagram.com/p/A2/" },
    { shortcode: "A2", type: "p" as const, url: "https://www.instagram.com/p/A2/" },
    { shortcode: "A3", type: "reel" as const, url: "https://www.instagram.com/reel/A3/" },
    { shortcode: "A4", type: "tv" as const, url: "https://www.instagram.com/tv/A4/" },
  ];

  it("excludes seen shortcodes, deduplicates within input, and caps at batchSize", () => {
    const seen = new Set(["A1"]);
    const batch = chunkUnseenPosts(posts, seen, 2);

    expect(batch.map((p) => p.shortcode)).toEqual(["A2", "A3"]);
    expect(seen.has("A2")).toBe(false);
  });

  it("returns empty array when batchSize <= 0", () => {
    expect(chunkUnseenPosts(posts, new Set(), 0)).toEqual([]);
  });
});
