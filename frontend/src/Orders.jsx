import { useCallback, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { cancelOrder, getOrder, getOrders } from './api/axios'
import { useAuth } from './auth-context'
import { money, orderDate, orderError, orderStatuses } from './order-format'
import { paymentLabel, stripeCard } from './payment'
import { RequestStatus } from './ShopLayout'
import useRequest from './use-request'
import { CustomerReview } from './ProductReviews'

const steps = ['pending', 'confirmed', 'shipped', 'delivered']

function Status({ value }) {
  return <span className="stock" data-available={value !== 'cancelled'}>{orderStatuses[value] || value}</span>
}

export function Orders() {
  const { token } = useAuth()
  const [params] = useSearchParams()
  const page = Math.max(1, Number.parseInt(params.get('page'), 10) || 1)
  const request = useRequest(useCallback((signal) => getOrders(token, page, signal), [token, page]))
  const result = request.data

  return (
    <div className="container page">
      <header className="page-heading"><h1>Mes commandes</h1></header>
      <RequestStatus request={request} loading="Chargement des commandes…" error="Impossible de charger vos commandes." />
      {result && (result.data.length ? (
        <>
          <ul className="order-list">
            {result.data.map((order) => (
              <li key={order.id}>
                <Link className="order-panel order-list-link" to={'/mes-commandes/' + order.id}>
                  <span><strong>{order.reference}</strong><br /><time dateTime={order.created_at}>{orderDate.format(new Date(order.created_at))}</time><br />{paymentLabel(order)}</span>
                  <Status value={order.status} />
                  <strong>{money.format(order.total)}</strong>
                </Link>
              </li>
            ))}
          </ul>
          {result.last_page > 1 && <nav className="pagination" aria-label="Pagination des commandes">
            {page > 1 && <Link className="button button-outline" to={'?page=' + (page - 1)}>Précédente</Link>}
            <span>Page {page} sur {result.last_page}</span>
            {page < result.last_page && <Link className="button button-outline" to={'?page=' + (page + 1)}>Suivante</Link>}
          </nav>}
        </>
      ) : <div className="notice empty"><h2>{result.total ? 'Aucune commande sur cette page' : 'Vous n’avez pas encore de commande'}</h2>
        <Link className="text-link" to={result.total ? '/mes-commandes' : '/catalogue'}>{result.total ? 'Revenir à la première page' : 'Voir le catalogue'}</Link>
      </div>)}
    </div>
  )
}

function OrderView({ id, confirmation }) {
  const { token } = useAuth()
  const request = useRequest(useCallback((signal) => getOrder(token, id, signal), [token, id]))
  const [updated, setUpdated] = useState(null)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [reviewProduct, setReviewProduct] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const order = updated ?? request.data

  async function cancel() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      setUpdated(await cancelOrder(token, id))
      setConfirmCancel(false)
    } catch (error) {
      setError(orderError(error, 'Impossible d’annuler cette commande.'))
      if (error.response?.status === 409) {
        request.retry()
        setConfirmCancel(false)
      }
    } finally {
      setBusy(false)
    }
  }

  const address = order?.delivery_address

  return (
    <div className="container page">
      <Link className="text-link" to="/mes-commandes">Mes commandes</Link>
      <header className="page-heading order-heading"><h1>{confirmation ? 'Commande enregistrée' : 'Détail de la commande'}</h1></header>
      {request.code === 404 ? <p className="notice" role="alert">Commande introuvable.</p> :
        <RequestStatus request={request} loading="Chargement de la commande…" error="Impossible de charger cette commande." />}
      {order && (
        <>
          <div className="order-panel order-meta">
            <div><h2>{order.reference}</h2><p>Passée le <time dateTime={order.created_at}>{orderDate.format(new Date(order.created_at))}</time></p></div>
            <div role="status"><Status value={order.status} /></div>
          </div>
          {order.status !== 'cancelled' && <ol className="order-progress" aria-label="Suivi de la commande">
            {steps.map((step, index) => <li key={step} aria-current={step === order.status ? 'step' : undefined}
              data-reached={index <= steps.indexOf(order.status)}>{orderStatuses[step]}</li>)}
          </ol>}
          <div className="checkout-grid">
            <section className="order-panel">
              <h2>Adresse de livraison</h2>
              <address>{address.recipient}<br />{address.line1}<br />{address.line2 && <>{address.line2}<br /></>}
                {address.postal_code} {address.city}, Maroc<br />{address.phone}<br />{address.email}</address>
              {error && <p className="form-error" role="alert">{error}</p>}
              {confirmation ? <Link className="button button-dark" to={'/mes-commandes/' + order.id}>Suivre ma commande</Link> :
                order.status === 'pending' && order.payment_method !== stripeCard && (
                  <div className="order-actions">
                    {confirmCancel ? (
                      <>
                        <button type="button" className="button button-outline" disabled={busy} onClick={cancel}>{busy ? 'Annulation…' : 'Confirmer l’annulation'}</button>
                        <button type="button" className="button button-dark" disabled={busy} onClick={() => setConfirmCancel(false)}>Garder ma commande</button>
                      </>
                    ) : <button type="button" className="button button-outline" onClick={() => setConfirmCancel(true)}>Annuler la commande</button>}
                  </div>
                )}
            </section>
            <section className="order-panel order-summary">
              <h2>Articles commandés</h2>
              <ul className="order-lines">
                {order.items.map((item) => <li key={item.id}>
                  <span>{item.product_name}<small>{item.quantity} × {money.format(item.unit_price)}</small></span>
                  <strong>{money.format(item.subtotal)}</strong>
                </li>)}
              </ul>
              <dl className="order-totals">
                <div><dt>Sous-total</dt><dd>{money.format(order.subtotal)}</dd></div>
                <div><dt>Livraison</dt><dd>{money.format(order.shipping_fee)}</dd></div>
                <div><dt>Total</dt><dd><strong>{money.format(order.total)}</strong></dd></div>
              </dl>
              <p><strong>{paymentLabel(order)}</strong></p>
              {order.payment_method === stripeCard && <Link className="text-link" to={'/paiement/' + order.id + '/retour'}>Suivre le paiement</Link>}
            </section>
          </div>
          {order.status === 'delivered' && <section className="order-panel order-review-list">
            <h2>Évaluer mes achats</h2>
            {order.items.map((item) => <div key={item.id}>
              <button type="button" className="button button-outline" aria-expanded={reviewProduct === item.product_id}
                onClick={() => setReviewProduct(reviewProduct === item.product_id ? null : item.product_id)}>
                Donner mon avis sur {item.product_name}
              </button>
              {reviewProduct === item.product_id && <CustomerReview productId={item.product_id} />}
            </div>)}
          </section>}
        </>
      )}
    </div>
  )
}

export function OrderDetail({ confirmation = false }) {
  const { id } = useParams()
  return <OrderView key={id} id={id} confirmation={confirmation} />
}
