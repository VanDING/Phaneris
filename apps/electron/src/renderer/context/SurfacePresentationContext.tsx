import { createContext, useContext, type ReactNode } from 'react'

interface SurfacePresentation {
  leadingAction?: ReactNode
  trailingAction?: ReactNode
  onCloseSurface?: () => void
  isFocusedPanel?: boolean
  residentAssistantPresentation?: boolean
}

export const SurfacePresentationContext = createContext<SurfacePresentation>({})
export const useSurfacePresentation = () => useContext(SurfacePresentationContext)
