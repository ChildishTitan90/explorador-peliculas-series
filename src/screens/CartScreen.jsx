import { useEffect, useRef, useState } from "react";
import { useShopping } from "../application/ShoppingContext";
import { ShoppingAccess, ShoppingPoster } from "../components/ShoppingUI";
import Icon from "../components/Icon";
import PaymentPicker from "../components/PaymentPicker";
import { href, year } from "../presentation/moviePresentation";
import { money } from "../presentation/shopping";

function PurchaseConfirmation({ shop, close, confirm }) {
  const dialog = useRef(null);
  useEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement;
    element.showModal();
    return () => { element.close(); previous?.focus(); };
  }, []);
  return <dialog ref={dialog} className="shop-dialog" aria-labelledby="checkout-title"
    onCancel={event => { event.preventDefault(); if (!shop.busy) close(); }}>
    <h2 id="checkout-title">¿Confirmar esta compra?</h2>
    <p>Comprarás {shop.cart.itemCount} {shop.cart.itemCount === 1 ? "película" : "películas"} para tu cuenta.</p>
    <ul>{shop.cart.items.map(row => <li key={row.item.id}><span>{row.item.title}</span><strong>{money(row.unitPrice)}</strong></li>)}</ul>
    <div className="shop-confirm-total"><span>Total en MXN</span><strong>{money(shop.cart.totalAmount)}</strong></div>
    {shop.selectedCard && <div className="payment-confirm-method"><span>Tarjeta</span><strong>{shop.selectedCard.brand} ···· {shop.selectedCard.last4}</strong><small>{shop.selectedCard.label}</small></div>}
    <p className="shop-simulation-note"><Icon name="check" />No se realizará ningún cargo.</p>
    {shop.error && <p className="shop-error" role="alert">{shop.error}</p>}
    <div className="shop-dialog-actions">
      <button className="button glass" onClick={close} disabled={shop.busy}>Volver al carrito</button>
      <button className="button light" onClick={confirm} disabled={shop.busy}>
        {shop.busy ? "Confirmando…" : shop.pendingPurchase ? "Reintentar confirmación" : "Confirmar compra"}
      </button>
    </div>
  </dialog>;
}

export default function CartScreen() {
  const shop = useShopping();
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState("");
  const [removing, setRemoving] = useState(null);
  async function remove(row) {
    setRemoving(row.item.id); setNotice("");
    try { await shop.remove(row.item.id); setNotice(row.item.title + " se quitó del carrito."); }
    catch { /* El error se muestra desde el estado del carrito. */ }
    finally { setRemoving(null); }
  }
  async function checkout() {
    setNotice("");
    try {
      const purchase = await shop.checkout();
      setConfirming(false);
      location.hash = "#/compra/" + purchase.id;
    } catch { /* Conservar el diálogo y la clave de reintento. */ }
  }
  if (!shop.user) return <ShoppingAccess title="Tu carrito" loading={shop.authLoading} />;
  return <section className="shop-page">
    <header className="shop-heading">
      <div><h1>Tu carrito</h1><p>{shop.cart.itemCount} {shop.cart.itemCount === 1 ? "película para tu próxima sesión." : "películas para tu próxima sesión."}</p></div>
      <a className="shop-text-link" href="#/compras"><Icon name="receipt" />Mis compras</a>
    </header>
    {shop.loading ? <p className="shop-loading" role="status"><span className="spinner" />Cargando tu carrito…</p> : <>
      {!confirming && shop.error && <div className="shop-error" role="alert">{shop.error} <button className="shop-text-button" disabled={shop.busy} onClick={shop.refresh}>Actualizar carrito</button></div>}
      {shop.pendingPurchase && !confirming && <div className="shop-pending">
        <p>Hay una confirmación pendiente. Comprueba el resultado antes de cambiar el carrito.</p>
        <button className="button light" disabled={shop.busy} onClick={checkout}>{shop.busy ? "Comprobando…" : "Comprobar compra"}</button>
      </div>}
      {notice && <p className="shop-inline-notice" role="status">{notice}</p>}
      {shop.cart.itemCount ? <div className="shop-cart-layout">
        <div>
          <ul className="shop-lines">{shop.cart.items.map(row => <li className="shop-row" key={row.item.id}>
            <ShoppingPoster item={row.item} />
            <div className="shop-title"><a href={href(row.item)}>{row.item.title}</a><span>{year(row.item)} · Compra individual</span>
              {(!row.available || row.owned) && <p className="shop-unavailable">{row.owned ? "Ya compraste esta película. Quítala para continuar." : "Ya no está disponible. Quítala para continuar."}</p>}
            </div>
            <div className="shop-row-actions"><strong className="shop-price">{money(row.unitPrice)}</strong>
              <button className="shop-text-button" disabled={shop.busy || shop.pendingPurchase} onClick={() => remove(row)}
                aria-label={"Quitar " + row.item.title + " del carrito"}><Icon name="trash" />{removing === row.item.id ? "Quitando…" : "Quitar"}</button>
            </div>
          </li>)}</ul>
          <PaymentPicker />
          <a className="shop-text-link shop-continue" href="#/peliculas"><Icon name="left" />Seguir explorando</a>
        </div>
        <aside className="shop-summary" aria-labelledby="summary-title">
          <h2 id="summary-title">Resumen</h2>
          <p>{shop.cart.itemCount} {shop.cart.itemCount === 1 ? "película" : "películas"} · Compra individual</p>
          <div className="shop-total"><span>Total <small>MXN</small></span><strong>{money(shop.cart.totalAmount)}</strong></div>
          <button className="button light" disabled={shop.busy || !shop.cart.canCheckout || shop.pendingPurchase || !shop.selectedCard} onClick={() => setConfirming(true)}>Revisar compra</button>
          {!shop.selectedCard && <p className="payment-selection-help">Agrega y elige una tarjeta para continuar.</p>}
          {shop.selectedCard && <p className="payment-summary-card">{shop.selectedCard.brand} ···· {shop.selectedCard.last4}</p>}
          <p className="shop-simulation-note">No se realizará ningún cargo.</p>
          {!shop.cart.canCheckout && <p className="shop-unavailable">Quita los títulos no disponibles para continuar.</p>}
        </aside>
      </div> : !shop.pendingPurchase && !shop.error && <div className="shop-empty">
        <Icon name="cart" /><h2>Tu próxima película te espera.</h2>
        <p>Agrega películas desde su ficha y encuéntralas aquí.</p>
        <a className="button light" href="#/peliculas">Explorar películas</a>
      </div>}
    </>}
    {confirming && <PurchaseConfirmation shop={shop} close={() => setConfirming(false)} confirm={checkout} />}
  </section>;
}
