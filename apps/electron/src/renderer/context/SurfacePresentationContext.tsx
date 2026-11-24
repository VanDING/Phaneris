import { createContext, useContext, type ReactNode } from 'react'

interface SurfacePresentation {
  leadingAction?: ReactNode
  trailingAction?: ReactNode
  isFocusedPanel?: boolean
  residentAssistantPresentation?: boolean
}

export const SurfacePresentationContext = createContext<SurfacePresentation>({})
export const useSurfacePresentation = () => useContext(SurfacePresentationContext)
