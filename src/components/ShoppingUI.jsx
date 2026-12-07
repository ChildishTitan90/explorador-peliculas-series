import Icon from "./Icon";
import { imageUrl, href, year } from "../presentation/moviePresentation";
import { money, shoppingLogin } from "../presentation/shopping";

export function ShoppingAccess({ title, loading }) {
  return <section className="shop-page shop-empty">
    {loading ? <p role="status">Comprobando tu sesión…</p> : <>
      <Icon name="cart" /><h1>{title}</h1>
      <p>Inicia sesión para guardar tu carrito y consultar tus compras.</p>
      <a className="button light" href={shoppingLogin()}>Iniciar sesión</a>
      <a className="shop-text-link" href="#/peliculas">Explorar películas</a>
    </>}
  </section>;
}

export function ShoppingPoster({ item }) {
  return <a className="shop-poster" href={href(item)} aria-label={"Ver " + item.title}>
    <img src={imageUrl(item.poster_path, "w185")} alt="" loading="lazy"
      onError={event => { event.currentTarget.onerror = null; event.currentTarget.src = "/images/placeholder.svg"; }} />
  </a>;
}

export function PurchaseLines({ items }) {
  return <ul className="shop-lines">{items.map(row => <li className="shop-row" key={row.item.id}>
    <ShoppingPoster item={row.item} />
    <div className="shop-title"><a href={href(row.item)}>{row.item.title}</a><span>{year(row.item)} · Película</span></div>
    <strong className="shop-price">{money(row.unitPrice)}</strong>
  </li>)}</ul>;
}
