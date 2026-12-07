import { useShopping } from "../application/ShoppingContext";
import PaymentCard from "./PaymentCard";
import CardWallet from "./CardWallet";
import Icon from "./Icon";

export default function PaymentPicker() {
  const shop = useShopping();
  return <section className="checkout-wallet" aria-labelledby="payment-choice-title">
    <div className="payment-section-heading"><h2 id="payment-choice-title">¿Con qué tarjeta pagas?</h2>
      <a className="shop-text-link" href="#/tarjetas?volver=carrito"><Icon name="plus" />{shop.cards.length ? "Mis tarjetas" : "Agregar tarjeta"}</a></div>
    <p className="payment-section-note">Elige una tarjeta para esta compra</p>
    {shop.cardsLoading ? <p role="status">Cargando tus tarjetas…</p> :
      shop.cardError ? <p className="shop-error" role="alert">{shop.cardError} <button className="shop-text-button" onClick={shop.refreshCards}>Reintentar</button></p> :
      !shop.cards.length ? <div className="payment-empty"><p>Aún no tienes tarjetas registradas</p>
        <a className="button glass" href="#/tarjetas?volver=carrito">Agregar mi primera tarjeta</a></div> :
      shop.cards.length >= 3 ? <CardWallet key={shop.cards.map(card => card.id).join(":")} cards={shop.cards} selectedId={shop.selectedCardId}
        onSelect={shop.selectCard} disabled={shop.busy || shop.pendingPurchase} /> :
      <fieldset className="payment-options"><legend className="visually-hidden">Tarjeta para pagar</legend>
        {shop.cards.map(card => <label className={"payment-option" + (shop.selectedCardId === card.id ? " selected" : "") + (card.expired ? " expired" : "")} key={card.id}>
          <input type="radio" name="paymentCard" value={card.id} checked={shop.selectedCardId === card.id}
            disabled={shop.busy || shop.pendingPurchase || card.expired} onChange={() => shop.selectCard(card.id)} />
          <PaymentCard card={card} />
          <span className="payment-option-label"><strong>{card.label}</strong><span>{card.brand} · {card.last4}{card.expired ? " · Vencida" : ""}</span></span>
        </label>)}
      </fieldset>}
  </section>;
}
