import { useCallback, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from './auth-context'
import { useCart } from './cart-context'
import { createOrder, getAddresses, getCart, getPaymentOptions, removeAddress, saveAddress, startPayment } from './api/axios'
import { money, orderError } from './order-format'
import { cashOnDelivery, redirectToStripe, stripeCard } from './payment'
import { RequestStatus } from './ShopLayout'
import useRequest from './use-request'

const fields = [
  { name: 'recipient', label: 'Nom du destinataire', autoComplete: 'shipping name', maxLength: 120 },
  { name: 'phone', label: 'Téléphone', autoComplete: 'shipping tel', type: 'tel', maxLength: 24 },
  { name: 'line1', label: 'Adresse', autoComplete: 'shipping address-line1', maxLength: 180 },
  { name: 'line2', label: 'Complément d’adresse', autoComplete: 'shipping address-line2', maxLength: 180, optional: true },
  { name: 'city', label: 'Ville', autoComplete: 'shipping address-level2', maxLength: 100 },
  { name: 'postal_code', label: 'Code postal', autoComplete: 'shipping postal-code', inputMode: 'numeric', pattern: '[0-9]{5}', maxLength: 5 },
]

function AddressForm({ address, token, onSaved, onClose }) {
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState({})
  const [message, setMessage] = useState('')

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setErrors({})
    setMessage('')
    const values = Object.fromEntries(new FormData(event.currentTarget))
    try {
      onSaved(await saveAddress(token, address?.id, values))
    } catch (error) {
      setErrors(error.response?.data?.errors || {})
      setMessage(orderError(error, 'Impossible d’enregistrer cette adresse.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="order-form" onSubmit={submit} aria-busy={busy}>
      <h3>{address ? 'Modifier l’adresse' : 'Nouvelle adresse'}</h3>
      <div className="order-fields">
        {fields.map(({ name, label, optional, ...props }) => (
          <label className="field" key={name}>
            <span>{label}{optional && ' (facultatif)'}</span>
            <input {...props} name={name} defaultValue={address?.[name] ?? ''} required={!optional}
              aria-invalid={errors[name] ? true : undefined} aria-describedby={errors[name] ? name + '-error' : undefined} />
            {errors[name] && <span id={name + '-error'} className="field-error">{errors[name][0]}</span>}
          </label>
        ))}
      </div>
      {message && <p className="form-error" role="alert">{message}</p>}
      <div className="order-actions">
        <button className="button button-dark" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer l’adresse'}</button>
        {onClose && <button className="button button-outline" type="button" disabled={busy} onClick={onClose}>Fermer le formulaire</button>}
      </div>
    </form>
  )
}

export default function Checkout() {
  const { token, user } = useAuth()
  const { cart, request: cartRequest, busy: cartBusy, mutate } = useCart()
  const navigate = useNavigate()
  const paymentOptions = useRequest(getPaymentOptions)
  const [method, setMethod] = useState(cashOnDelivery)
  const [redirecting, setRedirecting] = useState(false)
  const addressRequest = useRequest(useCallback((signal) => getAddresses(token, signal), [token]))
  const [addresses, setAddresses] = useState(null)
  const [selected, setSelected] = useState(null)
  const [editor, setEditor] = useState(null)
  const [deleteId, setDeleteId] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [addressError, setAddressError] = useState('')
  const [message, setMessage] = useState('')
  const storageKey = 'agrinova.checkout.' + user.id
  const [attempt, setAttempt] = useState(() => JSON.parse(sessionStorage.getItem(storageKey) || 'null'))
  const list = addresses ?? addressRequest.data
  const chosen = list?.find(({ id }) => id === selected) ?? list?.[0]
  const addressForm = editor || (list && !list.length ? 'new' : null)

  function save(saved) {
    setAddresses([saved, ...list.filter(({ id }) => id !== saved.id)])
    setSelected(saved.id)
    setEditor(null)
  }

  async function remove(id) {
    setDeleting(true)
    setAddressError('')
    try {
      await removeAddress(token, id)
      setAddresses(list.filter((address) => address.id !== id))
      setDeleteId(null)
    } catch (error) {
      setAddressError(orderError(error, 'Impossible de supprimer cette adresse.'))
    } finally {
      setDeleting(false)
    }
  }

  async function submit() {
    setMessage('')
    const payload = attempt ?? { address_id: chosen.id, idempotency_key: crypto.randomUUID(), payment_method: method }
    let order
    try {
      await mutate(async () => {
        sessionStorage.setItem(storageKey, JSON.stringify(payload))
        setAttempt(payload)
        order = await createOrder(token, payload)
        return getCart(token).catch(() => ({ items: [], item_count: 0, total: '0.00' }))
      })
      if (order) {
        sessionStorage.removeItem(storageKey)
        if (order.payment_method === stripeCard) {
          setRedirecting(true)
          try {
            const { url } = await startPayment(token, order.id)
            redirectToStripe(url)
          } catch {
            navigate('/paiement/' + order.id + '/echec', { replace: true })
          } finally {
            setRedirecting(false)
          }
        } else {
          navigate('/commande/confirmation/' + order.id, { replace: true })
        }
      }
    } catch (error) {
      if ([401, 404, 409, 422].includes(error.response?.status)) {
        sessionStorage.removeItem(storageKey)
        setAttempt(null)
      }
      setMessage(orderError(error, 'Impossible de confirmer la commande. Réessayez avec la même tentative.'))
    }
  }

  return (
    <div className="container page">
      <Link className="text-link" to="/panier">Retour au panier</Link>
      <header className="page-heading order-heading"><h1>Passer la commande</h1></header>
      {!cart && <RequestStatus request={cartRequest} loading="Chargement du panier…" />}
      {cart && !cart.items.length && !attempt && (
        <div className="notice empty"><h2>Votre panier est vide</h2><Link className="text-link" to="/catalogue">Voir le catalogue</Link></div>
      )}
      {(cart?.items.length > 0 || attempt) && (
        <div className="checkout-grid">
          <section className="order-panel" aria-labelledby="delivery-title">
            <h2 id="delivery-title">Livraison au Maroc</h2>
            {attempt ? <p>Une validation est en cours. Réessayez pour retrouver le résultat de la même tentative.</p> : (
              <>
                <RequestStatus request={addressRequest} loading="Chargement des adresses…" />
                {list?.length > 0 && (
                  <fieldset className="address-list">
                    <legend>Adresse de livraison</legend>
                    {list.map((address) => (
                      <div className="address-option" key={address.id}>
                        <label>
                          <input type="radio" name="shipping-address" checked={chosen?.id === address.id} onChange={() => setSelected(address.id)} />
                          <span><strong>{address.recipient}</strong><br />{address.line1}, {address.postal_code} {address.city}<br />{address.phone}</span>
                        </label>
                        <div className="order-actions">
                          <button type="button" className="button button-outline" disabled={deleting} onClick={() => { setEditor(address); setDeleteId(null) }}>Modifier</button>
                          {deleteId === address.id ? (
                            <button type="button" className="button button-outline" disabled={deleting} onClick={() => remove(address.id)}>Confirmer la suppression</button>
                          ) : <button type="button" className="button button-outline" disabled={deleting} onClick={() => { setDeleteId(address.id); setEditor(null) }}>Supprimer</button>}
                        </div>
                      </div>
                    ))}
                  </fieldset>
                )}
                {addressError && <p className="form-error" role="alert">{addressError}</p>}
                {addressForm ? <AddressForm key={addressForm.id ?? 'new'} address={addressForm === 'new' ? undefined : addressForm}
                  token={token} onSaved={save} onClose={list.length ? () => setEditor(null) : undefined} /> : (
                  list && <button type="button" className="button button-outline" onClick={() => { setEditor('new'); setDeleteId(null) }}>Ajouter une adresse</button>
                )}
              </>
            )}
          </section>
          <section className="order-panel order-summary" aria-labelledby="summary-title">
            <h2 id="summary-title">Récapitulatif</h2>
            {cart?.items.length > 0 && (
              <>
                <ul className="order-lines">
                  {cart.items.map(({ id, product, quantity, subtotal }) => <li key={id}><span>{product.name} × {quantity}</span><strong>{money.format(subtotal)}</strong></li>)}
                </ul>
                <dl className="order-totals">
                  <div><dt>Sous-total</dt><dd>{money.format(cart.total)}</dd></div>
                  <div><dt>Livraison</dt><dd>Gratuite</dd></div>
                  <div><dt>Total estimé</dt><dd><strong>{money.format(cart.total)}</strong></dd></div>
                </dl>
              </>
            )}
            <fieldset className="address-list">
              <legend>Mode de paiement</legend>
              <label className="address-option"><span><input type="radio" name="payment_method" checked={(attempt?.payment_method ?? method) === cashOnDelivery}
                disabled={Boolean(attempt)} onChange={() => setMethod(cashOnDelivery)} /> Paiement à la livraison</span></label>
              <label className="address-option"><span><input type="radio" name="payment_method" checked={(attempt?.payment_method ?? method) === stripeCard}
                disabled={Boolean(attempt) || !paymentOptions.data?.stripe_test_enabled} onChange={() => setMethod(stripeCard)} /> Carte bancaire (test Stripe)</span></label>
              {paymentOptions.status !== 'loading' && !paymentOptions.data?.stripe_test_enabled && <p>Carte indisponible sur cet environnement.</p>}
            </fieldset>
            {message && <p className="form-error" role="alert">{message}</p>}
            <button type="button" className="button button-dark" disabled={cartBusy || redirecting || (!attempt && (!chosen || Boolean(addressForm) || deleting))} onClick={submit}>
              {cartBusy || redirecting ? 'Validation…' : attempt ? 'Réessayer la validation' : 'Confirmer ma commande'}
            </button>
          </section>
        </div>
      )}
    </div>
  )
}
