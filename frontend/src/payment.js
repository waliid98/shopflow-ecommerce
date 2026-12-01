export const cashOnDelivery = 'cash_on_delivery'
export const stripeCard = 'stripe_card'

const labels = {
  pending: 'Paiement en attente',
  paid: 'Paiement confirmé',
  failed: 'Paiement échoué',
  cancelled: 'Paiement annulé',
  refunded: 'Paiement remboursé',
}

export function paymentLabel(order) {
  if (order.payment_method !== stripeCard) return 'Paiement à la livraison'
  return labels[order.payment?.status] ?? 'Paiement en attente'
}

export function redirectToStripe(url) {
  const destination = new URL(url)
  if (destination.origin !== 'https://checkout.stripe.com') throw new Error('URL Stripe invalide.')
  globalThis.location.assign(destination.href)
}
