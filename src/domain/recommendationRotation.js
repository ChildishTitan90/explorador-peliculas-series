import { keyOf } from "../presentation/moviePresentation.js";

function shuffle(items, random) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

export function nextRecommendationBatch(candidates, shown = [], random = Math.random) {
  const unique = [...new Map(candidates.map(item => [keyOf(item), item])).values()];
  const keys = new Set(unique.map(keyOf));
  const visited = new Set(shown.filter(key => keys.has(key)));
  let remaining = unique.filter(item => !visited.has(keyOf(item)));
  const restarted = remaining.length === 0 && unique.length > 0;
  if (restarted) {
    visited.clear();
    remaining = unique;
  }
  const queues = ["movie", "tv"].map(kind =>
    shuffle(remaining.filter(item => item.media_type === kind), random));
  const items = [];
  while (items.length < 12 && queues.some(queue => queue.length)) {
    for (const queue of queues) {
      if (queue.length && items.length < 12) items.push(queue.shift());
    }
  }
  for (const item of items) visited.add(keyOf(item));
  return { items, shown: [...visited], exhausted: visited.size === unique.length, restarted };
}
