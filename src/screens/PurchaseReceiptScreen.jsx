import { useShopping } from "../application/ShoppingContext";
import { useResource } from "../application/useResource";
import { shopRequest } from "../services/shopApi";
import { PurchaseLines, ShoppingAccess } from "../components/ShoppingUI";
import Icon from "../components/Icon";
import { money, purchaseDate } from "../presentation/shopping";

export default function PurchaseReceiptScreen({ id }) {
  const shop = useShopping();
  const resource = useResource(signal => shop.user ? shopRequest("purchase?id=" + encodeURIComponent(id), undefined, signal) : null,
    [id, shop.user?.id]);
  if (!shop.user) return <ShoppingAccess title="Tu comprobante" loading={shop.authLoading} />;
  const purchase = resource.data?.purchase;
  return <section className="shop-page shop-receipt">
    <a className="shop-text-link" href="#/compras"><Icon name="left" />Mis compras</a>
    {resource.loading ? <p className="shop-loading" role="status">Consultando tu comprobante…</p> :
      resource.error ? <div className="shop-empty"><h1>No pudimos cargar esta compra.</h1><p className="shop-error" role="alert">{resource.error}</p><button className="button glass" onClick={resource.retry}>Reintentar</button></div> :
      purchase && <>
        <header className="shop-receipt-heading">
          <span className="shop-success-mark"><Icon name="check" /></span>
          <h1>Compra completada.</h1>
          <p>{purchase.items.length === 1 ? "Tu película quedó guardada" : "Tus películas quedaron guardadas"} en tu historial. No se realizó ningún cargo.</p>
        </header>
        <dl className="shop-receipt-meta">
          <div><dt>Fecha</dt><dd>{purchaseDate(purchase.createdAt)}</dd></div>
          <div><dt>Referencia</dt><dd>{purchase.id.slice(0, 8).toUpperCase()}</dd></div>
          <div><dt>Estado</dt><dd>Compra confirmada</dd></div>
          {purchase.paymentCard && <div><dt>Tarjeta</dt><dd>{purchase.paymentCard.brand} ···· {purchase.paymentCard.last4} · {purchase.paymentCard.label}</dd></div>}
        </dl>
        <PurchaseLines items={purchase.items} />
        <div className="shop-receipt-total"><span>Total de la compra</span><strong>{money(purchase.totalAmount)} <small>MXN</small></strong></div>
        <div className="shop-receipt-links"><a className="button light" href="#/peliculas">Seguir explorando</a><a className="button glass" href="#/compras">Ver mis compras</a></div>
      </>}
  </section>;
}
