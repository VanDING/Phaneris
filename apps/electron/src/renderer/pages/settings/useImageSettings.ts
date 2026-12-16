import { useCallback, useEffect, useRef, useState } from 'react'
import type { ImageGenerationSettings, ImageGenerationStatus } from '../../../shared/types'

export interface ImageSettings {
  imageStatus: ImageGenerationStatus | null
  imageConfigurationOpen: boolean
  setImageConfigurationOpen: (open: boolean) => void
  savingImages: boolean
  imageSettingsError: string | null
  setImageRetry: React.Dispatch<React.SetStateAction<number>>
  saveImageSettings: (settings: ImageGenerationSettings) => Promise<void>
}

export function useImageSettings(refreshToken: unknown): ImageSettings {
  const [imageStatus, setImageStatus] = useState<ImageGenerationStatus | null>(null)
  const [imageConfigurationOpen, setImageConfigurationOpen] = useState(false)
  const [savingImages, setSavingImages] = useState(false)
  const [imageSettingsError, setImageSettingsError] = useState<string | null>(null)
  const [imageRetry, setImageRetry] = useState(0)
  const requestId = useRef(0)

  useEffect(() => {
    let cancelled = false
    const id = ++requestId.current
    if (typeof window.electronAPI.getImageGenerationSettings !== 'function') {
      setImageSettingsError('getImageGenerationSettings is unavailable')
      return
    }
    window.electronAPI.getImageGenerationSettings().then(status => {
      if (!cancelled && id === requestId.current) { setImageStatus(status); setImageSettingsError(null) }
    }).catch(error => { if (!cancelled && id === requestId.current) setImageSettingsError(String(error)) })
    return () => { cancelled = true }
  }, [refreshToken, imageRetry])

  const saveImageSettings = useCallback(async (settings: ImageGenerationSettings) => {
    // A connection refresh may still be reading the previous persisted selection.
    ++requestId.current
    setSavingImages(true)
    try {
      const status = await window.electronAPI.setImageGenerationSettings(settings)
      ++requestId.current
      setImageStatus(status)
      setImageConfigurationOpen(false)
      setImageSettingsError(null)
    } catch (error) {
      setImageSettingsError(error instanceof Error ? error.message : String(error))
    } finally {
      setSavingImages(false)
    }
  }, [])

  return {
    imageStatus,
    imageConfigurationOpen,
    setImageConfigurationOpen,
    savingImages,
    imageSettingsError,
    setImageRetry,
    saveImageSettings,
  }
}
