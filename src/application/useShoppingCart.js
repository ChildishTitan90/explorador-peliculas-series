import { useCallback, useEffect, useRef, useState } from "react";
import { shopRequest } from "../services/shopApi";

const emptyCart = () => ({ items: [], itemCount: 0, totalAmount: 0, canCheckout: false, currency: "MXN" });

export function useShoppingCart(user) {
  const userId = user?.id;
  const keyName = "cinepollis.checkout." + userId;
  const [pendingKey, setPendingKey] = useState(() => {
    if (!userId) return null;
    try {
      const value = sessionStorage.getItem(keyName);
      return /^[a-f0-9-]{36}$/i.test(value || "") ? value : null;
    } catch { return null; }
  });
  const key = useRef(pendingKey);
  const selectionKey = "cinepollis.selected-card." + userId;
  const [selectedCardId, setSelectedCardId] = useState(() => { try { return sessionStorage.getItem(selectionKey); } catch { return null; } });
  const selected = useRef(selectedCardId);
  const pendingCard = useRef((() => { try { return sessionStorage.getItem(keyName + ".card"); } catch { return null; } })());
  const [cards, setCards] = useState([]);
  const [cardsLoading, setCardsLoading] = useState(Boolean(userId));
  const [cardError, setCardError] = useState("");
  const cardSequence = useRef(0);
  const [cart, setCart] = useState(emptyCart);
  const [loading, setLoading] = useState(Boolean(userId));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const lock = useRef(false);
  const sequence = useRef(0);
  const mounted = useRef(true);

  const refresh = useCallback(async () => {
    if (!userId) return;
    const current = ++sequence.current;
    try {
      const result = await shopRequest("cart");
      if (mounted.current && current === sequence.current) { setCart(result); setError(""); }
    } catch (failure) {
      if (mounted.current && current === sequence.current) setError(failure.message);
    } finally {
      if (mounted.current && current === sequence.current) setLoading(false);
    }
  }, [userId]);

  const applyCards = useCallback((nextCards, preferred) => {
    const wanted = preferred || selected.current;
    const next = nextCards.find(card => card.id === wanted && !card.expired)?.id || nextCards.find(card => !card.expired)?.id || null;
    setCards(nextCards); selected.current = next; setSelectedCardId(next);
    try { if (next) sessionStorage.setItem(selectionKey, next); else sessionStorage.removeItem(selectionKey); } catch { /* La selección también permanece en memoria. */ }
  }, [selectionKey]);

  const refreshCards = useCallback(async () => {
    if (!userId) return;
    const current = ++cardSequence.current;
    try {
      const data = await shopRequest("cards");
      if (mounted.current && current === cardSequence.current) { applyCards(data.cards); setCardError(""); }
    } catch (failure) {
      if (mounted.current && current === cardSequence.current) setCardError(failure.message);
    } finally { if (mounted.current && current === cardSequence.current) setCardsLoading(false); }
  }, [userId, applyCards]);

  useEffect(() => {
    mounted.current = true;
    if (!userId) return;
    let active = true;
    queueMicrotask(() => { if (active) { refresh(); refreshCards(); } });
    const foreground = () => { if (document.visibilityState === "visible" && !lock.current) { refresh(); refreshCards(); } };
    document.addEventListener("visibilitychange", foreground);
    return () => { active = false; mounted.current = false; document.removeEventListener("visibilitychange", foreground); };
  }, [userId, refresh, refreshCards]);

  function saveKey(value, cardId) {
    key.current = value;
    pendingCard.current = value ? cardId : null;
    setPendingKey(value);
    try {
      if (value) {
        sessionStorage.setItem(keyName, value);
        if (cardId) sessionStorage.setItem(keyName + ".card", cardId);
      } else { sessionStorage.removeItem(keyName); sessionStorage.removeItem(keyName + ".card"); }
    } catch { /* El reintento mantiene la clave en memoria si el navegador no permite guardarla. */ }
  }

  async function mutate(action, body) {
    if (!userId) throw new Error("Inicia sesión para guardar tu carrito.");
    if (lock.current) throw new Error("Espera a que termine la operación anterior.");
    lock.current = true;
    sequence.current++;
    setBusy(true);
    setError("");
    try {
      const result = await shopRequest(action, { ...body, userId });
      if (!mounted.current) throw new Error("La cuenta cambió. Vuelve a consultar tu carrito.");
      setCart(result);
      saveKey(null);
      setRevision(value => value + 1);
      return result;
    } catch (failure) { setError(failure.message); throw failure; }
    finally { lock.current = false; setBusy(false); setLoading(false); }
  }

  async function checkout() {
    if (lock.current) throw new Error("Espera a que termine la operación anterior.");
    if (!userId) throw new Error("Inicia sesión para confirmar tu compra.");
    lock.current = true;
    sequence.current++;
    setBusy(true);
    setError("");
    const idempotencyKey = key.current || crypto.randomUUID();
    const cardId = key.current ? pendingCard.current : selected.current;
    saveKey(idempotencyKey, cardId);
    try {
      const result = await shopRequest("checkout", { userId, idempotencyKey, cardId });
      if (!mounted.current) throw new Error("La cuenta cambió. Consulta tus compras al volver a entrar.");
      saveKey(null);
      setCart(emptyCart());
      setRevision(value => value + 1);
      return result.purchase;
    } catch (failure) {
      if (failure.status && failure.status < 500) saveKey(null);
      setError(failure.message);
      throw failure;
    } finally { lock.current = false; setBusy(false); setLoading(false); }
  }
  async function mutateCard(action, body) {
    if (!userId || lock.current || key.current) throw new Error("Termina la operación pendiente antes de cambiar tus tarjetas.");
    lock.current = true; setBusy(true); setCardError(""); cardSequence.current++;
    try {
      const result = await shopRequest(action, { ...body, userId });
      if (!mounted.current) throw new Error("La cuenta cambió. Vuelve a consultar tus tarjetas.");
      applyCards(result.cards, action === "cards" ? result.cardId : undefined);
      return result;
    } catch (failure) { setCardError(failure.message); throw failure; }
    finally { lock.current = false; setBusy(false); setCardsLoading(false); }
  }
  function selectCard(id) {
    if (!lock.current && !key.current && cards.some(card => card.id === id && !card.expired)) applyCards(cards, id);
  }
  return { cart, loading, error, busy, refresh, revision, pendingPurchase: Boolean(pendingKey), checkout,
    cards, cardsLoading, cardError, refreshCards, selectedCardId, selectCard,
    selectedCard: cards.find(card => card.id === selectedCardId && !card.expired),
    saveCard: body => mutateCard("cards", body), removeCard: cardId => mutateCard("remove-card", { cardId }),
    updateCard: (cardId, body) => mutateCard("update-card", { ...body, cardId }),
    add: item => mutate("cart", { title: { kind: "movie", id: item.id } }),
    remove: id => mutate("remove", { tmdbId: id }), clear: () => mutate("clear", {}),
  };
}
