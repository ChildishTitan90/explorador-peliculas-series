// Números públicos de prueba: https://docs.stripe.com/testing#cards
// Solo se usan para la demostración local; no hay integración con una pasarela.
export const DEMO_CARDS = [
  { code: "visa", brand: "Visa", number: "4242424242424242", last4: "4242", name: "Visa" },
  { code: "mastercard", brand: "Mastercard", number: "5555555555554444", last4: "4444", name: "Mastercard" },
  { code: "visa_debit", brand: "Visa", number: "4000056655665556", last4: "5556", name: "Visa débito" },
  { code: "mastercard_debit", brand: "Mastercard", number: "5200828282828210", last4: "8210", name: "Mastercard débito" },
];

export const demoCardByCode = code => DEMO_CARDS.find(card => card.code === code);
export const cardNumber = value => value.replace(/\D/g, "").slice(0, 16).replace(/(\d{4})(?=\d)/g, "$1 ");
export const expiryText = value => value.replace(/\D/g, "").slice(0, 4).replace(/^(\d{2})(\d)/, "$1/$2");

export function expiryValid(month, year, now = new Date()) {
  const parts = new Intl.DateTimeFormat("en", { timeZone: "America/Mexico_City", year: "numeric", month: "numeric" }).formatToParts(now);
  const currentYear = Number(parts.find(part => part.type === "year").value);
  const currentMonth = Number(parts.find(part => part.type === "month").value);
  return Number.isInteger(month) && month >= 1 && month <= 12 && Number.isInteger(year)
    && year <= currentYear + 25 && (year > currentYear || year === currentYear && month >= currentMonth);
}

function invalid(field, message) {
  const error = new Error(message);
  error.field = field;
  throw error;
}

export function cardDetailsToPayload(draft, now = new Date()) {
  const holderName = draft.holderName.trim().replace(/\s+/g, " ").toUpperCase();
  if (holderName.length < 2 || [...holderName].length > 60) invalid("holderName", "Escribe un nombre de 2 a 60 caracteres.");
  const match = /^(\d{2})\/(\d{2})$/.exec(draft.expiry);
  const expiryMonth = match ? Number(match[1]) : 0;
  const expiryYear = match ? 2000 + Number(match[2]) : 0;
  if (!expiryValid(expiryMonth, expiryYear, now)) invalid("expiry", "Escribe una fecha MM/AA vigente.");
  const label = draft.label.trim();
  if ([...label].length > 30) invalid("label", "El alias admite hasta 30 caracteres.");
  return { holderName, expiryMonth, expiryYear, label: label || "Mi tarjeta" };
}

export function cardDraftToPayload(draft, now = new Date()) {
  const demo = DEMO_CARDS.find(card => card.number === draft.number.replace(/\s/g, ""));
  if (!demo) invalid("number", "Revisa el número de la tarjeta.");
  const details = cardDetailsToPayload(draft, now);
  if (!/^\d{3}$/.test(draft.cvv)) invalid("cvv", "Escribe un CVV de 3 dígitos.");
  // Nunca incluir number ni cvv en el cuerpo de la solicitud.
  return { demoCardCode: demo.code, ...details };
}
