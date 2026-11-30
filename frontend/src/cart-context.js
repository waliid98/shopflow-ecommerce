import { createContext, useContext } from 'react'

export const CartContext = createContext(null)
export const useCart = () => useContext(CartContext)

export function cartErrorMessage(error) {
  const response = error.response
  if (response?.status === 422) {
    const errors = response.data.errors
    return errors?.quantity?.[0] || errors?.product_id?.[0] || 'Vérifiez la quantité saisie.'
  }
  if (response?.status === 401) return 'Votre session a expiré. Reconnectez-vous.'
  if (response?.status === 404) return 'Cet article ne figure plus dans votre panier.'
  return 'Impossible de modifier le panier. Réessayez.'
}
