import { useCallback, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { cancelPayment, getPayment, startPayment } from './api/axios'
import { useAuth } from './auth-context'
import { money, orderError } from './order-format'
import { paymentLabel, redirectToStripe } from './payment'
import { RequestStatus } from './ShopLayout'
import useRequest from './use-request'

const titles = { retour: 'Suivi du paiement', annulation: 'Annulation du paiement', echec: 'Paiement par carte indisponible' }

export default function PaymentPage() {
  const { id, outcome } = useParams()
  const { token } = useAuth()
  const request = useRequest(useCallback((signal) => getPayment(token, id, signal), [token, id]))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)

  async function act(cancel = false) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (cancel) {
        await cancelPayment(token, id)
        setConfirm(false)
        request.retry()
      } else {
        const { url } = await startPayment(token, id)
        redirectToStripe(url)
      }
    } catch (failure) {
      setError(orderError(failure, 'Stripe n’a pas confirmé cette opération de test. Réessayez.'))
      request.retry()
    } finally {
      setBusy(false)
    }
  }

  return <div className="container page">
    <Link className="text-link" to="/mes-commandes">Mes commandes</Link>
    <header className="page-heading order-heading"><h1>{titles[outcome] ?? titles.retour}</h1></header>
    <RequestStatus request={request} loading="Vérification du paiement…" error="Impossible de charger ce paiement." />
    {error && <p className="form-error notice" role="alert">{error}</p>}
    {request.data && <section className="order-panel">
      <h2>{paymentLabel(request.data)}</h2>
      <p>{request.data.reference} · {money.format(request.data.total)}</p>
      {request.data.payment.status === 'pending' && <>
        <p>{request.data.payment.failed_at ? 'La carte a été refusée. Vous pouvez réessayer si la session Stripe est encore ouverte.' :
          outcome === 'annulation' ? 'Vous êtes revenu de Stripe. Vous pouvez reprendre le paiement ou annuler la réservation.' :
          'La commande attend une confirmation de Stripe. Les articles restent réservés.'}</p>
        <div className="order-actions">
          <button type="button" className="button button-dark" onClick={() => act()} disabled={busy}>Ouvrir Stripe Checkout</button>
          <button type="button" className="button button-outline" onClick={request.retry} disabled={busy}>Actualiser le statut</button>
          {confirm ? <>
            <button type="button" className="button button-outline" onClick={() => act(true)} disabled={busy}>Confirmer l’annulation du paiement</button>
            <button type="button" className="button button-outline" onClick={() => setConfirm(false)} disabled={busy}>Garder la réservation</button>
          </> : <button type="button" className="button button-outline" onClick={() => setConfirm(true)} disabled={busy}>Annuler le paiement</button>}
        </div>
      </>}
      {request.data.payment.status === 'paid' && <p>Stripe a confirmé le paiement de test.</p>}
      {['cancelled', 'failed'].includes(request.data.payment.status) && <p>La réservation est clôturée. Vous pouvez repasser commande depuis le catalogue.</p>}
      <p><Link className="text-link" to={'/mes-commandes/' + id}>Consulter la commande</Link></p>
    </section>}
  </div>
}
