import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { nextRecommendationBatch } from "../src/domain/recommendationRotation.js";
import { buildHomeRecommendations, recommendationHistory, overviewVector, models } from "./recommendationEngine.js";
test("la ruta de recomendaciones exige sesión e ignora un userId enviado por el navegador", async () => {
  const { default: app } = await import("./app.js");
  const { once } = await import("node:events");
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const base = "http://127.0.0.1:" + server.address().port;
    for (const path of ["/api/recommendations", "/api/recommendations?userId=otra-cuenta"]) {
      const result = await fetch(base + path);
      assert.equal(result.status,401);
      assert.equal(result.headers.get("cache-control"),"private, no-store");
      assert.deepEqual(await result.json(),{error:"Inicia sesión para descubrir tus recomendaciones."});
    }
    const wrongMethod = await fetch(base + "/api/recommendations",{method:"POST"});
    assert.equal(wrongMethod.status,405);
    assert.equal(wrongMethod.headers.get("allow"),"GET");
  } finally {
    await new Promise(resolve=>{server.close(resolve);server.closeIdleConnections();});
  }
});

const entry = (kind, id, score = null, date = "2026-11-30T12:00:00Z", extra = {}) => ({
  score, watchedAt: date, date: score === null ? null : date,
  item: { id, media_type: kind, title: kind + " " + id, ...extra },
});

test("la referencia reciente usa vistas y calificaciones, no favoritos o pendientes", () => {
  const entries = [entry("movie",1726,5), entry("movie",862,null,"2026-11-29T12:00:00Z"),
    { score:null, watchedAt:null, date:null, favorite:true, item:{id:10138,media_type:"movie",title:"pendiente"} }];
  assert.equal(recommendationHistory(entries).movie[0].id,1726);
  assert.equal(recommendationHistory(entries).movie.length,2);
  const views = new Map([[862,"2026-12-01T06:00:00Z"]]);
  assert.equal(recommendationHistory(entries,views).movie[0].id,862);
});

test("las temporadas y episodios generan una sola referencia a la serie y su promedio", () => {
  const entries = [entry("season",123,1,"2026-11-29T12:00:00Z",{seriesId:1405,season:1}),
    entry("episode",124,5,"2026-11-30T12:00:00Z",{seriesId:1405,season:1}),
    entry("episode",125,4,"2026-11-29T13:00:00Z",{seriesId:1405,season:1})];
  const history = recommendationHistory(entries);
  assert.equal(history.tv.length,1);
  assert.equal(history.tv[0].id,1405);
  assert.equal(history.tv[0].score,4.5);
  assert.equal(history.tv[0].title,"Dexter");
});

test("un historial vacío no inventa recomendaciones personales", async () => {
  const result = await buildHomeRecommendations([]);
  assert.equal(result.historyCount,0);
  assert(result.rows.every(row=>row.items.length===0));
});

test("cero es una calificación válida y no se usa como preferencia positiva", async () => {
  const result = await buildHomeRecommendations([entry("movie",1726,0)]);
  assert(result.rows[0].items.length>0);
  assert.equal(result.rows.find(row=>row.id==="for-you").items.length,0);
  assert(result.rows.every(row=>row.items.every(item=>item.id!==1726)));
});

test("tres filas mezclan tipos y excluyen todas las vistas, incluso episodios de series", async () => {
  const entries = [
    entry("movie",1726,5),entry("movie",862,4.5,"2026-11-29T12:00:00Z"),
    entry("movie",24428,2,"2026-11-29T12:00:00Z"),
    entry("episode",125,5,"2026-11-30T13:00:00Z",{seriesId:42009,season:1}),
    entry("episode",126,4,"2026-11-29T12:00:00Z",{seriesId:5920,season:1}),
  ];
  const result = await buildHomeRecommendations(entries);
  assert.deepEqual(result.rows.map(row=>row.id),["because-movie","because-tv","for-you"]);
  const forbidden = new Set(["movie:1726","movie:862","movie:24428","tv:42009","tv:5920"]);
  for(const row of result.rows) {
    assert(row.items.length>0);
    assert.equal(new Set(row.items.map(x=>x.media_type+":"+x.id)).size,row.items.length);
    assert(row.items.every(x=>!forbidden.has(x.media_type+":"+x.id)));
    assert(row.items.every(x=>!Object.hasOwn(x,"vector")&&!Object.hasOwn(x,"overview_vector")));
  }
  assert(result.rows[2].items.some(x=>x.media_type==="movie"));
  assert(result.rows[2].items.some(x=>x.media_type==="tv"));
});

test("el JSON de series reproduce las tres referencias verificadas en Colab", async () => {
  for(const[id,expected]of [[42009,[6357,62017,1413,10545,89641]],[5920,[8358,21510,1431,1419,2593]],[1420,[1100,1668,5371,2691,1418]]]) {
    const result = await buildHomeRecommendations([entry("tv",id)]);
    assert.deepEqual(result.rows.find(x=>x.id==="because-tv").items.slice(0,5).map(x=>x.id),expected);
  }
});

test("las sinopsis se transforman igual que las exportadas por scikit-learn", () => {
  const originals = JSON.parse(readFileSync(new URL("../ia/datos/catalogo_series_keywords.json",import.meta.url),"utf8"));
  for(const raw of originals) {
    const calculated = overviewVector(models.tv, raw.overview || "");
    const expected = models.tv.byId.get(raw.id).overview;
    assert.equal(calculated.length,expected.length);
    for(let i=0;i<expected.length;i++) {
      assert.equal(calculated[i][0],expected[i][0]);
      assert(Math.abs(calculated[i][1]-expected[i][1])<1e-10);
    }
  }
});

test("las referencias fuera del catálogo enriquecen solo la última con metadatos públicos", async () => {
  const calls = [];
  const result = await buildHomeRecommendations(
    [entry("movie",999999991,5),entry("movie",999999992,4,"2026-11-29T12:00:00Z")],
    new Map(),
    async(kind,id,fresh)=>{calls.push([kind,id,fresh]);return fresh?{id,media_type:kind,title:"Película fuera del catálogo",genre_ids:[28,878],keyword_ids:[]}:null;},
  );
  assert.deepEqual(calls,[["movie",999999991,true],["movie",999999992,false]]);
  assert.equal(result.rows[0].title,"Porque viste Película fuera del catálogo");
  assert(result.rows[0].items.length>0);
});


const itemKey = item => item.media_type + ":" + item.id;

test("la ronda recorre todas las candidatas sin repetir y conserva ambas filas Porque viste", async () => {
  for (const entries of [
    [entry("movie", 1726, 5)],
    [entry("tv", 42009, 5)],
    [entry("movie", 1726, 5), entry("movie", 24428, 1),
      entry("episode", 125, 5, undefined, { seriesId: 42009, season: 1 })],
  ]) {
    const result = await buildHomeRecommendations(entries);
    const original = structuredClone(result);
    const forbidden = new Set(entries.map(e => ["season", "episode"].includes(e.item.media_type)
      ? "tv:" + e.item.seriesId : itemKey(e.item)));
    const pool = result.forYouCandidates;
    const poolKeys = new Set(pool.map(itemKey));
    assert(pool.length > 12 && pool.length <= 120);
    assert.equal(pool.length, poolKeys.size);
    for (const kind of ["movie", "tv"]) assert(pool.filter(item => item.media_type === kind).length <= 60);
    assert(pool.every(item => !forbidden.has(itemKey(item))));
    assert(pool.every(item => !Object.hasOwn(item, "vector") && !Object.hasOwn(item, "overview_vector")));
    let shown = result.rows[2].items.map(itemKey);
    const visited = new Set(shown);
    let exhausted = visited.size === pool.length;
    while (!exhausted) {
      const remainingKinds = new Set(pool.filter(item => !visited.has(itemKey(item))).map(item => item.media_type));
      const next = nextRecommendationBatch(pool, shown, () => 0.37);
      assert.equal(next.restarted, false);
      assert(next.items.length > 0 && next.items.length <= 12);
      for (const kind of remainingKinds) assert(next.items.some(item => item.media_type === kind));
      for (const item of next.items) {
        const key = itemKey(item);
        assert(poolKeys.has(key));
        assert(!visited.has(key), "Se repitió antes de agotar el catálogo: " + key);
        visited.add(key);
      }
      assert.equal(next.shown.length, visited.size);
      shown = next.shown;
      exhausted = next.exhausted;
    }
    assert.deepEqual(visited, poolKeys);
    assert.deepEqual(result, original);
    const restarted = nextRecommendationBatch(pool, shown, () => 0.71);
    assert(restarted.restarted);
    assert.equal(restarted.items.length, 12);
    assert.equal(restarted.shown.length, 12);
  }
});

test("la última tanda no se rellena con repeticiones aunque las cantidades de ambos tipos sean distintas", () => {
  const pool = [...Array.from({ length: 40 }, (_, id) => ({ id: id + 1, media_type: "movie" })),
    ...Array.from({ length: 13 }, (_, id) => ({ id: id + 1, media_type: "tv" }))];
  const original = structuredClone(pool);
  const initial = nextRecommendationBatch(pool, [], () => 0.5);
  let shown = initial.shown;
  const visited = new Set(shown);
  let result = initial;
  const lengths = [initial.items.length];
  while (!result.exhausted) {
    result = nextRecommendationBatch(pool, shown, () => 0.5);
    lengths.push(result.items.length);
    for (const item of result.items) {
      assert(!visited.has(itemKey(item)));
      visited.add(itemKey(item));
    }
    shown = result.shown;
  }
  assert.deepEqual(lengths, [12, 12, 12, 12, 5]);
  assert.equal(visited.size, 53);
  assert.deepEqual(pool, original);
});

test("pocas candidatas, tipos con el mismo ID y una ronda vacía no generan duplicados", () => {
  const movie = { id: 1, media_type: "movie" };
  const tv = { id: 1, media_type: "tv" };
  const shown = ["movie:999"];
  const first = nextRecommendationBatch([movie, movie, tv], shown, () => 0);
  assert.deepEqual(first.items, [movie, tv]);
  assert.deepEqual(first.shown, ["movie:1", "tv:1"]);
  assert.equal(first.exhausted, true);
  assert.equal(first.restarted, false);
  assert.deepEqual(shown, ["movie:999"]);
  const next = nextRecommendationBatch([movie, tv], first.shown, () => 0);
  assert.equal(next.restarted, true);
  assert.deepEqual(next.items, [movie, tv]);
  assert.deepEqual(nextRecommendationBatch([], [], () => 0), {
    items: [], shown: [], exhausted: true, restarted: false,
  });
});

test("el catálogo privado vacío no contiene sugerencias ni siquiera para calificaciones negativas", async () => {
  assert.deepEqual((await buildHomeRecommendations([])).forYouCandidates, []);
  assert.deepEqual((await buildHomeRecommendations([entry("movie", 1726, 0)])).forYouCandidates, []);
});
