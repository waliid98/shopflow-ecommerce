import { useEffect } from 'react'
import { BrowserRouter, Link, Route, Routes, useLocation } from 'react-router-dom'
import { AccountForm, PrivateRoute, Profile } from './Account'
import AuthProvider from './AuthProvider'
import { Catalog, Home, ProductDetail } from './Catalog'
import ShopLayout from './ShopLayout'

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

function NotFound() {
  return (
    <div className="container page">
      <h1>Page introuvable</h1>
      <Link className="text-link" to="/">Retour à l’accueil</Link>
    </div>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ScrollToTop />
        <Routes>
          <Route element={<ShopLayout />}>
            <Route index element={<Home />} />
            <Route path="catalogue" element={<Catalog />} />
            <Route path="produits/:id" element={<ProductDetail />} />
            <Route path="connexion" element={<AccountForm key="login" />} />
            <Route path="inscription" element={<AccountForm key="register" register />} />
            <Route element={<PrivateRoute />}>
              <Route path="profil" element={<Profile />} />
            </Route>
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}
