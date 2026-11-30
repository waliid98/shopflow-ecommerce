import { useCallback, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowDownRight, ArrowUpRight, ChevronLeft, ChevronRight, Package, Search,
} from 'lucide-react'
import { getCategories, getProduct, getProducts } from './api/axios'
import AddToCart from './AddToCart'
import ProductReviews, { ReviewScore } from './ProductReviews'
import { agriculture } from './agriculture'
import useRequest from './use-request'
import { RequestStatus, SearchForm } from './ShopLayout'


const price = new Intl.NumberFormat('fr-MA', { style: 'currency', currency: 'MAD' })
const loadLatest = (signal) => getProducts({}, signal)

export function ProductImage({ product, detail = false }) {
  const [failed, setFailed] = useState(false)
  const Icon = agriculture[product.category?.slug]?.icon || Package

  return (
    <div className="product-image" data-category={product.category?.slug}>
      {product.image && !failed ? (
        <img src={product.image} alt={detail ? product.name : ''} loading={detail ? 'eager' : 'lazy'}
          onError={() => setFailed(true)} />
      ) : (
        <span className="image-placeholder"><Icon size={38} strokeWidth={1.35} aria-hidden="true" />
          <span>Photo indisponible</span></span>
      )}
    </div>
  )
}

function ProductCard({ product }) {
  return (
    <article className="product-card">
      <Link className="product-link" to={`/produits/${product.id}`}>
        <ProductImage key={product.image} product={product} />
        <div className="product-info">
          {product.category && <span className="product-category">{product.category.name}</span>}
          <h3>{product.name}</h3>
          <ReviewScore average={product.review_average} count={product.review_count} compact />
          <div className="product-price"><strong>{price.format(product.price)}</strong><ChevronRight size={18} aria-hidden="true" /></div>
        </div>
      </Link>
    </article>
  )
}

function ProductGrid({ products }) {
  return <div className="product-grid">{products.map((product) => <ProductCard key={product.id} product={product} />)}</div>
}

export function Home() {
  const categories = useRequest(getCategories)
  const products = useRequest(loadLatest)
  const featured = products.data?.data.filter((product) =>
    product.category && Object.hasOwn(agriculture, product.category.slug),
  ).slice(0, 4)

  return (
    <div className="container home">
      <section className="hero" aria-labelledby="hero-title">
        <img className="hero-image" src="/agriculture/champs.webp" alt="" fetchPriority="high" />
        <div className="hero-copy">
          <p className="eyebrow">Boutique agricole · Maroc</p>
          <h1 id="hero-title">L’agriculture de demain, <em>aujourd’hui.</em></h1>
          <p>Du premier semis à l’équipement de votre exploitation, trouvez ce qu’il vous faut pour cultiver.</p>
          <Link className="button button-accent" to="/catalogue">Explorer le catalogue <ArrowUpRight size={18} aria-hidden="true" /></Link>
        </div>
      </section>
      <section className="section" aria-labelledby="categories-title">
        <div className="section-heading">
          <h2 id="categories-title">Tout pour vos cultures</h2>
          <Link className="text-link" to="/catalogue">Toutes les catégories <ArrowDownRight size={18} aria-hidden="true" /></Link>
        </div>
        <RequestStatus request={categories} />
        {categories.status === 'ready' && (
          categories.data.some((entry) => Object.hasOwn(agriculture, entry.slug)) ? <div className="category-grid">{Object.entries(agriculture).flatMap(([slug, info]) => {
            const category = categories.data.find((entry) => entry.slug === slug)
            if (!category) return []
            const Icon = info.icon
            return (
              <Link className="category-card" data-category={slug} key={category.id} to={`/catalogue?category_id=${category.id}`}>
                <img src={`/agriculture/${info.image}.webp`} alt="" loading="lazy" />
                <span className="category-icon"><Icon size={20} aria-hidden="true" /></span>
                <span className="category-copy"><strong>{category.name}</strong><small>{info.description}</small></span>
                <ArrowUpRight className="category-arrow" size={20} aria-hidden="true" />
              </Link>
            )
          })}</div> : <p className="notice">Les univers agricoles sont à retrouver dans le catalogue dès leur mise en ligne.</p>
        )}
      </section>
      <section className="section" aria-labelledby="featured-title">
        <div className="section-heading">
          <h2 id="featured-title">Produits à découvrir</h2>
          <Link className="text-link" to="/catalogue">Tout le catalogue</Link>
        </div>
        <RequestStatus request={products} />
        {featured && (featured.length
          ? <ProductGrid products={featured} />
          : <p className="notice">Aucun produit agricole récent à présenter.</p>)}
      </section>
    </div>
  )
}

export function Catalog() {
  const [params, setParams] = useSearchParams()
  const search = params.get('search') || ''
  const category = params.get('category_id') || ''
  const minimumRating = params.get('min_rating') || ''
  const page = Math.max(1, Number.parseInt(params.get('page'), 10) || 1)
  const categories = useRequest(getCategories)
  const products = useRequest(useCallback(
    (signal) => getProducts({ search: search || undefined, category_id: category || undefined, min_rating: minimumRating || undefined, page }, signal),
    [search, category, minimumRating, page],
  ))

  function updateFilter(key, value) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    next.delete('page')
    setParams(next)
  }

  function pageLink(number) {
    const next = new URLSearchParams(params)
    next.set('page', number)
    return `?${next}`
  }

  const result = products.data

  return (
    <div className="container page">
      <header className="page-heading"><h1>Catalogue</h1><p>Semences, irrigation et équipements pour vos cultures.</p></header>
      <div className="catalog-controls">
        <SearchForm key={search} initialValue={search} onSearch={(value) => updateFilter('search', value)} />
        <label className="category-select">
          <span>Catégorie</span>
          <select value={category} onChange={(event) => updateFilter('category_id', event.target.value)}>
            <option value="">Toutes les catégories</option>
            {category && !categories.data?.some((entry) => String(entry.id) === category) && <option value={category}>Catégorie sélectionnée</option>}
            {categories.data?.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select>
        </label>
        <label className="category-select">
          <span>Évaluation minimale</span>
          <select aria-label="Évaluation minimale" value={minimumRating} onChange={(event) => updateFilter('min_rating', event.target.value)}>
            <option value="">Toutes les notes</option>
            {[1, 2, 3, 4, 5].map((rating) => <option key={rating} value={rating}>{rating} / 5 et plus</option>)}
          </select>
        </label>
        <Link className="text-link" to="/catalogue">Réinitialiser</Link>
      </div>
      <RequestStatus request={categories} loading="Chargement des catégories…" error="Impossible de charger les catégories." />
      <RequestStatus request={products} loading="Chargement des produits…" />
      {result && (
        <>
          <p className="results-count" role="status">{result.total} produit{result.total !== 1 ? 's' : ''}</p>
          {result.data.length ? <ProductGrid products={result.data} /> : (
            <div className="notice empty"><Search aria-hidden="true" /><h2>Aucun résultat sur cette page</h2>
              <Link className="text-link" to={result.total ? pageLink(1) : '/catalogue'}>{result.total ? 'Revenir à la première page' : 'Voir tous les produits'}</Link>
            </div>
          )}
          {result.last_page > 1 && result.current_page <= result.last_page && (
            <nav className="pagination" aria-label="Pagination du catalogue">
              {result.current_page > 1 && <Link className="button button-outline" to={pageLink(result.current_page - 1)}><ChevronLeft size={17} aria-hidden="true" /> Précédente</Link>}
              <span>Page {result.current_page} sur {result.last_page}</span>
              {result.current_page < result.last_page && <Link className="button button-outline" to={pageLink(result.current_page + 1)}>Suivante <ChevronRight size={17} aria-hidden="true" /></Link>}
            </nav>
          )}
        </>
      )}
    </div>
  )
}

export function ProductDetail() {
  const { id } = useParams()
  const request = useRequest(useCallback((signal) => getProduct(id, signal), [id]))
  const product = request.data

  return (
    <div className="container page">
      <Link className="text-link" to="/catalogue"><ChevronLeft size={16} aria-hidden="true" /> Catalogue</Link>
      {request.code === 404 ? <h1>Produit introuvable</h1> : <RequestStatus request={request} />}
      {product && (
        <article className="product-detail">
          <ProductImage key={`${product.id}:${product.image}`} product={product} detail />
          <div className="detail-info">
            {product.category && <Link className="text-link" to={`/catalogue?category_id=${product.category.id}`}>{product.category.name}</Link>}
            <h1>{product.name}</h1>
            <strong className="detail-price">{price.format(product.price)}</strong>
            <p className="stock" data-available={product.stock > 0}>{product.stock > 0 ? `${product.stock} en stock` : 'Rupture de stock'}</p>
            <AddToCart key={product.id} product={product} />
            {product.description && <section><h2>Description</h2><p>{product.description}</p></section>}
          </div>
        </article>
      )}
      {product && <ProductReviews key={product.id} productId={product.id} />}
    </div>
  )
}
