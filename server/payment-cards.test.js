import test from "node:test";
import assert from "node:assert/strict";
import { cardDraftToPayload, cardDetailsToPayload, expiryValid } from "../src/domain/paymentCards.js";
import { cardMetadata, cardUpdateMetadata } from "./payment-cards.js";

const now = new Date("2026-12-06T18:00:00Z");
const draft = { number: "4242 4242 4242 4242", holderName: "  Alex   García ", expiry: "12/28", cvv: "123", label: "Cine" };

test("el formulario produce solo metadatos y elimina número completo y CVV del payload", () => {
  const result = cardDraftToPayload(draft, now);
  assert.equal(result.demoCardCode, "visa");
  assert.equal(result.holderName, "ALEX GARCÍA");
  assert.equal(Object.hasOwn(result, "number"), false);
  assert.equal(Object.hasOwn(result, "cvv"), false);
  assert.ok(!JSON.stringify(result).includes("4242424242424242"));
});

test("solo admite números ficticios conocidos, CVV de prueba y vencimientos vigentes", () => {
  for (const [field, value] of [["number","4111111111111111"], ["cvv","12"], ["expiry","11/26"], ["expiry","13/28"], ["holderName",""]]) {
    assert.throws(() => cardDraftToPayload({ ...draft, [field]: value }, now), error => error.field === field);
  }
  assert.equal(expiryValid(12, 2026, now), true);
  assert.equal(expiryValid(11, 2026, now), false);
  assert.equal(expiryValid(1, 2027, now), true);
});

test("el backend rechaza datos sensibles extra e identificadores ficticios inventados", () => {
  const body = { demoCardCode: "mastercard", holderName: "Alex García", expiryMonth: 12,
    expiryYear: new Date().getUTCFullYear() + 2, label: "Cine" };
  const card = cardMetadata(body);
  assert.equal(card.brand, "Mastercard");
  assert.equal(card.last4, "4444");
  for (const extra of [{ cvv: "123" }, { number: "4242424242424242" }, { demoCardCode: "inventada" }]) {
    assert.throws(() => cardMetadata({ ...body, ...extra }), error => error.status === 400);
  }
});

test("la edición valida nombre, alias y vencimiento sin necesitar número ni CVV", () => {
  const details = cardDetailsToPayload({ holderName: "  Alex   García ", expiry: "12/28", label: "  Cine  " }, now);
  assert.deepEqual(details, { holderName: "ALEX GARCÍA", expiryMonth: 12, expiryYear: 2028, label: "Cine" });
  for (const [field, value] of [["holderName", ""], ["expiry", "11/26"], ["label", "a".repeat(31)]]) {
    assert.throws(() => cardDetailsToPayload({ ...draft, [field]: value }, now), error => error.field === field);
  }
  const body = { ...details, cardId: "12345678-1234-4234-9234-123456789abc", expiryYear: new Date().getUTCFullYear() + 2 };
  assert.equal(cardUpdateMetadata(body).holder, "ALEX GARCÍA");
  for (const extra of [{ cardId: "incorrecta" }, { cvv: "123" }, { number: "4242424242424242" }, { demoCardCode: "visa" }, { last4: "4444" }]) {
    assert.throws(() => cardUpdateMetadata({ ...body, ...extra }), error => error.status === 400);
  }
});
