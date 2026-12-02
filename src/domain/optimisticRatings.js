export function applyPendingRatings(confirmed, changes, userId) {
  let entries = confirmed;
  for (const change of changes) {
    if (change.userId !== userId) continue;
    const index = entries.findIndex(entry => entry.item.id === change.item.id
      && entry.item.media_type === change.item.media_type);
    const existing = index >= 0 ? entries[index] : null;
    if (!existing && change.remove) continue;
    const entry = existing || {
      id: "pending:" + change.item.media_type + ":" + change.item.id,
      item: change.item, favorite: false, watchlist: false, watchedAt: null,
      score: null, review: "", spoiler: false, date: null, sharedWith: [],
    };
    const updated = change.remove
      ? { ...entry, score: null, review: "", spoiler: false }
      : { ...entry, ...change.rating, watchedAt: entry.watchedAt || change.date,
          date: entry.date || change.date, watchlist: false };
    entries = index < 0 ? [updated, ...entries] : entries.map((row, i) => i === index ? updated : row);
  }
  return entries;
}
