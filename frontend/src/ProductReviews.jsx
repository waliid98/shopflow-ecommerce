import { useCallback, useState } from 'react'
import { Link } from 'react-router-dom'
import { BadgeCheck, Star } from 'lucide-react'
import { deleteReview, getOwnReview, getReviews, saveReview } from './api/axios'
import { useAuth } from './auth-context'
import { orderDate, orderError } from './order-format'
import { RequestStatus } from './ShopLayout'
import useRequest from './use-request'
import './reviews.css'

const notes = [1, 2, 3, 4, 5]
const labels = { pending: 'En attente de modération', approved: 'Publié', rejected: 'Refusé' }
const formatAverage = new Intl.NumberFormat('fr-MA', { maximumFractionDigits: 2 })

export function ReviewScore({ average, count, compact = false }) {
  if (!count) return <span className="review-unrated">Aucun avis</span>
  return <span className="review-score" data-compact={compact}>
    <span className="review-stars" aria-hidden="true">{(compact ? [1] : notes).map((note) =>
      <Star key={note} size={compact ? 15 : 19} fill={compact || Number(average) >= note - .5 ? 'currentColor' : 'none'} />)}</span>
    <span><strong>{formatAverage.format(average)} / 5</strong> · {count} avis</span>
  </span>
}

export function ReviewDistribution({ summary }) {
  return <ul className="review-distribution" aria-label="Distribution des notes">
    {notes.slice().reverse().map((rating) => {
      const count = summary.distribution[rating]
      return <li key={rating}><span>{rating} <Star size={12} aria-hidden="true" /></span>
        <span className="review-meter" aria-hidden="true"><span style={{ width: (summary.count ? count / summary.count * 100 : 0) + '%' }} /></span>
        <span>{count}</span></li>
    })}
  </ul>
}

function ReviewForm({ review, busy, onSave, onClose }) {
  const [rating, setRating] = useState(review?.rating ?? 0)
  const [hover, setHover] = useState(0)
  return <form className="review-form" onSubmit={(event) => {
    event.preventDefault()
    onSave({ rating, comment: new FormData(event.currentTarget).get('comment') })
  }}>
    <fieldset className="review-rating-field">
      <legend>Votre note</legend>
      <div className="review-rating-options" onMouseLeave={() => setHover(0)}>
        {notes.map((note) => <label key={note} title={note + ' sur 5'} onMouseEnter={() => setHover(note)}>
          <input className="review-visually-hidden" type="radio" name="rating" value={note} checked={rating === note}
            onChange={() => setRating(note)} required disabled={busy} aria-label={note + ' sur 5'} />
          <Star size={27} aria-hidden="true" fill={(hover || rating) >= note ? 'currentColor' : 'none'} />
        </label>)}
      </div>
    </fieldset>
    <label className="field">Votre commentaire
      <textarea name="comment" rows="4" maxLength={2000} required defaultValue={review?.comment ?? ''} disabled={busy} />
    </label>
    <div className="order-actions">
      <button className="button button-dark" disabled={busy}>{busy ? 'Envoi…' : 'Envoyer pour modération'}</button>
      {onClose && <button className="button button-outline" type="button" onClick={onClose} disabled={busy}>Fermer le formulaire</button>}
    </div>
  </form>
}

function ClientReviewEditor({ token, productId, onChange }) {
  const request = useRequest(useCallback((signal) => getOwnReview(token, productId, signal), [token, productId]))
  const [override, setOverride] = useState(undefined)
  const [editing, setEditing] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const review = override !== undefined ? override : request.data?.review

  async function mutate(action) {
    if (busy) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const saved = await action()
      setOverride(saved ?? null)
      setEditing(false)
      setConfirm(false)
      setMessage(saved ? 'Votre avis a été envoyé pour modération.' : 'Votre avis a été supprimé.')
      onChange?.()
    } catch (failure) {
      setError(orderError(failure, 'Impossible de mettre à jour votre avis.'))
      if ([404, 409].includes(failure.response?.status)) {
        setOverride(undefined)
        setEditing(false)
        setConfirm(false)
        request.retry()
      }
    } finally {
      setBusy(false)
    }
  }

  return <div className="review-editor">
    <h3>Votre avis</h3>
    <RequestStatus request={request} loading="Vérification de l’achat…" error="Impossible de charger votre avis." />
    {message && <p className="review-feedback" role="status">{message}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {review && !editing && <div className="review-own">
      <strong>{labels[review.status]}</strong><ReviewScore average={review.rating} count={1} compact />
      <p>{review.comment}</p>
      <div className="order-actions">
        {confirm ? <>
          <button type="button" className="button button-dark" disabled={busy} onClick={() => mutate(() => deleteReview(token, review.id))}>Confirmer la suppression</button>
          <button type="button" className="button button-outline" disabled={busy} onClick={() => setConfirm(false)}>Conserver</button>
        </> : <>
          <button type="button" className="button button-outline" onClick={() => setEditing(true)}>Modifier mon avis</button>
          <button type="button" className="button button-outline" onClick={() => setConfirm(true)}>Supprimer mon avis</button>
        </>}
      </div>
    </div>}
    {request.data?.eligible && (!review || editing) && <ReviewForm key={review?.id ?? 'new'} review={review} busy={busy}
      onSave={(data) => mutate(() => saveReview(token, productId, review?.id, data))}
      onClose={editing ? () => setEditing(false) : undefined} />}
    {request.data && !request.data.eligible && !review && <p>L’avis est disponible après la livraison de ce produit.</p>}
  </div>
}

export function CustomerReview({ productId, onChange }) {
  const { status, user, token } = useAuth()
  if (status === 'guest') return <p><Link className="text-link" to="/connexion"
    state={{ returnTo: '/produits/' + productId }}>Connectez-vous</Link> pour donner votre avis après livraison.</p>
  if (status !== 'ready' || user.role !== 'client') return null
  return <ClientReviewEditor key={productId} productId={productId} token={token} onChange={onChange} />
}

export default function ProductReviews({ productId }) {
  const [sort, setSort] = useState('recent')
  const [page, setPage] = useState(1)
  const request = useRequest(useCallback((signal) => getReviews(productId, sort, page, signal), [productId, sort, page]))
  const result = request.data
  return <section id="avis" aria-labelledby="reviews-title" className="product-reviews">
    <div className="section-heading"><h2 id="reviews-title">Avis clients</h2></div>
    <RequestStatus request={request} loading="Chargement des avis…" error="Impossible de charger les avis." />
    <div className="review-grid">
      <aside className="order-panel review-summary">
        <h3>Évaluation du produit</h3>
        {result && <><ReviewScore average={result.summary.average} count={result.summary.count} />
          <ReviewDistribution summary={result.summary} /></>}
        <CustomerReview productId={productId} onChange={() => {
          if (page === 1) request.retry()
          else setPage(1)
        }} />
      </aside>
      <div className="review-commentary">
        <label className="category-select">Trier les avis
          <select aria-label="Trier les avis" value={sort} onChange={(event) => { setSort(event.target.value); setPage(1) }}>
            <option value="recent">Les plus récents</option>
            <option value="highest">Notes décroissantes</option>
            <option value="lowest">Notes croissantes</option>
          </select>
        </label>
        {result && (result.reviews.data.length ? <ul className="review-list">
          {result.reviews.data.map((review) => <li className="order-panel" key={review.id}>
            <header className="review-row"><strong>{review.author}</strong>
              <span className="review-verified"><BadgeCheck size={16} aria-hidden="true" /> Achat vérifié</span>
              <time dateTime={review.created_at}>{orderDate.format(new Date(review.created_at))}</time>
            </header>
            <div className="review-single-score" aria-label={review.rating + ' sur 5'}>
              <Star size={16} fill="currentColor" aria-hidden="true" /> {review.rating}/5
            </div>
            <p>{review.comment}</p>
          </li>)}
        </ul> : <p className="notice">Aucun avis approuvé sur cette page.</p>)}
        {result && (result.reviews.last_page > 1 || page > 1) && <nav className="pagination" aria-label="Pagination des avis">
          <button type="button" className="button button-outline" disabled={page <= 1} onClick={() => setPage(Math.min(page - 1, result.reviews.last_page))}>Précédente</button>
          <span>Page {page} sur {result.reviews.last_page}</span>
          <button type="button" className="button button-outline" disabled={page >= result.reviews.last_page} onClick={() => setPage(page + 1)}>Suivante</button>
        </nav>}
      </div>
    </div>
  </section>
}
