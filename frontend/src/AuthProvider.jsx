import { useEffect, useState } from 'react'
import { authenticate, getCurrentUser, revokeToken } from './api/axios'
import { AuthContext } from './auth-context'

const tokenKey = 'shopflow.session'

export default function AuthProvider({ children }) {
  const [initialToken] = useState(() => sessionStorage.getItem(tokenKey))
  const [session, setSession] = useState(() => ({
    status: initialToken ? 'loading' : 'guest',
    user: null,
    token: initialToken,
  }))
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!initialToken) return
    const controller = new AbortController()

    getCurrentUser(initialToken, controller.signal).then((user) => {
      if (!controller.signal.aborted) setSession({ status: 'ready', user, token: initialToken })
    }).catch((error) => {
      if (controller.signal.aborted) return
      if (error.response?.status === 401) {
        sessionStorage.removeItem(tokenKey)
        setSession({ status: 'guest', user: null, token: null })
        return
      }
      setSession({ status: 'error', user: null, token: initialToken })
    })

    return () => controller.abort()
  }, [initialToken, attempt])

  async function signIn(mode, fields) {
    const { user, token } = await authenticate(mode, fields)
    sessionStorage.setItem(tokenKey, token)
    setSession({ status: 'ready', user, token })
  }

  async function signOut() {
    try {
      await revokeToken(session.token)
    } catch (error) {
      if (error.response?.status !== 401) throw error
    }
    sessionStorage.removeItem(tokenKey)
    setSession({ status: 'guest', user: null, token: null })
  }

  function retrySession() {
    setSession((previous) => ({ ...previous, status: 'loading' }))
    setAttempt((previous) => previous + 1)
  }

  return (
    <AuthContext.Provider value={{ user: session.user, token: session.token, status: session.status, signIn, signOut, retrySession }}>
      {children}
    </AuthContext.Provider>
  )
}
