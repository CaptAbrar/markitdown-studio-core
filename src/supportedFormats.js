export const BROWSER_SUPPORTED_FORMATS = [
  'pdf',
  'docx',
  'pptx',
  'xlsx',
  'xls',
  'csv',
  'json',
  'xml',
  'html',
  'htm',
  'txt',
  'md',
  'epub',
]

export const DESKTOP_SUPPORTED_FORMATS = [
  ...BROWSER_SUPPORTED_FORMATS,
  'zip',
  'msg',
  'jpg',
  'jpeg',
  'png',
  'gif',
  'bmp',
  'tif',
  'tiff',
  'webp',
  'wav',
  'mp3',
  'm4a',
]

export const BROWSER_SUPPORTED_FORMATS_LABEL = 'PDF, DOCX, PPTX, XLSX/XLS, CSV, JSON, XML, HTML, TXT/MD, EPUB'

export const DESKTOP_SUPPORTED_FORMATS_LABEL =
  'PDF, DOCX, PPTX, XLSX/XLS, CSV, JSON/XML, HTML, TXT/MD, EPUB, ZIP, Outlook MSG, images, audio'

export function isDesktopEngine() {
  return typeof window !== 'undefined' && Boolean(window.markitdown?.isElectron)
}

export function getSupportedFormats() {
  return isDesktopEngine() ? DESKTOP_SUPPORTED_FORMATS : BROWSER_SUPPORTED_FORMATS
}

export function getSupportedFormatsLabel() {
  return isDesktopEngine() ? DESKTOP_SUPPORTED_FORMATS_LABEL : BROWSER_SUPPORTED_FORMATS_LABEL
}

export function getAcceptAttribute() {
  return getSupportedFormats().map((format) => `.${format}`).join(',')
}
