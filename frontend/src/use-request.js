import { useEffect, useState } from 'react'

export default function useRequest(load) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal).then((data) => {
      if (!controller.signal.aborted) setResult({ load, attempt, data, status: 'ready' })
    }).catch((error) => {
      if (!controller.signal.aborted) {
        setResult({ load, attempt, status: 'error', code: error.response?.status })
      }
    })
    return () => controller.abort()
  }, [load, attempt])

  const current = result?.load === load && result.attempt === attempt ? result : { status: 'loading' }
  return { ...current, retry: () => setAttempt((value) => value + 1) }
}
