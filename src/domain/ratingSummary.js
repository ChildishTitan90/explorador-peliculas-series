// Las notas generales se conservan como respaldo de las temporadas sin episodios calificados.
function seasonGroups(entries, seriesId) {
  const groups = new Map();
  for (const entry of entries) {
    const item = entry.item;
    if (!["season", "episode"].includes(item.media_type) || item.seriesId !== seriesId || entry.score === null) continue;
    let group = groups.get(item.season);
    if (!group) {
      group = { season: item.season, generalScore: null, episodes: [] };
      groups.set(item.season, group);
    }
    if (item.media_type === "season") group.generalScore = entry.score;
    else group.episodes.push(entry.score);
  }
  return groups;
}

const average = scores => scores.length
  ? Math.round(scores.reduce((sum, score) => sum + score, 0) * 100 / scores.length) / 100 : null;

export function seasonRatingSummary(entries, seriesId, season) {
  const group = seasonGroups(entries, seriesId).get(season);
  const ratedEpisodes = group?.episodes.length || 0;
  const generalScore = group?.generalScore ?? null;
  return {
    generalScore, ratedEpisodes,
    score: ratedEpisodes ? average(group.episodes) : generalScore,
    source: ratedEpisodes ? "episodes" : generalScore !== null ? "season" : null,
  };
}

export function seriesRatingSummary(entries, seriesId) {
  const scores = [];
  let ratedEpisodes = 0;
  for (const group of seasonGroups(entries, seriesId).values()) {
    ratedEpisodes += group.episodes.length;
    if (group.episodes.length) scores.push(...group.episodes);
    else if (group.generalScore !== null) scores.push(group.generalScore);
  }
  return { score: average(scores), ratedEpisodes };
}

export function ratingSummaries(entries) {
  const ids = new Set(entries.filter(entry => ["season", "episode"].includes(entry.item.media_type)).map(entry => entry.item.seriesId));
  const seasonScores = [];
  const seriesScores = [];
  for (const seriesId of ids) {
    for (const season of seasonGroups(entries, seriesId).keys()) {
      seasonScores.push({ seriesId, season, ...seasonRatingSummary(entries, seriesId, season) });
    }
    seriesScores.push({ seriesId, ...seriesRatingSummary(entries, seriesId) });
  }
  seasonScores.sort((a, b) => a.seriesId - b.seriesId || a.season - b.season);
  return { seasonScores, seriesScores };
}
