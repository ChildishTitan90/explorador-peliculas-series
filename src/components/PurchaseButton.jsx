import { useState } from "react";
import { useResource } from "../application/useResource";
import { useShopping } from "../application/ShoppingContext";
import { shopRequest } from "../services/shopApi";
import { money, shoppingLogin } from "../presentation/shopping";
import Icon from "./Icon";

export default function PurchaseButton({ item }) {
  const shop = useShopping();
  const [notice, setNotice] = useState("");
  const quote = useResource(signal => shopRequest("product?tmdbId=" + item.id, undefined, signal),
    [item.id, shop.user?.id, shop.revision]);
  const inCart = shop.cart.items.some(row => row.item.id === item.id);
  const owned = quote.data?.owned;
  async function add() {
    setNotice("");
    try { await shop.add(item); setNotice("Película agregada a tu carrito."); }
    catch (error) { setNotice(error.message); }
  }
  return <div className="purchase-option">
    <div className="purchase-offer">
      {quote.loading ? <span role="status">Consultando precio…</span> : quote.error ?
        <span className="purchase-price-error">{quote.error} <button className="shop-text-button" onClick={quote.retry}>Reintentar</button></span> :
        <>
          <div><strong>{money(quote.data.unitPrice)} <small>MXN</small></strong><span>Compra individual</span></div>
          {owned ? <a className="button glass" href="#/compras"><Icon name="check" />Comprada · Ver mis compras</a> :
            shop.pendingPurchase ? <a className="button glass" href="#/carrito">Comprobar compra pendiente</a> :
            inCart ? <a className="button light" href="#/carrito"><Icon name="cart" />Ver en mi carrito</a> :
            !quote.data.available ? <span>No disponible para comprar</span> :
            shop.user ? <button className="button light" onClick={add} disabled={shop.busy || shop.loading}>
              <Icon name="cart" />{shop.busy ? "Agregando…" : "Agregar al carrito"}
            </button> : <a className="button light" href={shoppingLogin()}><Icon name="cart" />Entrar para comprar</a>}
        </>}
    </div>
    {notice && <p className="shop-inline-notice" role="status">{notice}</p>}
  </div>;
}
