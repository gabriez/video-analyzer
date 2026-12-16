export type MediaPlatform = "youtube" | "tiktok" | "instagram" | "x" | "other";

export interface CanonicalizedUrl {
  platform: MediaPlatform;
  canonicalUrl: string;
}

const TRACKING_PARAMS = new Set([
  "fbclid",
  "gclid",
  "igshid",
  "igsh",
  "si",
  "ref",
  "ref_src",
  "ref_url",
  "is_from_webapp",
  "sender_device",
  "_t",
  "_r",
  "feature",
  "pp",
]);

function stripTrackingParams(url: URL, extraParamsToStrip: string[] = []): void {
  const extraSet = new Set(extraParamsToStrip);
  for (const key of [...url.searchParams.keys()]) {
    if (key.startsWith("utm_") || TRACKING_PARAMS.has(key) || extraSet.has(key)) {
      url.searchParams.delete(key);
    }
  }
}

/**
 * Normalizes social media and video URLs by stripping tracking parameters
 * and canonicalizing platform hostnames and path structures.
 */
export function canonicalizeMediaUrl(rawUrl: string): CanonicalizedUrl {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error("URL cannot be empty");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Unsupported URL protocol: ${parsed.protocol}`);
  }

  const host = parsed.hostname.toLowerCase();

  // YouTube
  if (host === "youtu.be" || host.endsWith(".youtube.com") || host === "youtube.com") {
    if (host === "youtu.be") {
      const videoId = parsed.pathname.replace(/^\/+/, "").split("/")[0];
      if (videoId) {
        return {
          platform: "youtube",
          canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
        };
      }
    }

    parsed.protocol = "https:";
    parsed.hostname = "www.youtube.com";
    stripTrackingParams(parsed);

    if (parsed.pathname === "/watch") {
      const videoId = parsed.searchParams.get("v");
      if (videoId) {
        return {
          platform: "youtube",
          canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
        };
      }
    }

    parsed.pathname = parsed.pathname.replace(/\/+$/, "") || "/";
    return {
      platform: "youtube",
      canonicalUrl: parsed.toString(),
    };
  }

  // TikTok
  if (host === "tiktok.com" || host.endsWith(".tiktok.com")) {
    parsed.protocol = "https:";
    if (host !== "vm.tiktok.com" && host !== "vt.tiktok.com") {
      parsed.hostname = "www.tiktok.com";
    }
    stripTrackingParams(parsed, ["t", "s"]);
    parsed.pathname = parsed.pathname.replace(/\/+$/, "") || "/";
    return {
      platform: "tiktok",
      canonicalUrl: parsed.toString(),
    };
  }

  // Instagram
  if (host === "instagram.com" || host.endsWith(".instagram.com") || host === "instagr.am") {
    parsed.protocol = "https:";
    parsed.hostname = "www.instagram.com";
    stripTrackingParams(parsed, ["img_index"]);
    parsed.pathname = parsed.pathname.replace(/\/+$/, "") || "/";
    return {
      platform: "instagram",
      canonicalUrl: parsed.toString(),
    };
  }

  // X / Twitter
  if (host === "x.com" || host.endsWith(".x.com") || host === "twitter.com" || host.endsWith(".twitter.com")) {
    parsed.protocol = "https:";
    parsed.hostname = "x.com";
    stripTrackingParams(parsed, ["s", "t"]);
    parsed.pathname = parsed.pathname.replace(/\/+$/, "") || "/";
    return {
      platform: "x",
      canonicalUrl: parsed.toString(),
    };
  }

  // Other URLs
  stripTrackingParams(parsed);
  return {
    platform: "other",
    canonicalUrl: parsed.toString(),
  };
}
