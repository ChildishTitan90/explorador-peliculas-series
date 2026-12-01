import movieData from "./data/recommendation-model.json" with { type: "json" };
import seriesData from "./data/recommendation-series-model.json" with { type: "json" };
import { seriesRatingSummary } from "../src/domain/ratingSummary.js";

const normalize = pairs => {
  const norm = Math.sqrt(pairs.reduce((sum, [, value]) => sum + value * value, 0));
  return norm ? pairs.map(([index, value]) => [index, value / norm]) : [];
};
const dot = (a, b) => {
  let i = 0, j = 0, total = 0;
  while (i < a.length && j < b.length) {
    if (a[i][0] === b[j][0]) total += a[i++][1] * b[j++][1];
    else if (a[i][0] < b[j][0]) i++;
    else j++;
  }
  return total;
};

function prepare(data, kind) {
  const p = data.preprocessing;
  const model = {
    data, kind, genreCount: p.genre_ids.length,
    genres: new Map(p.genre_ids.map((id, i) => [id, i])),
    keywords: new Map(p.keyword_ids.map((id, i) => [id, i])),
    vocabulary: new Map((data.overview_preprocessing?.vocabulary || []).map((word, i) => [word, i])),
    stopWords: new Set(data.overview_preprocessing?.stop_words || []),
    weights: data.ranking?.weights || { genres: 0.5, keywords: 0.5, overview: 0 },
    nearby: data.ranking?.nearby_clusters || 1,
  };
  model.items = (data.items || data.movies).map(raw => ({
    raw, vector: raw.vector, overview: raw.overview_vector || [],
    genres: normalize(raw.vector.filter(([i]) => i < model.genreCount)),
    keywords: normalize(raw.vector.filter(([i]) => i >= model.genreCount)),
  }));
  model.byId = new Map(model.items.map(item => [item.raw.id, item]));
  return model;
}
const models = { movie: prepare(movieData, "movie"), tv: prepare(seriesData, "tv") };

function overviewVector(model, text = "") {
  if (!model.vocabulary.size) return [];
  const tokens = (text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .match(/[a-z]{3,}/g) || []).filter(word => !model.stopWords.has(word));
  const counts = new Map();
  const add = word => {
    const index = model.vocabulary.get(word);
    if (index !== undefined) counts.set(index, (counts.get(index) || 0) + 1);
  };
  tokens.forEach((word, i) => {
    add(word);
    if (i + 1 < tokens.length) add(word + " " + tokens[i + 1]);
  });
  return normalize([...counts].map(([i, count]) => [
    i, (1 + Math.log(count)) * model.data.overview_preprocessing.idf[i],
  ]).sort((a, b) => a[0] - b[0]));
}

function reference(model, raw) {
  const known = model.byId.get(raw.id);
  if (known) return known;
  const genres = normalize([...new Set(raw.genre_ids || [])]
    .filter(id => model.genres.has(id)).map(id => [model.genres.get(id), 1])
    .sort((a, b) => a[0] - b[0]));
  const keywords = normalize([...new Set(raw.keyword_ids || [])]
    .filter(id => model.keywords.has(id)).map(id => {
      const index = model.keywords.get(id);
      return [model.genreCount + index, model.data.preprocessing.keyword_idf[index]];
    }).sort((a, b) => a[0] - b[0]));
  return {
    raw, genres, keywords, overview: overviewVector(model, raw.overview),
    vector: normalize([
      ...genres.map(([i, v]) => [i, v * model.data.preprocessing.genre_weight]),
      ...keywords.map(([i, v]) => [i, v * model.data.preprocessing.keyword_weight]),
    ]),
  };
}

function nearestGroups(model, ref) {
  return model.data.centroids.map((center, cluster) => ({
    cluster,
    distance: center.reduce((sum, value) => sum + value * value, 0)
      - 2 * ref.vector.reduce((sum, [i, value]) => sum + value * center[i], 0),
  })).sort((a, b) => a.distance - b.distance || a.cluster - b.cluster)
    .slice(0, model.nearby).map(item => item.cluster);
}

const timestamp = value => new Date(value || 0).getTime() || 0;
const seen = entry => Boolean(entry.watchedAt) || entry.score !== null && entry.score !== undefined;

export function recommendationHistory(entries, lastViews = new Map()) {
  const groups = { movie: new Map(), tv: new Map() };
  for (const entry of entries) {
    if (!seen(entry)) continue;
    const item = entry.item;
    const part = ["season", "episode"].includes(item.media_type);
    const kind = part ? "tv" : item.media_type;
    if (!groups[kind]) continue;
    const id = Number(part ? item.seriesId : item.id);
    if (!Number.isSafeInteger(id) || id <= 0) continue;
    const known = models[kind].byId.get(id)?.raw;
    const context = groups[kind].get(id) || {
      id, media_type: kind, title: known?.title || null,
      genre_ids: known?.genre_ids || [], when: 0, score: null,
    };
    if (!part) {
      context.title = item.title || context.title;
      if (item.genre_ids?.length) context.genre_ids = item.genre_ids;
    } else if (item.media_type === "season") {
      context.title ||= item.title?.split(" · ")[0] || null;
      if (!context.genre_ids.length) context.genre_ids = item.genre_ids || [];
    }
    context.when = Math.max(context.when, timestamp(entry.watchedAt),
      entry.score === null ? 0 : timestamp(entry.date),
      kind === "movie" ? timestamp(lastViews.get(id)) : 0);
    if (kind === "movie") context.score = entry.score ?? null;
    groups[kind].set(id, context);
  }
  for (const context of groups.tv.values()) {
    context.score = seriesRatingSummary(entries, context.id).score;
  }
  return Object.fromEntries(Object.entries(groups).map(([kind, map]) => [
    kind, [...map.values()].sort((a, b) => b.when - a.when || b.id - a.id),
  ]));
}

const preferenceWeight = score => score === null ? 0.35
  : score >= 4 ? score - 3 : score >= 3 ? (score - 2.5) * 0.5 : 0;

function rank(model, contexts, seenIds, limit = 1000) {
  const positive = contexts.filter(context => context.weight > 0).map(context => ({
    ref: reference(model, context), weight: context.weight,
  })).filter(({ ref }) => ref.vector.length);
  if (!positive.length) return [];
  const allowed = new Set(positive.flatMap(({ ref }) => nearestGroups(model, ref)));
  const totalWeight = positive.reduce((sum, item) => sum + item.weight, 0);
  const profile = { genres: new Map(), keywords: new Map(), overview: new Map() };
  for (const { ref, weight } of positive) {
    for (const field of Object.keys(profile)) {
      for (const [i, value] of ref[field]) {
        profile[field].set(i, (profile[field].get(i) || 0) + value * weight / totalWeight);
      }
    }
  }
  return model.items.filter(item => !seenIds.has(item.raw.id) && allowed.has(item.raw.cluster))
    .map(item => ({
      item: item.raw,
      score: Object.entries(profile).reduce((sum, [field, vector]) =>
        sum + model.weights[field] * item[field].reduce((n, [i, value]) =>
          n + value * (vector.get(i) || 0), 0), 0),
    })).filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score || a.item.id - b.item.id).slice(0, limit);
}

function publicItem(item) {
  return Object.fromEntries([
    "id", "title", "media_type", "poster_path", "backdrop_path",
    "release_date", "genre_ids", "vote_average",
  ].map(field => [field, item[field]]));
}

function recommendationPool(queues) {
  // Hasta 60 candidatas de cada tipo, con al menos el 60% de la mejor afinidad.
  const pools = queues.map(queue => queue.filter(candidate =>
    candidate.score >= queue[0].score * 0.6).slice(0, 60));
  const candidates = [];
  // Alternamos tipos; las puntuaciones de ambos modelos no son comparables.
  for (let index = 0; index < Math.max(...pools.map(pool => pool.length)); index++) {
    for (const pool of pools) {
      if (pool[index]) candidates.push(publicItem(pool[index].item));
    }
  }
  return candidates;
}

export async function buildHomeRecommendations(entries, lastViews = new Map(), resolveTitle = async () => null) {
  const history = recommendationHistory(entries, lastViews);
  // Solo las referencias recientes necesitan una consulta nueva a TMDb.
  // Las demás pueden usar metadatos ya guardados o la caché pública del título.
  await Promise.all(Object.entries(history).flatMap(([kind, contexts]) =>
    contexts.filter(context => !models[kind].byId.has(context.id)).map(async context => {
      const extra = await resolveTitle(kind, context.id, context === contexts[0]);
      if (extra) Object.assign(context, extra);
    })));
  const watched = Object.fromEntries(Object.entries(history).map(([kind, contexts]) =>
    [kind, new Set(contexts.map(item => item.id))]));
  const rows = Object.entries(history).map(([kind, contexts]) => {
    const latest = contexts[0];
    return {
      id: "because-" + kind, kind,
      title: latest?.title ? "Porque viste " + latest.title : kind === "movie" ? "Películas para ti" : "Series para ti",
      items: latest ? rank(models[kind], [{ ...latest, weight: 1 }], watched[kind], 12).map(x => publicItem(x.item)) : [],
    };
  });
  const reserved = new Set(rows.flatMap(row => row.items.map(item => item.media_type + ":" + item.id)));
  const rankedQueues = Object.entries(history).map(([kind, contexts]) => {
    const ranked = rank(models[kind], contexts.map(context => ({ ...context, weight: preferenceWeight(context.score) })), watched[kind]);
    const distinct = ranked.filter(x => !reserved.has(kind + ":" + x.item.id));
    return distinct.length ? distinct : ranked;
  });
  const forYouCandidates = recommendationPool(rankedQueues);
  rows.push({ id: "for-you", title: "Para Ti", items: forYouCandidates.slice(0, 12) });
  return { rows, forYouCandidates, historyCount: history.movie.length + history.tv.length };
}

export { dot, normalize, overviewVector, models };

