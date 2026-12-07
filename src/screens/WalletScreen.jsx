import { useState } from "react";
import { useShopping } from "../application/ShoppingContext";
import { ShoppingAccess } from "../components/ShoppingUI";
import PaymentCard from "../components/PaymentCard";
import CardWallet from "../components/CardWallet";
import PaymentCardEditor from "../components/PaymentCardEditor";
import Icon from "../components/Icon";

export default function WalletScreen() {
  const shop = useShopping();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const [activeCardId, setActiveCardId] = useState(null);
  const [notice, setNotice] = useState("");
  const [removing, setRemoving] = useState(null);
  async function remove(card) {
    setNotice(""); setRemoving(card.id);
    try { await shop.removeCard(card.id); setNotice(card.label + " se quitó de tus tarjetas."); }
    catch (failure) { setNotice(failure.message); }
    finally { setRemoving(null); }
  }
  function closeEditor(cardId) {
    setAdding(false); setEditing(null);
    if (cardId) {
      setActiveCardId(cardId);
      requestAnimationFrame(() => document.querySelector('[data-edit-card="' + cardId + '"]')?.focus());
    }
  }
  function saved(cardId) {
    setNotice(editing ? "Cambios guardados en tu tarjeta." : "Tarjeta registrada. Ya puedes elegirla al comprar.");
    closeEditor(cardId);
  }
  function edit(card) { setAdding(false); setEditing(card); setNotice(""); }
  const showingEditor = adding || Boolean(editing) || !shop.cards.length;
  if (!shop.user) return <ShoppingAccess title="Mis tarjetas" loading={shop.authLoading} />;
  return <section className="shop-page wallet-page">
    <header className="shop-heading"><div><h1>Mis tarjetas</h1><p>Varias tarjetas. Una buena película por elegir.</p></div>
      <a className="shop-text-link" href="#/carrito"><Icon name="left" />Volver al carrito</a></header>
    {notice && <p className="shop-inline-notice" role="status">{notice}</p>}
    {shop.pendingPurchase && <div className="shop-pending"><p>Comprueba tu compra pendiente antes de cambiar tus tarjetas.</p><a className="button light" href="#/carrito">Comprobar compra</a></div>}
    {shop.cardsLoading ? <p className="shop-loading" role="status">Cargando tus tarjetas…</p> :
      shop.cardError && !adding && !editing ? <p className="shop-error" role="alert">{shop.cardError} <button className="shop-text-button" onClick={shop.refreshCards}>Reintentar</button></p> :
      <>
        {shop.cards.length > 0 && !showingEditor && <div className="wallet-toolbar"><span>{shop.cards.length} {shop.cards.length === 1 ? "tarjeta registrada" : "tarjetas registradas"}</span>
          <button className="button light" disabled={shop.busy || shop.pendingPurchase} onClick={() => { setAdding(true); setNotice(""); }}><Icon name="plus" />Agregar otra tarjeta</button></div>}
        {!showingEditor && (shop.cards.length >= 3 ? <CardWallet key={shop.cards.map(card => card.id).join(":")} cards={shop.cards}
          selectedId={activeCardId || shop.selectedCardId} disabled={shop.busy || shop.pendingPurchase} onEdit={edit} onRemove={remove} removingId={removing} /> : shop.cards.length > 0 && <ul className="wallet-grid">{shop.cards.map(card => <li key={card.id}>
          <PaymentCard card={card} />
          <div className="wallet-card-description"><div><h2>{card.label}</h2><p>{card.brand} · {card.last4}{card.expired ? " · Vencida" : ""}</p></div>
            <div className="wallet-card-actions"><button className="shop-text-button" disabled={shop.busy || shop.pendingPurchase} data-edit-card={card.id} onClick={() => edit(card)} aria-label={"Editar tarjeta " + card.label}><Icon name="edit" />Editar</button>
            <button className="shop-text-button" disabled={shop.busy || shop.pendingPurchase} onClick={() => remove(card)} aria-label={"Quitar tarjeta " + card.label}>
              <Icon name="trash" />{removing === card.id ? "Quitando…" : "Quitar"}</button></div></div>
        </li>)}</ul>)}
        {showingEditor && !shop.pendingPurchase && <PaymentCardEditor key={editing?.id || (adding ? "new" : "first")} card={editing} onSaved={saved}
          cancel={shop.cards.length ? () => closeEditor(editing?.id) : undefined} />}
      </>}
  </section>;
}
