import { useState } from 'react'
import { Link } from 'react-router-dom'
import { adminWrite } from '../api/axios'
import { useAuth } from '../auth-context'
import { orderDate } from '../order-format'
import { ReviewDistribution, ReviewScore } from '../ProductReviews'
import { adminError, useAdminList } from './admin-data'
import { AdminHeading, AdminLoad, AdminPagination, AdminSearch } from './AdminUI'

const statuses = { pending: 'En attente', approved: 'Approuvés', rejected: 'Rejetés' }
const reviewStatus = { pending: 'En attente', approved: 'Approuvé', rejected: 'Rejeté' }
const tones = { pending: 'pending', approved: 'delivered', rejected: 'cancelled' }

export default function AdminReviews() {
  const { request, params, filter } = useAdminList('/reviews')
  const { token } = useAuth()
  const [confirmation, setConfirmation] = useState(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(null)
  const search = params.get('search') ?? ''

  async function act(review, status) {
    if (busy) return
    setBusy(true)
    setNotice(null)
    try {
      if (status === 'delete') {
        await adminWrite(token, 'delete', '/reviews/' + review.id, { revision: review.revision })
      } else {
        await adminWrite(token, 'patch', '/reviews/' + review.id + '/status', { status, revision: review.revision })
      }
      setNotice({ text: status === 'delete' ? 'Avis supprimé.' : status === 'approved' ? 'Avis approuvé.' : 'Avis rejeté.' })
      setConfirmation(null)
      request.retry()
    } catch (error) {
      setNotice({ error: true, text: adminError(error) })
      if ([404, 409].includes(error.response?.status)) {
        setConfirmation(null)
        request.retry()
      }
    } finally {
      setBusy(false)
    }
  }

  return <>
    <AdminHeading title="Avis clients">Modération des commentaires issus d’achats vérifiés.</AdminHeading>
    <div className="admin-filters">
      <AdminSearch key={search} value={search} onSubmit={(value) => filter('search', value)} placeholder="Commentaire, produit ou client" />
      <label className="field">Statut<select aria-label="Statut" value={params.get('status') ?? ''} onChange={(event) => filter('status', event.target.value)}>
        <option value="">Tous les statuts</option>{Object.entries(statuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <label className="field">Note<select aria-label="Note" value={params.get('rating') ?? ''} onChange={(event) => filter('rating', event.target.value)}>
        <option value="">Toutes les notes</option>{[1, 2, 3, 4, 5].map((rating) => <option key={rating} value={rating}>{rating} / 5</option>)}
      </select></label>
    </div>
    {notice && <p role={notice.error ? 'alert' : 'status'} className={'notice ' + (notice.error ? 'form-error' : 'admin-success')}>{notice.text}</p>}
    <AdminLoad request={request}>{({ reviews, summary, statuses: totals }) => <>
      <section className="admin-panel review-admin-stats">
        <h2>Statistiques des avis</h2>
        <dl className="admin-customer-stats">
          {Object.entries(statuses).map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{totals[key]}</dd></div>)}
        </dl>
        <ReviewScore average={summary.average} count={summary.count} />
        <ReviewDistribution summary={summary} />
      </section>
      {reviews.data.length ? <div className="review-moderation">
        {reviews.data.map((review) => <article className="admin-panel" key={review.id}>
          <header className="review-row">
            <strong>{review.product.name}</strong>
            <span className="admin-badge" data-tone={tones[review.status]}>{reviewStatus[review.status]}</span>
            <time dateTime={review.created_at}>{orderDate.format(new Date(review.created_at))}</time>
          </header>
          <div className="admin-actions">
            {review.product.is_active && <Link className="text-link" to={'/produits/' + review.product.id}>Voir le produit</Link>}
            <Link className="text-link" to={'/admin/clients/' + review.user.id}>{review.user.name}</Link>
            <span>{review.user.email}</span>
          </div>
          <ReviewScore average={review.rating} count={1} compact />
          <p>{review.comment}</p>
          <div className="admin-actions">
            {review.status === 'pending' && <>
              <button type="button" className="button button-dark" onClick={() => act(review, 'approved')} disabled={busy}>Approuver</button>
              <button type="button" className="button button-outline" onClick={() => act(review, 'rejected')} disabled={busy}>Rejeter</button>
            </>}
            {confirmation === review.id ? <>
              <button type="button" className="button button-dark" onClick={() => act(review, 'delete')} disabled={busy}>Confirmer la suppression</button>
              <button type="button" className="button button-outline" onClick={() => setConfirmation(null)} disabled={busy}>Conserver</button>
            </> : <button type="button" className="button button-outline" onClick={() => setConfirmation(review.id)} disabled={busy}>Supprimer</button>}
          </div>
        </article>)}
      </div> : <p className="notice">Aucun avis pour ces filtres.</p>}
      <AdminPagination result={reviews} onPage={(page) => filter('page', page)} />
    </>}</AdminLoad>
  </>
}
