import { useEffect, useRef, useState } from "react";
import { applyPendingRatings } from "../domain/optimisticRatings";
import { accountRequest, titleIdentity } from "../services/accountApi";

const emptyLists = () => ({ favoritos: [], "quiero-ver": [], "ya-vi": [] });

export function useAccountData(user) {
  const userId = user?.id;
  const [state, setState] = useState({ userId: null, entries: [], error: "", loading: false });
  const queue = useRef(Promise.resolve());
  const loads = useRef(0);
  const [revision, setRevision] = useState(0);
  const [pending, setPending] = useState([]);
  const pendingRef = useRef([]);
  const nextId = useRef(0);
  const [notice, setNotice] = useState("");
  const [pendingRatings, setPendingRatings] = useState([]);
  const pendingRatingsRef = useRef([]);
  const activeUser = useRef(userId);
  useEffect(() => { activeUser.current = userId; }, [userId]);
  useEffect(() => { if (!notice) return; const timer = setTimeout(() => setNotice(""), 4000); return () => clearTimeout(timer); }, [notice]);
  useEffect(() => {
    if (!userId) return;
    let active = true;
    const load = () => {
      const sequence = ++loads.current;
      queue.current.catch(() => {}).then(() => active ? accountRequest("entries") : null).then((data) => {
        if (!data) return;
        if (active && sequence === loads.current && data.userId === userId) setState({ ...data, error: "", loading: false });
      }).catch((error) => {
        if (active && sequence === loads.current) setState({ userId, entries: [], error: error.message, loading: false });
      });
    };
    const foreground = () => {
      if (document.visibilityState === "visible") load();
    };
    load();
    document.addEventListener("visibilitychange", foreground);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", foreground);
    };
  }, [userId, revision]);
  const owned = userId && state.userId === userId;
  const confirmedEntries = owned ? state.entries : [];
  const entries = applyPendingRatings(confirmedEntries, pendingRatings, userId);
  const saved = emptyLists();
  for (const entry of entries) {
    if (["episode", "season"].includes(entry.item.media_type)) continue;
    if (entry.favorite) saved.favoritos.push(entry.item);
    if (entry.watchlist) saved["quiero-ver"].push(entry.item);
    if (entry.watchedAt) saved["ya-vi"].push(entry.item);
  }
  for (const change of pending.filter(change => change.userId === userId)) {
    const matches = entry => entry.id === change.item.id && entry.media_type === change.item.media_type;
    saved[change.list] = saved[change.list].filter(entry => !matches(entry));
    if (change.enabled) {
      saved[change.list].push(change.item);
      if (change.list === "quiero-ver") saved["ya-vi"] = saved["ya-vi"].filter(entry => !matches(entry));
      if (change.list === "ya-vi") saved["quiero-ver"] = saved["quiero-ver"].filter(entry => !matches(entry));
    }
  }
  function mutate(action, body) {
    loads.current++;
    const operation = queue.current.catch(() => {}).then(async () => {
      const data = await accountRequest(action, { ...body, userId });
      if (data.userId !== userId) throw new Error("La cuenta cambió. Recarga tus datos.");
      setState((previous) => previous.userId === userId
        ? { ...data, error: "", loading: false } : previous);
      return data;
    });
    queue.current = operation;
    // A failed write is reported to its caller; the queue stays usable.
    queue.current.catch(() => {});
    return operation;
  }
  async function setList(list, item, enabled) {
    if (!["favoritos", "quiero-ver", "ya-vi"].includes(list)) {
      try { await mutate("list", { list, title: titleIdentity(item), enabled }); }
      catch (error) { setNotice(error.message || "No se pudo guardar el cambio."); }
      return;
    }
    const matching = pendingRef.current.filter(change => change.userId === userId && change.list === list && change.item.id === item.id && change.item.media_type === item.media_type);
    if (matching.length) enabled = !matching[matching.length - 1].enabled;
    const change = { id: ++nextId.current, userId, list, item, enabled };
    pendingRef.current = [...pendingRef.current, change];
    setPending(pendingRef.current);
    try {
      await mutate("list", { list, title: titleIdentity(item), enabled });
    } catch {
      // El estado vuelve al último valor confirmado.
    } finally {
      pendingRef.current = pendingRef.current.filter(entry => entry.id !== change.id);
      setPending(pendingRef.current);
    }
  }

  function updateRating(item, rating, remove = false) {
    const change = { id: ++nextId.current, userId, item, rating, remove, date: new Date().toISOString() };
    pendingRatingsRef.current = [...pendingRatingsRef.current, change];
    setPendingRatings(pendingRatingsRef.current);
    mutate("rating", { title: titleIdentity(item), ...(remove ? { remove: true } : rating) })
      .catch(() => {
        if (activeUser.current === userId) setNotice("No se pudo guardar la calificación o crítica.");
      })
      .finally(() => {
        pendingRatingsRef.current = pendingRatingsRef.current.filter(entry => entry.id !== change.id);
        setPendingRatings(pendingRatingsRef.current);
      });
  }

  return {
    user, entries, confirmedEntries, saved, profile: owned ? state.profile : null,
    seasonRatingsEnabled: Boolean(owned && state.profile?.season_ratings_enabled),
    loading: Boolean(userId && !owned),
    error: owned ? state.error : "",
    notice,
    setList,
    rewatch: item => mutate("rewatch", { title: titleIdentity(item) }),
    refresh: () => setRevision(value => value + 1),
    setPrivacy: publicHistory => mutate("privacy", { publicHistory }),
    saveRating: (item, rating) => updateRating(item, rating),
    removeRating: item => updateRating(item, null, true),
  };
}
