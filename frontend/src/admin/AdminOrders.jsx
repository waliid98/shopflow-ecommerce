import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { adminWrite } from '../api/axios'
import { useAuth } from '../auth-context'
import { money, orderDate, orderStatuses } from '../order-format'
import { paymentLabel, stripeCard } from '../payment'
import { adminError, useAdminList, useAdminResource } from './admin-data'
import { AdminHeading, AdminLoad, AdminPagination, AdminSearch, AdminTable, OrderBadge, OrderTable } from './AdminUI'

const nextStatuses = {
  pending: [['confirmed', 'Confirmer'], ['cancelled', 'Annuler la commande']],
  confirmed: [['shipped', 'Marquer comme expédiée'], ['cancelled', 'Annuler la commande']],
  shipped: [['delivered', 'Marquer comme livrée']],
}

export function AdminOrders() {
  const { request, params, filter } = useAdminList('/orders')
  const search = params.get('search') ?? ''
  return <>
    <AdminHeading title="Commandes" />
    <div className="admin-filters">
      <AdminSearch key={search} value={search} onSubmit={(value) => filter('search', value)} placeholder="Référence, client ou e-mail" />
      <label className="field">Statut<select aria-label="Statut" value={params.get('status') ?? ''} onChange={(event) => filter('status', event.target.value)}>
        <option value="">Tous les statuts</option>{Object.entries(orderStatuses).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
      </select></label>
    </div>
    <AdminLoad request={request}>{(result) => <section className="admin-panel"><OrderTable orders={result.data} /><AdminPagination result={result} onPage={(page) => filter('page', page)} /></section>}</AdminLoad>
  </>
}

function OrderDetail({ id }) {
  const request = useAdminResource('/orders/' + id)
  const { token } = useAuth()
  const [updated, setUpdated] = useState(null)
  const [cancel, setCancel] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function update(status) {
    setBusy(true)
    setError('')
    try {
      setUpdated(await adminWrite(token, 'patch', '/orders/' + id + '/status', { status }))
      setCancel(false)
    } catch (error) {
      setError(adminError(error))
      if (error.response?.status === 409) {
        setUpdated(null)
        request.retry()
      }
    } finally {
      setBusy(false)
    }
  }

  return <>
    <Link className="text-link" to="/admin/commandes">Toutes les commandes</Link>
    <AdminHeading title="Détail de la commande" />
    {error && <p role="alert" className="notice form-error">{error}</p>}
    <AdminLoad request={request}>{(original) => {
      const order = updated ?? original
      const address = order.delivery_address
      const available = (nextStatuses[order.status] ?? []).filter(([status]) => order.payment_method !== stripeCard
        || (status !== 'cancelled' && (order.payment?.status === 'paid'
          || (status === 'delivered' && order.payment?.status === 'refunded'))))
      return <>
        <section className="admin-panel admin-order-title">
          <div><h2>{order.reference}</h2><p>{orderDate.format(new Date(order.created_at))} · {money.format(order.total)}</p></div>
          <div role="status"><OrderBadge status={order.status} /></div>
          <div className="admin-actions">
            {available.map(([status, label]) => <button key={status} type="button" disabled={busy}
              className={'button ' + (status === 'cancelled' ? 'button-outline' : 'button-dark')}
              onClick={() => status === 'cancelled' ? setCancel(true) : update(status)}>{label}</button>)}
          </div>
          {cancel && nextStatuses[order.status]?.some(([status]) => status === 'cancelled') && <div className="admin-confirm">
            <p>Annuler cette commande et remettre ses articles en stock ?</p>
            <button className="button button-dark" type="button" disabled={busy} onClick={() => update('cancelled')}>Confirmer l’annulation</button>
            <button className="button button-outline" type="button" disabled={busy} onClick={() => setCancel(false)}>Retour</button>
          </div>}
        </section>
        <div className="admin-detail-grid">
          <section className="admin-panel"><h2>Client et livraison</h2>
            <p><strong>{order.user?.name}</strong><br />{order.user?.email}</p>
            <address>{address.recipient}<br />{address.line1}<br />{address.line2 && <>{address.line2}<br /></>}{address.postal_code} {address.city}, Maroc<br />{address.phone}<br />{address.email}</address>
          </section>
          <section className="admin-panel"><h2>Articles et règlement</h2>
            <AdminTable label="Articles commandés" columns={['Produit', 'Quantité', 'Prix unitaire', 'Sous-total']}>
              {order.items.map((item) => <tr key={item.id}><td>{item.product_name}</td><td>{item.quantity}</td><td>{money.format(item.unit_price)}</td><td>{money.format(item.subtotal)}</td></tr>)}
            </AdminTable>
            <dl className="order-totals"><div><dt>Sous-total</dt><dd>{money.format(order.subtotal)}</dd></div><div><dt>Livraison</dt><dd>{money.format(order.shipping_fee)}</dd></div>
              <div><dt>Total</dt><dd><strong>{money.format(order.total)}</strong></dd></div></dl>
            <p>{paymentLabel(order)}{order.payment_method === stripeCard && ' · Stripe test'}</p>
          </section>
        </div>
      </>
    }}</AdminLoad>
  </>
}

export function AdminOrderDetail() {
  const { id } = useParams()
  return <OrderDetail id={id} key={id} />
}
