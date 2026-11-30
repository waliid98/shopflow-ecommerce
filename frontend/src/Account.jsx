import { useState } from 'react'
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom'
import { LogOut, UserRound } from 'lucide-react'
import { useAuth } from './auth-context'

function SessionStatus() {
  const { status, retrySession } = useAuth()

  return (
    <div className="container page">
      {status === 'error' ? (
        <div className="notice"><p role="alert">Impossible de vérifier votre session.</p>
          <button className="button button-outline" onClick={retrySession}>Réessayer</button></div>
      ) : <p className="notice" role="status">Vérification de votre session…</p>}
    </div>
  )
}

export function PrivateRoute() {
  const { status } = useAuth()
  const location = useLocation()

  if (status === 'guest') return <Navigate to="/connexion" state={{ returnTo: location.pathname }} replace />
  return status === 'ready' ? <Outlet /> : <SessionStatus />
}

const fields = {
  name: 'Nom complet',
  email: 'Adresse e-mail',
  password: 'Mot de passe',
  password_confirmation: 'Confirmation du mot de passe',
}

export function AccountForm({ register = false }) {
  const { status, signIn } = useAuth()
  const { state } = useLocation()
  const [errors, setErrors] = useState({})
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  if (status === 'ready') return <Navigate to={state?.returnTo || '/profil'} replace />
  if (status !== 'guest') return <SessionStatus />

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const values = Object.fromEntries(new FormData(event.currentTarget))
    setErrors({})
    setMessage('')

    if (register && values.password !== values.password_confirmation) {
      setErrors({ password_confirmation: ['Les mots de passe doivent correspondre.'] })
      return
    }

    if (register && new TextEncoder().encode(values.password).length > 72) {
      setErrors({ password: ['Le mot de passe doit contenir au maximum 72 octets.'] })
      return
    }

    setBusy(true)
    try {
      await signIn(register ? 'register' : 'login', values)
    } catch (error) {
      const response = error.response
      if (response?.status === 422) {
        setErrors(response.data.errors || {})
        setMessage('Vérifiez les champs indiqués.')
      } else if (response?.status === 401) {
        setMessage('Adresse e-mail ou mot de passe incorrect.')
      } else if (response?.status === 429) {
        setMessage('Trop de tentatives. Réessayez dans une minute.')
      } else {
        setMessage('Le service est momentanément indisponible. Réessayez.')
      }
    } finally {
      setBusy(false)
    }
  }

  function renderField(name, type, autoComplete, options = {}) {
    return (
      <label className="field" key={name}>
        <span>{fields[name]}</span>
        <input name={name} type={type} autoComplete={autoComplete} required {...options}
          aria-invalid={errors[name] ? true : undefined} aria-describedby={errors[name] ? `${name}-error` : undefined} />
        {errors[name] && <span className="field-error" id={`${name}-error`} role="alert">{errors[name][0]}</span>}
      </label>
    )
  }

  return (
    <div className="account-page container">
      <div className="account-art">
        <img src="/agriculture/champs.webp" alt="" />
        <p>L’agriculture de demain, aujourd’hui.</p>
      </div>
      <section className="account-card" aria-labelledby="account-title">
        <img className="brand-mark" src="/favicon.svg" width="38" height="38" alt="" />
        <h1 id="account-title">{register ? 'Créer un compte' : 'Se connecter'}</h1>
        <form className="account-form" onSubmit={submit} aria-busy={busy}>
          {register && renderField('name', 'text', 'name', { maxLength: 255 })}
          {renderField('email', 'email', 'email', { maxLength: 255 })}
          {renderField('password', 'password', register ? 'new-password' : 'current-password', register ? { minLength: 8 } : {})}
          {register && renderField('password_confirmation', 'password', 'new-password')}
          {message && <p className="form-error" role="alert">{message}</p>}
          <button className="button button-dark" disabled={busy} type="submit">
            {busy ? 'Veuillez patienter…' : register ? 'Créer mon compte' : 'Me connecter'}
          </button>
        </form>
        <p className="account-switch">{register ? 'Déjà inscrit ?' : 'Première visite ?'}{' '}
          <Link className="text-link" to={register ? '/connexion' : '/inscription'} state={state}>{register ? 'Se connecter' : 'Créer un compte'}</Link></p>
      </section>
    </div>
  )
}

export function Profile() {
  const { user, signOut } = useAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)

  async function logout() {
    setBusy(true)
    setError(false)
    try {
      await signOut()
    } catch {
      setError(true)
      setBusy(false)
    }
  }

  return (
    <div className="container page profile-page">
      <h1>Mon profil</h1>
      <section className="profile-card" aria-label="Informations du compte">
        <span className="brand-icon"><UserRound size={20} aria-hidden="true" /></span>
        <dl>
          <div><dt>Nom</dt><dd>{user.name}</dd></div>
          <div><dt>Adresse e-mail</dt><dd>{user.email}</dd></div>
          <div><dt>Rôle</dt><dd>{user.role === 'admin' ? 'Administrateur' : 'Client'}</dd></div>
        </dl>
        {error && <p className="form-error" role="alert">La déconnexion a échoué. Réessayez.</p>}
        <div className="order-actions">
          <Link className="button button-dark" to="/mes-commandes">Mes commandes</Link>
          {user.role === 'admin' && <Link className="button button-dark" to="/admin">Administration</Link>}
          <button type="button" className="button button-outline" disabled={busy} onClick={logout}>
            <LogOut size={17} aria-hidden="true" /> {busy ? 'Déconnexion…' : 'Se déconnecter'}
          </button>
        </div>
      </section>
    </div>
  )
}
