import { useEffect } from 'react'
import { BrowserRouter, Link, Route, Routes, useLocation } from 'react-router-dom'
import { AccountForm, PrivateRoute, Profile } from './Account'
import AuthProvider from './AuthProvider'
import CartPage from './CartPage'
import CartProvider from './CartProvider'
import Checkout from './Checkout'
import PaymentPage from './PaymentPage'
import { OrderDetail, Orders } from './Orders'
import { Catalog, Home, ProductDetail } from './Catalog'
import ShopLayout from './ShopLayout'
import AdminDashboard from './admin/AdminDashboard'
import AdminLayout from './admin/AdminLayout'
import AdminReviews from './admin/AdminReviews'
import { AdminCategories, AdminProducts } from './admin/AdminCatalog'
import { AdminCustomerDetail, AdminCustomers } from './admin/AdminCustomers'
import { AdminOrderDetail, AdminOrders } from './admin/AdminOrders'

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
        <CartProvider>
          <ScrollToTop />
          <Routes>
            <Route element={<PrivateRoute />}>
              <Route path="admin" element={<AdminLayout />}>
                <Route index element={<AdminDashboard />} />
                <Route path="produits" element={<AdminProducts />} />
                <Route path="categories" element={<AdminCategories />} />
                <Route path="commandes" element={<AdminOrders />} />
                <Route path="commandes/:id" element={<AdminOrderDetail />} />
                <Route path="clients" element={<AdminCustomers />} />
                <Route path="avis" element={<AdminReviews />} />
                <Route path="clients/:id" element={<AdminCustomerDetail />} />
                <Route path="*" element={<NotFound />} />
              </Route>
            </Route>
            <Route element={<ShopLayout />}>
              <Route index element={<Home />} />
              <Route path="catalogue" element={<Catalog />} />
              <Route path="produits/:id" element={<ProductDetail />} />
              <Route path="connexion" element={<AccountForm key="login" />} />
              <Route path="inscription" element={<AccountForm key="register" register />} />
              <Route element={<PrivateRoute />}>
                <Route path="profil" element={<Profile />} />
                <Route path="panier" element={<CartPage />} />
                <Route path="checkout" element={<Checkout />} />
                <Route path="paiement/:id/:outcome" element={<PaymentPage />} />
                <Route path="commande/confirmation/:id" element={<OrderDetail confirmation />} />
                <Route path="mes-commandes" element={<Orders />} />
                <Route path="mes-commandes/:id" element={<OrderDetail />} />
              </Route>
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
        </CartProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}
