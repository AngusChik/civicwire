import { coverageMatch, findPlace } from "./geo.mjs";

export const radiusChoices = [5, 10, 25, 50, 100, 250, 500];

export function resolveArea(id, radius, includeBroad = true) {
  if (typeof id !== "string" || !id || id.length > 90 || !radiusChoices.includes(Number(radius))) return null;
  const center = findPlace(id);
  if (!center) return null;
  return {center, radiusKm:Number(radius), includeBroad};
}

export function areaKey(area) {
  return area ? `${area.center.id}:${area.radiusKm}:${area.includeBroad ? 1 : 0}` : "canada";
}

export function areaLabel(area) {
  return area ? `${area.radiusKm} km around ${area.center.name}, ${area.center.province}` : "Canada-wide";
}

export function filterPublishedFeed(feed, area) {
  if (!area) return feed;
  const items = [];
  for (const item of feed.items) {
    const coverage = coverageMatch(item, area);
    if (coverage.type === "local" || (area.includeBroad && coverage.type === "broad")) {
      items.push({...item, coverage});
    }
  }
  return {...feed, area, items, areaCheckedAt:feed.checkedAt};
}
