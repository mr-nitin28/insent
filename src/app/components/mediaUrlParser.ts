import type { MediaSnapshotItem } from "./types";

export function parsePastedMediaUrl(url: string, platform = "instagram"): MediaSnapshotItem {
  if (platform === "linkedin") {
    const urnMatch = url.match(/urn:li:(?:activity|share|ugcPost):[A-Za-z0-9_-]+/);
    const activitySlugMatch = url.match(/activity-(\d+)/);
    const id = urnMatch?.[0]
      ? urnMatch[0]
      : activitySlugMatch?.[1]
        ? `urn:li:activity:${activitySlugMatch[1]}`
        : url;

    return {
      id,
      permalink: url.startsWith("http")
        ? url
        : `https://www.linkedin.com/feed/update/${encodeURIComponent(id)}/`,
      caption: `LinkedIn Post (${id})`,
      mediaProductType: "POST",
    };
  }

  const match = url.match(/\/(p|reel|tv)\/([A-Za-z0-9_-]+)/);
  const identifier = match && match[2] ? match[2] : url;

  return {
    id: identifier,
    permalink: url.startsWith("http") ? url : `https://www.instagram.com/p/${identifier}/`,
    caption: `Custom Target (${identifier})`,
    mediaProductType: url.includes("/reel/") ? "REELS" : "FEED",
  };
}
