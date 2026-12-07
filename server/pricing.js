import { fail } from "./auth.js";

// Precios ficticios de COMPRA digital en MXN; no son cotizaciones de proveedores.
// El ID distribuye precios dentro de cada rango; se fija al crear el producto.
export function moviePrice(title, today = new Date()) {
  if (title.kind !== "movie" || !Number.isSafeInteger(title.id) || title.id <= 0) {
    fail(400, "Solo se pueden comprar películas individuales.");
  }
  const release = title.presentation?.release_date;
  const releasedAt = /^\d{4}-\d{2}-\d{2}$/.test(release || "") ? Date.parse(release + "T00:00:00Z") : NaN;
  const days = Math.floor((today.getTime() - releasedAt) / 86400000);
  if (Number.isFinite(days) && days < 0) fail(409, "La película todavía no se ha estrenado.");
  const prices = !Number.isFinite(days) ? [99, 129, 149]
    : days <= 180 ? [249, 279, 299, 329]
    : days <= 730 ? [149, 169, 199, 229]
    : days <= 3650 ? [99, 129, 149, 169]
    : [79, 99, 129, 149, 169];
  return prices[title.id % prices.length];
}
