import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ShoppingCart, Trash2 } from 'lucide-react'
import { clearCart, removeCartItem, updateCartItem } from './api/axios'
import { cartErrorMessage, useCart } from './cart-context'
import { ProductImage } from './Catalog'
import { RequestStatus } from './ShopLayout'

const price = new Intl.NumberFormat('fr-MA', { style: 'currency', currency: 'MAD' })

function CartLine({ item, busy, change }) {
  const { product, quantity } = item
  const available = product.is_active && product.stock > 0

  return (
    <li className="cart-line">
      <ProductImage key={product.image} product={product} />
      <div className="cart-product">
        <h2>{product.is_active ? <Link to={`/produits/${product.id}`}>{product.name}</Link> : product.name}</h2>
        <p>{price.format(product.price)} / unité</p>
        {!available && <p className="form-error">Produit indisponible.</p>}
        {available && quantity > product.stock && <p className="form-error">Stock restant : {product.stock}.</p>}
      </div>
      <form className="cart-quantity" onSubmit={(event) => {
        event.preventDefault()
        const value = Number(new FormData(event.currentTarget).get('quantity'))
        change((token) => updateCartItem(token, item.id, value))
      }}>
        <label className="field">
          <span>Quantité</span>
          <input key={quantity} name="quantity" type="number" min="1" step="1"
            max={product.stock} defaultValue={quantity} required disabled={busy || !available}
            aria-label={`Quantité pour ${product.name}`} />
        </label>
        <button className="button button-outline" disabled={busy || !available}>Mettre à jour</button>
      </form>
      <strong className="cart-subtotal">{price.format(item.subtotal)}</strong>
      <button className="cart-button" type="button" aria-label={`Supprimer ${product.name}`}
        disabled={busy} onClick={() => change((token) => removeCartItem(token, item.id))}>
        <Trash2 size={18} aria-hidden="true" />
      </button>
    </li>
  )
}

export default function CartPage() {
  const { cart, request, busy, mutate } = useCart()
  const [error, setError] = useState('')

  async function change(action) {
    setError('')
    try {
      await mutate(action)
    } catch (error) {
      setError(cartErrorMessage(error))
    }
  }

  return (
    <div className="container page">
      <header className="page-heading"><h1>Mon panier</h1></header>
      {!cart && <RequestStatus request={request} loading="Chargement du panier…" error="Impossible de charger votre panier." />}
      {error && <p className="form-error" role="alert">{error}</p>}
      {busy && <p role="status">Mise à jour du panier…</p>}
      {cart && (cart.items.length ? (
        <>
          <ul className="cart-lines" aria-busy={busy}>
            {cart.items.map((item) => <CartLine key={item.id} item={item} busy={busy} change={change} />)}
          </ul>
          <div className="cart-summary">
            <button className="button button-outline" type="button" disabled={busy} onClick={() => change(clearCart)}>
              Vider le panier
            </button>
            <p>Total <strong>{price.format(cart.total)}</strong></p>
            <Link className="button button-dark" to="/checkout">Passer la commande</Link>
          </div>
        </>
      ) : (
        <div className="notice empty">
          <ShoppingCart aria-hidden="true" /><h2>Votre panier est vide</h2>
          <Link className="text-link" to="/catalogue">Voir le catalogue</Link>
        </div>
      ))}
    </div>
  )
}
