import { useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Search, ShoppingCart, UserRound } from 'lucide-react'
import { useAuth } from './auth-context'
import { useCart } from './cart-context'

function Brand() {
  return <Link className="brand" to="/"><img className="brand-mark" src="/favicon.svg" width="38" height="38" alt="" />AgriNova</Link>
}

export function SearchForm({ initialValue = '', onSearch, label = 'Rechercher un produit' }) {
  const [value, setValue] = useState(initialValue)

  return (
    <form className="search-form" role="search" aria-label={label} onSubmit={(event) => {
      event.preventDefault()
      onSearch(value.trim())
    }}>
      <input aria-label={label} type="search" placeholder="Rechercher un produit…" value={value}
        onChange={(event) => setValue(event.target.value)} />
      <button aria-label="Lancer la recherche" type="submit"><Search size={19} aria-hidden="true" /></button>
    </form>
  )
}

export function RequestStatus({ request, loading = 'Chargement…', error = 'Impossible de charger les données.' }) {
  if (request.status === 'loading') return <p className="notice" role="status">{loading}</p>
  if (request.status === 'error') return (
    <div className="notice"><p role="alert">{error}</p><button className="button button-outline" onClick={request.retry}>Réessayer</button></div>
  )
  return null
}

export default function ShopLayout() {
  const navigate = useNavigate()
  const location = useLocation()
  const [params] = useSearchParams()
  const { status } = useAuth()
  const cart = useCart()?.cart
  const count = cart?.item_count
  const search = location.pathname === '/catalogue' ? params.get('search') || '' : ''
  const accountPath = status === 'guest' ? '/connexion' : '/profil'

  function searchCatalog(value) {
    const next = new URLSearchParams(location.pathname === '/catalogue' ? location.search : '')
    if (value) next.set('search', value)
    else next.delete('search')
    next.delete('page')
    navigate({ pathname: '/catalogue', search: next.toString() })
  }

  return (
    <>
      <a className="skip-link" href="#contenu">Aller au contenu</a>
      <header className="site-header">
        <div className="container navbar">
          <Brand />
          <nav className="nav-links" aria-label="Navigation principale">
            <NavLink end to="/">Accueil</NavLink>
            <NavLink to="/catalogue">Catalogue</NavLink>
          </nav>
          <div className="nav-search"><SearchForm key={search} initialValue={search} label="Rechercher dans la boutique" onSearch={searchCatalog} /></div>
          <div className="nav-actions">
            <Link className="nav-account" to={accountPath}><UserRound size={19} aria-hidden="true" /><span>Compte</span></Link>
            <NavLink className="cart-button" aria-label={count === undefined ? 'Panier' : `Panier, ${count} article${count === 1 ? '' : 's'}`} to="/panier">
              <ShoppingCart size={20} aria-hidden="true" />
              {count !== undefined && <span className="cart-count" aria-hidden="true">{count > 99 ? '99+' : count}</span>}
            </NavLink>
          </div>
        </div>
      </header>
      <main id="contenu" tabIndex={-1}><Outlet /></main>
      <footer className="site-footer">
        <div className="container footer-inner">
          <div><Brand /><p>L’agriculture de demain, aujourd’hui.</p></div>
          <nav aria-label="Pied de page">
            <Link to="/catalogue">Catalogue</Link>
            <Link to={accountPath}>Mon compte</Link>
            <Link to="/panier">Panier</Link>
          </nav>
        </div>
      </footer>
    </>
  )
}
