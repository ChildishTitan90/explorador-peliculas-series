const pesos = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" });
export const money = value => pesos.format(value);
export const purchaseDate = value => new Date(value).toLocaleString("es-MX", {
  dateStyle: "long", timeStyle: "short", timeZone: "America/Mexico_City",
});
export const shoppingLogin = () => "#/acceso?volver=" + encodeURIComponent(location.hash || "#/carrito");
