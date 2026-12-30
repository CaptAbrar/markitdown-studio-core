import { getSupportedFormats, isDesktopEngine } from './supportedFormats.js'

export function formatFileSize(bytes) {
  if (bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i]
}

export function formatDate(dateString) {
  const date = new Date(dateString)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  return `${year}-${month}-${day} ${hours}:${minutes}`
}

export function getFileExtension(filename) {
  return filename.split('.').pop().toLowerCase()
}

export const MAX_FILE_SIZE = 16 * 1024 * 1024 // 16MB

export function validateFile(file) {
  const ext = getFileExtension(file.name)
  const supportedFormats = getSupportedFormats()
  if (!supportedFormats.includes(ext)) {
    return {
      valid: false,
      code: 'UNSUPPORTED_FORMAT',
      error: `Unsupported format: .${ext}. Supported: ${supportedFormats.join(', ')}`,
    }
  }
  if (!isDesktopEngine() && file.size > MAX_FILE_SIZE) {
    return {
      valid: false,
      code: 'FILE_TOO_LARGE',
      error: `File too large (${formatFileSize(file.size)}). Maximum: ${formatFileSize(MAX_FILE_SIZE)}`,
    }
  }
  return { valid: true, code: null, error: null }
}

export function downloadMarkdown(content, filename) {
  if (typeof document === 'undefined') {
    throw new Error('downloadMarkdown requires a browser environment')
  }
  const blob = new Blob([content], { type: 'text/markdown' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename.replace(/\.[^.]+$/, '.md')
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export async function copyToClipboard(text) {
  if (typeof navigator === 'undefined' && typeof document === 'undefined') {
    throw new Error('copyToClipboard requires a browser environment')
  }
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const textarea = document.createElement('textarea')
    textarea.value = text
    document.body.appendChild(textarea)
    textarea.select()
    document.execCommand('copy')
    document.body.removeChild(textarea)
    return true
  }
}

export async function downloadAllAsZip(results) {
  if (typeof document === 'undefined') {
    throw new Error('downloadAllAsZip requires a browser environment')
  }
  const jszipMod = await import('jszip')
  const JSZip = jszipMod.default || jszipMod
  const zip = new JSZip()
  let hasFiles = false

  results.forEach((res, idx) => {
    if (!res.error && res.markdown) {
      const filename = res.fileName.replace(/\.[^.]+$/, '.md')
      const uniqueName = zip.file(filename) ? `${filename.replace('.md', '')}_${idx}.md` : filename
      zip.file(uniqueName, res.markdown)
      hasFiles = true
    }
  })

  if (!hasFiles) return

  const content = await zip.generateAsync({ type: 'blob' })
  const url = URL.createObjectURL(content)
  const a = document.createElement('a')
  a.href = url
  a.download = `markitdown_export_${Date.now()}.zip`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
