import { registeredFileExtensions } from '@phaneris/shared/artifacts/browser'

/** Registered names and suffixes used to detect bare relative file references. */
export const FILE_EXTENSIONS_PATTERN = registeredFileExtensions()
  .map(extension => extension.replaceAll('.', '\\.')).join('|')
