import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ShoppingCart } from 'lucide-react'
import { addCartItem } from './api/axios'
import { useAuth } from './auth-context'
import { cartErrorMessage, useCart } from './cart-context'

export default function AddToCart({ product }) {
  const { status } = useAuth()
  const sessionCart = useCart()
  const { pathname } = useLocation()
  const [message, setMessage] = useState(null)

  if (!product.stock) {
    return <button className="button button-dark" type="button" disabled>Ajouter au panier</button>
  }

  if (status !== 'ready') {
    return <Link className="button button-dark" to="/connexion" state={{ returnTo: pathname }}>
      <ShoppingCart size={18} aria-hidden="true" /> Ajouter au panier
    </Link>
  }

  async function add() {
    setMessage(null)
    try {
      if (await sessionCart.mutate((token) => addCartItem(token, product.id, 1))) {
        setMessage({ text: 'Produit ajouté au panier.' })
      }
    } catch (error) {
      setMessage({ error: true, text: cartErrorMessage(error) })
    }
  }

  return (
    <div className="add-to-cart">
      <button className="button button-dark" type="button" onClick={add} disabled={sessionCart.busy}>
        <ShoppingCart size={18} aria-hidden="true" /> Ajouter au panier
      </button>
      {message && <p className={message.error ? 'form-error' : ''} role={message.error ? 'alert' : 'status'}>
        {message.text}{!message.error && <> <Link className="text-link" to="/panier">Voir le panier</Link></>}
      </p>}
    </div>
  )
}
