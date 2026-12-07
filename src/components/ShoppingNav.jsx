import { useShopping } from "../application/ShoppingContext";
import Icon from "./Icon";

export default function ShoppingNav({ active }) {
  const { cart } = useShopping();
  return <a href="#/carrito" className={"icon-button glass cart-entry" + (active ? " cart-active" : "")}
    aria-current={active ? "page" : undefined}
    aria-label={"Carrito de compras" + (cart.itemCount ? ", " + cart.itemCount + " películas" : "")}>
    <Icon name="cart" />
    {cart.itemCount > 0 && <span className="shop-cart-count" aria-hidden="true">{cart.itemCount}</span>}
  </a>;
}
