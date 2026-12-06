/**
 * SessionUpload - File upload component for session JSON files
 *
 * Supports:
 * - Click to browse files
 * - Drag and drop
 * - Paste from clipboard
 */

import * as React from 'react'
import { useState, useCallback, useRef, useEffect } from 'react'
import type { StoredSession } from '@phaneris/core'
import { useTranslation } from 'react-i18next'
import { FileJson } from 'lucide-react'
import { Upload, AlertCircle } from '@phaneris/ui/icons'
import { decodePublicSession, looksLikePublicSession } from '../decode-session'

interface SessionUploadProps {
  onSessionLoad: (session: StoredSession) => void
  onPrepare: () => void
}

export function SessionUpload({ onSessionLoad, onPrepare }: SessionUploadProps) {
  const { t } = useTranslation()
  const [isDragging, setIsDragging] = useState(false)
  const uploadTitle = t(isDragging ? 'viewer.uploadDrop' : 'viewer.uploadTitle')
  const [error, setError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const parseSessionFile = useCallback(async (file: File) => {
    setError(null)

    if (!file.name.endsWith('.json')) {
      setError('viewer.uploadWrongType')
      return
    }

    onPrepare()
    try {
      const text = await file.text()
      const data = decodePublicSession(JSON.parse(text))
      if (!data) {
        setError('viewer.uploadInvalid')
        return
      }

      onSessionLoad(data)
    } catch {
      setError('viewer.uploadMalformed')
    }
  }, [onSessionLoad, onPrepare])

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(true)
  }, [])

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)
  }, [])

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)

    const file = e.dataTransfer.files[0]
    if (file) {
      parseSessionFile(file)
    }
  }, [parseSessionFile])

  const handleFileSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      parseSessionFile(file)
    }
    e.currentTarget.value = ''
  }, [parseSessionFile])

  const handleClick = useCallback(() => {
    onPrepare()
    fileInputRef.current?.click()
  }, [onPrepare])

  // Handle paste from clipboard
  useEffect(() => {
    const handlePaste = async (e: ClipboardEvent) => {
      const text = e.clipboardData?.getData('text')
      if (!text) return

      try {
        const value: unknown = JSON.parse(text)
        if (!looksLikePublicSession(value)) return
        const data = decodePublicSession(value)
        if (!data) { setError('viewer.uploadInvalid'); return }
        setError(null)
        onSessionLoad(data)
      } catch {
        if (text.trimStart().startsWith('{') && /"messages"\s*:/.test(text)) setError('viewer.uploadMalformed')
      }
    }

    window.addEventListener('paste', handlePaste)
    return () => window.removeEventListener('paste', handlePaste)
  }, [onSessionLoad])

  return (
    <div className="w-full max-w-xl">
      <button
        type="button"
        aria-label={uploadTitle}
        aria-describedby="viewer-upload-help"
        onClick={handleClick}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`
          drop-zone craft-control craft-focus w-full cursor-pointer rounded-lg border-2 border-dashed p-12
          flex flex-col items-center justify-center gap-4
          ${isDragging
            ? 'active border-accent bg-accent/5'
            : 'border-foreground/10 hover:border-foreground/20 hover:bg-foreground/3'
          }
        `}
      >
        <span className={`
          p-4 rounded-full
          ${isDragging ? 'bg-accent/10 text-accent' : 'bg-foreground/5 text-text-secondary'}
        `}>
          {isDragging ? (
            <FileJson className="w-8 h-8" />
          ) : (
            <Upload className="w-8 h-8" />
          )}
        </span>

        <span className="text-center">
          <span className="block text-title font-medium text-foreground">
            {uploadTitle}
          </span>
          <span id="viewer-upload-help" className="mt-1 block text-body text-text-secondary">
            {t('viewer.uploadHelp')}
          </span>
        </span>
      </button>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json"
          onChange={handleFileSelect}
          className="hidden"
        />

      {error && (
        <div role="alert" className="mt-4 flex items-center gap-2 p-3 rounded-lg bg-destructive/10 text-destructive-text text-body">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{t(error)}</span>
        </div>
      )}

      <div className="mt-6 text-center text-meta text-text-secondary">
        <p>{t('viewer.uploadPrivacy')}</p>
      </div>
    </div>
  )
}
