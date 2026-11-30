import { useEffect } from 'react'
import { useSetAtom } from 'jotai'
import { pinSessionCacheAtom } from '@/atoms/sessions'

export function useSessionCacheReader(sessionId: string | null | undefined): void {
  const pin = useSetAtom(pinSessionCacheAtom)
  useEffect(() => {
    if (!sessionId) return
    pin(sessionId, true)
    return () => pin(sessionId, false)
  }, [pin, sessionId])
}
