import { useCallback, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import {
  BookOpen, ChevronLeft, ChevronRight, Dumbbell, Headphones, House, Package, Search, Shirt,
} from 'lucide-react'
import { getCategories, getProduct, getProducts } from './api/axios'
import AddToCart from './AddToCart'
import heroImage from './assets/shopflow-hero.png'
import useRequest from './use-request'
import { RequestStatus, SearchForm } from './ShopLayout'

const categoryIcons = {
  books: BookOpen,
  electronics: Headphones,
  fashion: Shirt,
  'home-living': House,
  sports: Dumbbell,
}

const price = new Intl.NumberFormat('fr-MA', { style: 'currency', currency: 'MAD' })
const loadLatest = (signal) => getProducts({}, signal)

export function ProductImage({ product, detail = false }) {
  const [failed, setFailed] = useState(false)
  const Icon = categoryIcons[product.category?.slug] || Package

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

  return (
    <div className="container home">
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-copy">
          <h1 id="hero-title">Les essentiels<br />du quotidien<span>.</span></h1>
          <p>Explorez le catalogue ShopFlow, de la tech à la maison en passant par la mode.</p>
          <Link className="button button-accent" to="/catalogue">Explorer le catalogue</Link>
        </div>
        <div className="hero-art"><img src={heroImage} alt="" fetchPriority="high" width="1254" height="1254" /></div>
      </section>
      <section className="section" aria-labelledby="categories-title">
        <div className="section-heading"><h2 id="categories-title">Parcourir les catégories</h2></div>
        <RequestStatus request={categories} />
        {categories.status === 'ready' && (
          categories.data.length ? <div className="category-grid">{categories.data.map((category) => {
            const Icon = categoryIcons[category.slug] || Package
            return (
              <Link className="category-card" key={category.id} to={`/catalogue?category_id=${category.id}`}>
                <span className="category-icon" data-category={category.slug}><Icon size={22} aria-hidden="true" /></span>
                <span><strong>{category.name}</strong><small>{category.products_count} produit{category.products_count !== 1 ? 's' : ''}</small></span>
              </Link>
            )
          })}</div> : <p>Aucune catégorie disponible.</p>
        )}
      </section>
      <section className="section" aria-labelledby="featured-title">
        <div className="section-heading">
          <h2 id="featured-title">Produits à découvrir</h2>
          <Link className="text-link" to="/catalogue">Tout le catalogue</Link>
        </div>
        <RequestStatus request={products} />
        {products.status === 'ready' && (products.data.data.length
          ? <ProductGrid products={products.data.data.slice(0, 4)} />
          : <p>Aucun produit disponible.</p>)}
      </section>
    </div>
  )
}

export function Catalog() {
  const [params, setParams] = useSearchParams()
  const search = params.get('search') || ''
  const category = params.get('category_id') || ''
  const page = Math.max(1, Number.parseInt(params.get('page'), 10) || 1)
  const categories = useRequest(getCategories)
  const products = useRequest(useCallback(
    (signal) => getProducts({ search: search || undefined, category_id: category || undefined, page }, signal),
    [search, category, page],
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
      <header className="page-heading"><h1>Catalogue</h1></header>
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
            <p className="stock">{product.stock > 0 ? `${product.stock} en stock` : 'Rupture de stock'}</p>
            <AddToCart key={product.id} product={product} />
            {product.description && <section><h2>Description</h2><p>{product.description}</p></section>}
          </div>
        </article>
      )}
    </div>
  )
}
