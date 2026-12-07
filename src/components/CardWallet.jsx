import { useRef, useState } from "react";
import PaymentCard, { CardBrand } from "./PaymentCard";
import Icon from "./Icon";

export default function CardWallet({ cards, selectedId, onSelect, disabled = false, onEdit, onRemove, removingId }) {
  const initial = cards.find(card => card.id === selectedId && !card.expired) || cards.find(card => !card.expired) || cards[0];
  const [order, setOrder] = useState(() => [...cards.filter(card => card.id !== initial?.id).map(card => card.id), ...(initial ? [initial.id] : [])]);
  const buttons = useRef(new Map());
  const choosing = Boolean(onSelect);
  const ids = [...order.filter(id => cards.some(card => card.id === id)), ...cards.filter(card => !order.includes(card.id)).map(card => card.id)];
  const active = cards.find(card => card.id === ids[ids.length - 1]);
  if (!active) return null;
  const visibleCount = Math.min(cards.length, 4);
  const visible = ids.slice(-visibleCount);
  const eligible = cards.filter(card => !choosing || !card.expired);
  const index = cards.findIndex(card => card.id === active.id);

  function bringForward(card, focus = false) {
    if (disabled || choosing && card.expired) return;
    setOrder(previous => [...previous.filter(id => id !== card.id), card.id]);
    onSelect?.(card.id);
    if (focus) requestAnimationFrame(() => buttons.current.get(card.id)?.focus());
  }
  function next(direction, focus = false) {
    const position = eligible.findIndex(card => card.id === active.id);
    const card = eligible[(position + direction + eligible.length) % eligible.length];
    if (card) bringForward(card, focus);
  }
  function keyboard(event) {
    if (["ArrowRight","ArrowDown","ArrowLeft","ArrowUp","Home","End"].includes(event.key)) {
      event.preventDefault();
      if (event.key === "Home" || event.key === "End") {
        const card = event.key === "Home" ? eligible[0] : eligible[eligible.length - 1];
        if (card) bringForward(card, true);
      } else next(event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1, true);
    }
  }
  return <div className={"card-wallet" + (choosing ? " card-wallet-choosing" : "")}>
    <div className="wallet-deck" style={{ "--wallet-layers": visibleCount }}
      role={choosing ? "radiogroup" : "group"} aria-label={choosing ? "Tarjetero para pagar" : "Tarjetas del tarjetero"}>
      {cards.map((card, sourceIndex) => {
        const slot = visible.indexOf(card.id);
        const front = card.id === active.id;
        return <button type="button" key={card.id} hidden={slot === -1}
          ref={element => { if (element) buttons.current.set(card.id, element); else buttons.current.delete(card.id); }}
          className={"wallet-deck-card wallet-tone-" + sourceIndex % 4 + (front ? " is-front" : "")}
          style={{ "--wallet-slot": Math.max(0, slot), "--wallet-depth": Math.max(0, visibleCount - 1 - slot), zIndex: slot + 1 }}
          data-card-id={card.id}
          role={choosing ? "radio" : undefined}
          aria-checked={choosing ? selectedId === card.id : undefined}
          aria-pressed={!choosing ? front : undefined}
          aria-label={card.label + ", " + card.brand + " terminada en " + card.last4 + (card.expired ? ", vencida" : "")}
          tabIndex={choosing && !front ? -1 : 0}
          disabled={disabled || choosing && card.expired}
          onClick={() => bringForward(card)} onKeyDown={keyboard}>
          <PaymentCard card={card} />
          <span className="wallet-card-tab" aria-hidden="true"><CardBrand brand={card.brand} /><span>{card.label}</span><strong>···· {card.last4}</strong></span>
        </button>;
      })}
    </div>
    <div className="wallet-active-details">
      <div><h3>{active.label}</h3><p>{active.brand} · {active.last4} · Vence {String(active.expiryMonth).padStart(2,"0")}/{String(active.expiryYear).slice(-2)}</p>
        {active.expired ? <span className="wallet-card-status expired">Tarjeta vencida</span> :
          choosing && active.id === selectedId && <span className="wallet-card-status"><Icon name="check" />Seleccionada para pagar</span>}
      </div>
    </div>
    {(onEdit || onRemove) && <div className="wallet-card-actions">
      {onEdit && <button type="button" className="shop-text-button" disabled={disabled} data-edit-card={active.id}
        onClick={() => onEdit(active)} aria-label={"Editar tarjeta " + active.label}><Icon name="edit" />Editar</button>}
      {onRemove && <button type="button" className="shop-text-button" disabled={disabled} onClick={() => onRemove(active)}
        aria-label={"Quitar tarjeta " + active.label}><Icon name="trash" />{removingId === active.id ? "Quitando…" : "Quitar"}</button>}
    </div>}
    <nav className="wallet-deck-navigation" aria-label="Recorrer tarjetas">
      <button type="button" className="icon-button glass" disabled={disabled || eligible.length < 2}
        onClick={() => next(-1)} aria-label="Tarjeta anterior"><Icon name="left" /></button>
      <span aria-live="polite">Tarjeta {index + 1} de {cards.length}</span>
      <button type="button" className="icon-button glass" disabled={disabled || eligible.length < 2}
        onClick={() => next(1)} aria-label="Tarjeta siguiente"><Icon name="right" /></button>
    </nav>
  </div>;
}
