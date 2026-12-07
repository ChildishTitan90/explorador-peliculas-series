import { useState } from "react";
import { useShopping } from "../application/ShoppingContext";
import { useResource } from "../application/useResource";
import { shopRequest } from "../services/shopApi";
import { ShoppingAccess } from "../components/ShoppingUI";
import Icon from "../components/Icon";
import { imageUrl } from "../presentation/moviePresentation";
import { money, purchaseDate } from "../presentation/shopping";

export default function PurchasesScreen() {
  const shop = useShopping();
  const [cursors, setCursors] = useState([null]);
  const cursor = cursors[cursors.length - 1];
  const resource = useResource(signal => shop.user ? shopRequest("purchases" + (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""), undefined, signal) : null,
    [shop.user?.id, cursor, shop.revision]);
  if (!shop.user) return <ShoppingAccess title="Mis compras" loading={shop.authLoading} />;
  return <section className="shop-page">
    <header className="shop-heading"><div><h1>Mis compras</h1><p>Tus películas, comprobantes y precios guardados.</p></div>
      <a className="shop-text-link" href="#/carrito"><Icon name="cart" />Ver carrito</a>
    </header>
    {resource.loading ? <p className="shop-loading" role="status">Cargando tus compras…</p> :
      resource.error ? <p className="shop-error" role="alert">{resource.error} <button className="shop-text-button" onClick={resource.retry}>Reintentar</button></p> :
      !resource.data.purchases.length ? <div className="shop-empty"><Icon name="receipt" /><h2>Aún no tienes compras.</h2>
        <p>Cuando confirmes una compra, tu comprobante aparecerá aquí.</p><a className="button light" href="#/peliculas">Explorar películas</a></div> :
      <>
        <ul className="shop-orders">{resource.data.purchases.map(purchase => <li key={purchase.id}>
          <div className="shop-order-posters" aria-hidden="true">{purchase.items.slice(0, 3).map(row => <img key={row.item.id} src={imageUrl(row.item.poster_path, "w185")} alt="" loading="lazy" />)}</div>
          <div className="shop-order-copy"><h2>Compra del {purchaseDate(purchase.createdAt)}</h2>
            <p>{purchase.items.map(row => row.item.title).join(" · ")}</p><span>{purchase.items.length} {purchase.items.length === 1 ? "película" : "películas"} · Compra completada</span></div>
          <div className="shop-order-actions"><strong className="shop-price">{money(purchase.totalAmount)} <small>MXN</small></strong>
            <a className="shop-text-link" href={"#/compra/" + purchase.id}>Ver comprobante<Icon name="right" /></a></div>
        </li>)}</ul>
        {(cursors.length > 1 || resource.data.nextCursor) && <nav className="shop-pagination" aria-label="Páginas del historial">
          <button className="button glass" disabled={cursors.length === 1} onClick={() => setCursors(previous => previous.slice(0, -1))}>Más recientes</button>
          <span>Página {cursors.length}</span>
          <button className="button glass" disabled={!resource.data.nextCursor} onClick={() => setCursors(previous => [...previous, resource.data.nextCursor])}>Compras anteriores</button>
        </nav>}
      </>}
  </section>;
}
