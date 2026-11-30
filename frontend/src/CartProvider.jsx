import { useCallback, useRef, useState } from 'react'
import { getCart } from './api/axios'
import { useAuth } from './auth-context'
import { CartContext } from './cart-context'
import useRequest from './use-request'

function SessionCart({ token, children }) {
  const request = useRequest(useCallback((signal) => getCart(token, signal), [token]))
  const [cart, setCart] = useState(null)
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)

  async function mutate(action) {
    if (pending.current) return false
    pending.current = true
    setBusy(true)
    try {
      setCart(await action(token))
      return true
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  const current = cart || request.data
  return (
    <CartContext.Provider value={{ cart: current, request, busy, mutate }}>
      {children}
    </CartContext.Provider>
  )
}

export default function CartProvider({ children }) {
  const { status, token } = useAuth()
  return status === 'ready'
    ? <SessionCart key={token} token={token}>{children}</SessionCart>
    : <CartContext.Provider value={null}>{children}</CartContext.Provider>
}
