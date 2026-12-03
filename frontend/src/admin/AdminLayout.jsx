import { Suspense, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, Boxes, ClipboardList, LayoutDashboard, LogOut, Menu, MessageSquareText, PanelLeftClose, PanelLeftOpen, ShoppingBag, Users } from 'lucide-react'
import { useAuth } from '../auth-context'
import './admin.css'

const destinations = [
  { path: '/admin', label: 'Vue d’ensemble', icon: LayoutDashboard },
  { path: '/admin/produits', label: 'Produits', icon: ShoppingBag },
  { path: '/admin/categories', label: 'Catégories', icon: Boxes },
  { path: '/admin/commandes', label: 'Commandes', icon: ClipboardList },
  { path: '/admin/clients', label: 'Clients', icon: Users },
  { path: '/admin/avis', label: 'Avis clients', icon: MessageSquareText },
]

export default function AdminLayout() {
  const { user, signOut } = useAuth()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function logout() {
    setBusy(true)
    setError('')
    try {
      await signOut()
      navigate('/connexion', { replace: true })
    } catch {
      setError('La déconnexion a échoué. Réessayez.')
      setBusy(false)
    }
  }

  if (user.role !== 'admin') return (
    <main className="container page">
      <div className="notice empty"><h1>Accès administrateur refusé</h1><Link className="text-link" to="/profil">Revenir à mon profil</Link></div>
    </main>
  )

  return (
    <div className="admin-shell" data-collapsed={collapsed} data-mobile-open={mobileOpen}>
      <a className="skip-link" href="#admin-contenu">Aller au contenu</a>
      <header className="admin-mobile">
        <Link to="/admin" className="brand"><img src="/favicon.svg" width="32" height="32" alt="" />AgriNova</Link>
        <button type="button" aria-expanded={mobileOpen} aria-controls="admin-navigation" className="admin-icon-button"
          onClick={() => setMobileOpen(!mobileOpen)} aria-label="Menu administratif"><Menu size={22} aria-hidden="true" /></button>
      </header>
      <aside className="admin-sidebar" id="admin-navigation" onKeyDown={(event) => {
        if (event.key === 'Escape') {
          setMobileOpen(false)
          globalThis.document.querySelector('.admin-mobile button')?.focus()
        }
      }}>
        <div className="admin-brand">
          <Link to="/admin" className="brand" aria-label="AgriNova administration"><img src="/favicon.svg" width="34" height="34" alt="" /><span>AgriNova</span></Link>
          <button className="admin-icon-button admin-collapse" type="button" onClick={() => setCollapsed(!collapsed)}
            aria-label={collapsed ? 'Développer la barre latérale' : 'Rétracter la barre latérale'} aria-expanded={!collapsed}>
            {collapsed ? <PanelLeftOpen size={18} aria-hidden="true" /> : <PanelLeftClose size={18} aria-hidden="true" />}
          </button>
        </div>
        <nav aria-label="Navigation administrative">
          {destinations.map(({ path, label, icon: Icon }) => (
            <NavLink key={path} to={path} end={path === '/admin'} aria-label={label} title={label} onClick={() => setMobileOpen(false)}>
              <Icon size={19} aria-hidden="true" /><span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="admin-sidebar-footer">
          <Link to="/" title="Retour à la boutique" aria-label="Retour à la boutique"><ArrowLeft size={18} aria-hidden="true" /><span>Retour à la boutique</span></Link>
          <button type="button" title="Se déconnecter" aria-label="Se déconnecter" disabled={busy} onClick={logout}><LogOut size={18} aria-hidden="true" /><span>Se déconnecter</span></button>
          {error && <p role="alert">{error}</p>}
        </div>
      </aside>
      <main id="admin-contenu" className="admin-main" tabIndex={-1}>
        <div className="admin-topline"><span>Administration</span><span>{user.name}</span></div>
        <Suspense key={pathname} fallback={<p className="notice" role="status">Chargement…</p>}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  )
}
