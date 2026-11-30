export const money = new Intl.NumberFormat('fr-MA', { style: 'currency', currency: 'MAD' })
export const orderDate = new Intl.DateTimeFormat('fr-MA', { dateStyle: 'long', timeZone: 'Africa/Casablanca' })

export const orderStatuses = {
  pending: 'En attente',
  confirmed: 'Confirmée',
  shipped: 'Expédiée',
  delivered: 'Livrée',
  cancelled: 'Annulée',
}

export function orderError(error, fallback) {
  const response = error.response
  if (response?.status === 401) return 'Votre session a expiré. Reconnectez-vous.'
  if (response?.status === 404) return 'Cette commande ou adresse est introuvable.'
  if (response?.status === 409) return response.data.message || fallback
  if (response?.status === 422) return Object.values(response.data.errors || {}).flat()[0] || fallback
  return fallback
}
