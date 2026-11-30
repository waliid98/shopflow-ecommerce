import { useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { adminRead } from '../api/axios'
import { useAuth } from '../auth-context'
import useRequest from '../use-request'

export function useAdminResource(path) {
  const { token } = useAuth()
  return useRequest(useCallback((signal) => adminRead(token, path, signal), [token, path]))
}

export function useAdminList(path) {
  const [params, setParams] = useSearchParams()
  const query = params.toString()
  const request = useAdminResource(path + (query ? '?' + query : ''))

  function filter(name, value) {
    const next = new URLSearchParams(params)
    if (value) next.set(name, value)
    else next.delete(name)
    if (name !== 'page') next.delete('page')
    setParams(next)
  }

  return { request, params, filter }
}

export function adminError(error) {
  const response = error.response
  if (response?.status === 403) return 'Vous ne disposez pas des droits nécessaires.'
  if (response?.status === 404) return 'Cette ressource est introuvable.'
  if (response?.status === 422) return Object.values(response.data.errors ?? {}).flat()[0] ?? 'Vérifiez les champs saisis.'
  if (response?.status === 409) return response.data.message
  return 'Impossible d’effectuer cette action. Réessayez.'
}
