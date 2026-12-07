export function CardBrand({ brand }) {
  return brand === "Mastercard" ? <span className="card-brand-mastercard" aria-label="Mastercard"><i /><i /></span>
    : <span className="card-brand-visa">VISA</span>;
}

export default function PaymentCard({ card, draft, back = false }) {
  const digits = draft?.number.replace(/\D/g, "") || "";
  const brand = card?.brand || (digits.startsWith("5") ? "Mastercard" : "Visa");
  const number = card ? "•••• •••• •••• " + card.last4 : digits.padEnd(16, "•").match(/.{4}/g).join(" ");
  const holder = card?.holderName || draft?.holderName || "NOMBRE DEL TITULAR";
  const expiry = card ? String(card.expiryMonth).padStart(2, "0") + "/" + String(card.expiryYear).slice(-2) : draft?.expiry || "MM/AA";
  return <div className={"payment-card-scene" + (back ? " is-flipped" : "")} data-side={back ? "back" : "front"} aria-hidden="true">
    <div className="payment-card-body">
      <div className="payment-card-face payment-card-front">
        <div className="payment-card-top"><span className="payment-card-wordmark">cinepollis</span><span className="card-demo-label">DE PRUEBA</span></div>
        <svg className="payment-chip" viewBox="0 0 38 29" fill="none"><rect x="1" y="1" width="36" height="27" rx="5" /><path d="M13 1v27M25 1v27M1 10h12m12 0h12M1 19h12m12 0h12M13 7h12M13 22h12" /></svg>
        <div className="payment-card-number">{number}</div>
        <div className="payment-card-bottom"><div><span className="payment-card-holder">{holder}</span><span className="payment-card-expiry">VENCE {expiry}</span></div><CardBrand brand={brand} /></div>
      </div>
      <div className="payment-card-face payment-card-back">
        <div className="payment-card-stripe" />
        <div className="payment-card-signature"><span>Firma de prueba</span><strong>{draft?.cvv || "•••"}</strong></div>
        <span className="payment-card-back-caption">CVV DE PRUEBA</span>
        <div className="payment-card-back-footer"><span>Solo para compras simuladas<br />Sin cargos reales</span><CardBrand brand={brand} /></div>
      </div>
    </div>
  </div>;
}
