import { useRef, useState } from "react";
import { useShopping } from "../application/ShoppingContext";
import { cardNumber, expiryText, cardDraftToPayload, cardDetailsToPayload } from "../domain/paymentCards";
import PaymentCard from "./PaymentCard";
import Icon from "./Icon";

export default function PaymentCardEditor({ card, onSaved, cancel }) {
  const shop = useShopping();
  const form = useRef(null);
  const [draft, setDraft] = useState(() => ({ number: "", holderName: card?.holderName || "",
    expiry: card ? String(card.expiryMonth).padStart(2, "0") + "/" + String(card.expiryYear).slice(-2) : "",
    cvv: "", label: card?.label || "" }));
  const [back, setBack] = useState(false);
  const [error, setError] = useState(null);
  const update = (field, value) => { setDraft(previous => ({ ...previous, [field]: value })); setError(null); };
  async function save(event) {
    event.preventDefault();
    setError(null);
    try {
      const result = card ? await shop.updateCard(card.id, cardDetailsToPayload(draft)) : await shop.saveCard(cardDraftToPayload(draft));
      setDraft(previous => ({ ...previous, number: "", cvv: "" }));
      onSaved(result.cardId);
    } catch (failure) {
      setError(failure);
      if (failure.field) form.current.elements.namedItem(failure.field)?.focus();
    }
  }
  const preview = card ? { ...card, holderName: draft.holderName || "NOMBRE DEL TITULAR",
    expiryMonth: draft.expiry.slice(0, 2) || "MM", expiryYear: draft.expiry.slice(3) || "AA" } : undefined;
  return <section className="payment-editor" aria-labelledby="card-editor-title">
    <div className="payment-editor-heading"><h2 id="card-editor-title">{card ? "Editar tarjeta" : "Agregar tarjeta"}</h2>
      <p>{card ? "Actualiza el nombre, alias o vencimiento de tu tarjeta." : "Guarda una tarjeta para usarla en tus próximas compras."}</p></div>
    <form ref={form} onSubmit={save} noValidate autoComplete="off"
      onFocusCapture={event => { if (event.target.name !== "flip") setBack(event.target.name === "cvv"); }}>
      <div className="payment-preview">
        <PaymentCard card={preview} draft={draft} back={back} />
        <button type="button" name="flip" className="shop-text-button card-flip-control" aria-pressed={back} onClick={() => setBack(value => !value)}>
          <Icon name="refresh" />{back ? "Ver frente" : "Ver reverso"}
        </button>
      </div>
      <div className="payment-fields">
        <label>Número de tarjeta<input name="number" inputMode="numeric" autoComplete="off" placeholder="0000 0000 0000 0000"
          maxLength={19} value={card ? "•••• •••• •••• " + card.last4 : draft.number} readOnly={Boolean(card)} onChange={event => update("number", cardNumber(event.target.value))}
          aria-invalid={error?.field === "number"} aria-describedby="card-number-help" /></label>
        <small id="card-number-help">{card ? "Para usar otro número, registra una nueva tarjeta." : "Ingresa los 16 dígitos de tu tarjeta."}</small>
        <label>Nombre en la tarjeta<input name="holderName" autoComplete="off" placeholder="Alex García" maxLength={60}
          value={draft.holderName} autoFocus={Boolean(card)} onChange={event => update("holderName", event.target.value)} aria-invalid={error?.field === "holderName"} /></label>
        <div className={card ? "" : "payment-field-pair"}>
          <label>Vencimiento<input name="expiry" inputMode="numeric" placeholder="MM/AA" maxLength={5} autoComplete="off"
            value={draft.expiry} onChange={event => update("expiry", expiryText(event.target.value))} aria-invalid={error?.field === "expiry"} /></label>
          {!card && <label>CVV<input name="cvv" type="password" inputMode="numeric" placeholder="•••" maxLength={3} autoComplete="off"
            value={draft.cvv} onChange={event => update("cvv", event.target.value.replace(/\D/g, "").slice(0, 3))} aria-invalid={error?.field === "cvv"} /></label>}
        </div>
        <label><span>Alias <span className="payment-optional">(opcional)</span></span><input name="label" placeholder="Mi tarjeta para el cine" maxLength={30}
          value={draft.label} onChange={event => update("label", event.target.value)} aria-invalid={error?.field === "label"} /></label>
        {error && <p className="shop-error" role="alert">{error.message}</p>}
        <p className="payment-form-note">Entorno de demostración. No se realizarán cargos.</p>
        <div className="payment-editor-actions">
          <button className="button light" disabled={shop.busy || shop.pendingPurchase}>{shop.busy ? "Guardando…" : card ? "Guardar cambios" : "Guardar tarjeta"}</button>
          {cancel && <button type="button" className="button glass" onClick={cancel} disabled={shop.busy}>Cancelar</button>}
        </div>
      </div>
    </form>
  </section>;
}
