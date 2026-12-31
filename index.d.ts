export interface FileLike {
  name: string
  size: number
  type?: string
  text(): Promise<string>
  arrayBuffer(): Promise<ArrayBuffer>
}

export interface ConvertFileOptions {
  ocrLang?: string
}

export interface ConversionResult {
  markdown: string
  pageCount: number | null
  processingTimeMs: number
  fileName: string
  fileSize: number
  fileType: string
  ocrEngine?: string | null
  error?: string
}

export interface ScannedPdfInput {
  totalPages: number
  totalExtractedChars: number
  pageCharCounts?: number[]
  pageLines?: string[][]
}

export interface ExtractionSummaryInput {
  markdown?: string
  pageCount?: number | null
  ocrEngine?: string | null
  fileType?: string | null
  fileName?: string | null
}

export type ExtractionUnitType = 'page' | 'slide' | 'sheet' | 'section' | 'document'

export interface ExtractionSummary {
  unitType: ExtractionUnitType
  nonEmptyUnits: number
  totalUnits: number
  coveragePercent: number | null
  isMultiUnit: boolean
  hasUnitMarkers: boolean
  wordCount: number
  charCount: number
  estimatedTokens: number
  tableCount: number
  engine: 'local' | 'tesseract'
  engineLabel: string
  warningCount: number
  placeholderCount: number
  issueCount: number
}

export interface LLMProviderConfig {
  id: 'claude' | 'chatgpt' | 'gemini' | 'deepseek' | 'grok'
  name: string
  url: string
  icon: string
  logo: string
  hoverColor: string
  label: string
  maxUrlLength?: number
  maxQueryLength?: number
}

export interface OpenLLMChatResult {
  method: 'url' | 'clipboard'
  fallback: boolean
}

export interface ValidationResult {
  valid: boolean
  code: 'UNSUPPORTED_FORMAT' | 'FILE_TOO_LARGE' | null
  error: string | null
}

export interface PdfTextItemLike {
  str: string
  transform: number[]
  width?: number
}

export function convertFile(file: FileLike, options?: ConvertFileOptions): Promise<ConversionResult>
export function deduplicateRepeatedTableRows(pageTables: string[][][]): string[][][]
export function dehyphenatePdfLines(text: string | null | undefined): string
export function isLikelyScannedPdf(input: ScannedPdfInput): boolean
export function nodeToMarkdown(node: unknown, listDepth?: number): string
export function sanitizeDocxBase64Images(markdown: string | null | undefined): string
export function splitPdfMultiColumnItems(items: PdfTextItemLike[], yTolerance?: number): string[]

export function computeExtractionSummary(result?: ExtractionSummaryInput): ExtractionSummary

export const BROWSER_SUPPORTED_FORMATS: string[]
export const DESKTOP_SUPPORTED_FORMATS: string[]
export const BROWSER_SUPPORTED_FORMATS_LABEL: string
export const DESKTOP_SUPPORTED_FORMATS_LABEL: string
export function isDesktopEngine(): boolean
export function getSupportedFormats(): string[]
export function getSupportedFormatsLabel(): string
export function getAcceptAttribute(): string

export const LLM_PROVIDERS: Record<LLMProviderConfig['id'], LLMProviderConfig>
export function buildLLMPayload(
  results: Array<{ fileName: string; markdown?: string; error?: unknown }>,
  customPrompt?: string
): string
export function openLLMChat(
  providerId: LLMProviderConfig['id'],
  payload: string
): Promise<OpenLLMChatResult>
export function sendToExtension(
  results: Array<{ fileName: string; markdown?: string; fileSize?: number; error?: unknown }>
): number
export function queueInjectionsToExtension(
  providerId: LLMProviderConfig['id'],
  selectedFiles: Array<{ fileName: string; markdown: string }>,
  customPrompt?: string
): void

export const MAX_FILE_SIZE: number
export function formatFileSize(bytes: number): string
export function formatDate(dateString: string | number | Date): string
export function getFileExtension(filename: string): string
export function validateFile(file: { name: string; size: number }): ValidationResult
export function downloadMarkdown(content: string, filename: string): void
export function copyToClipboard(text: string): Promise<boolean>
export function downloadAllAsZip(
  results: Array<{ fileName: string; markdown?: string; error?: unknown }>
): Promise<void>
