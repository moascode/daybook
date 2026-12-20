import Papa from 'papaparse'
import { canonicalizeMerchantForDisplay } from '../../worker/lib/merchant.ts'
import { isValidIsoDate } from '../../worker/lib/iso-date.ts'
import { api } from '@/lib/api'

// ── Types ───────────────────────────────────────────

export interface ParsedCSVResult {
  headers: string[]
  rows: Record<string, string>[]
  errors: string[]
}

export interface ColumnMapping {
  date: string | null
  /** The signed amount column, or the Debit (money out) column when `credit` is set. */
  amount: string | null
  merchant: string | null
  description: string | null
  /** BUG-026: a separate Credit (money in) column; `amount` is then the Debit column. */
  credit?: string | null
  /** BUG-039: a Status column; failed or declined rows come in unticked. */
  status?: string | null
  /** BUG-027: card statements list charges as positive, so an unmarked positive amount is spending. */
  invertSigns?: boolean
}

export interface ImportRow {
  date: string
  amount: number
  merchant: string
  description: string
  type: 'income' | 'expense' | 'transfer'
  categoryId: string | null
  destinationAccountId: string | null
  importHash: string
  isDuplicate: boolean
  included: boolean
  originalRow: Record<string, string>
  /** Set only by the suggestion pass (CsvImport.tsx); never sent to the server. matchCount 0 = builtin map, not history. */
  suggestedFrom?: { canonical: string; matchCount: number }
  /** True while the pre-filled categoryId is still the suggestion, unedited — for "Clear suggestions". */
  suggestionApplied?: boolean
  /**
   * The original bank narrative this row's `merchant` was split from (only set
   * when a single narrative column was split into merchant + description —
   * see `isNarrativeColumn` below). Used to round-trip {raw, guess} pairs to
   * POST /merchants/resolve for the AI-assisted resolution ladder; never sent
   * anywhere else, and never used for `importHash` (that stays keyed on the
   * raw text captured before canonicalisation, docs/archive/flow-plan.md G11).
   */
  narrativeRaw?: string
  /** True when /merchants/resolve could not improve on the regex guess for this row (no key, rate limit, or AI failure) — the guess is kept as-is. */
  merchantUnresolved?: boolean
  /**
   * Photo import (P2 in ai-usage.md, approved 2026-09-06): a local object
   * URL for the source photo, set only by `src/lib/photo-import.ts`'s
   * mapping. CSV rows never set this.
   */
  photoUrl?: string
  /** The source photo's filename, alongside photoUrl — shown in the review
   *  table's Source photo column so a multi-photo batch can be told apart. */
  photoFileName?: string
  /**
   * Soft cross-source duplicate candidates (layer 3 of check-duplicates):
   * same date + exact amount as an existing transaction, but a merchant that
   * canonicalizes differently, so it was NOT auto-excluded the way an exact
   * or canonical-key match (`isDuplicate`) is — two genuine same-day,
   * same-amount transactions must never be silently merged. Purely a
   * dismissible hint for the review table; the row stays `included` by
   * default.
   */
  possibleDuplicateOf?: { id: string; merchant: string; date: string; amount: number; fromCapture?: boolean }[]
  /**
   * Set when the user chose to update the matched ledger entry (the first
   * `possibleDuplicateOf`) with this row's details instead of importing it as
   * a new transaction. CSV review only.
   */
  replaceExistingId?: string
  /**
   * A capture still WAITING in the inbox that matches this row (R18 gap 1).
   * Deliberately distinct from `possibleDuplicateOf`: that one means "might
   * already be in your ledger", while this means "you are about to import
   * something a device already sent you". The row still imports by default —
   * the ledger genuinely does not have it yet, and auto-excluding could lose
   * the transaction entirely if the capture is never accepted.
   */
  pendingCaptureOf?: { id: string; merchant: string; date: string; amount: number }[]
  /**
   * Capture inbox (R18) only. CSV and photo rows all land in ONE account
   * chosen once in the review header, but a capture carries its own card, so
   * each row resolves to its own account. Never set by the CSV or photo paths.
   */
  accountId?: string
  /** True when the capture's card matched no entry in the card→account map, so
   *  `accountId` is a fallback rather than a real answer — flagged in the
   *  inbox rather than silently filed (rule 13). */
  accountUnmapped?: boolean
  /** The pending_captures row this came from. Capture inbox only. */
  captureId?: string
  /** The raw issuer card string the capture arrived with, for the flag's copy. */
  rawCard?: string
  /** Set to the matched digits when the ONLY last4 match for this card is a shared-in (not own) account — still pre-selected, but flagged for a second look with its own title. */
  last4SharedMatch?: string
  /**
   * Transaction rules (FEAT: account last4 + rules). Set only once the
   * review-table "Apply rule" chip is ticked — never auto-applied on load.
   */
  ruleId?: string
  ruleApplied?: boolean
  /** Rule-added tags, present only while `ruleApplied`. */
  tags?: string[]
  ruleSplit?: { userId: string; percent: number; name: string } | null
  /** True when the applied rule had a split action but this row isn't an expense — the split leg never applies outside expense rows. */
  ruleSplitSkipped?: boolean
  /** True after the chip was auto-unticked because the row changed enough that its applied rule no longer matches — shows a small note in place of the chip. */
  ruleRemovedNote?: boolean
  /** The category this row had before the rule's chip was ticked, restored when unticked. */
  preRuleCategoryId?: string | null
  /** BUG-039: why this row came in unticked (not a real date, a total line, a failed status). */
  skipReason?: string
}

// ── Date patterns for auto-detection ────────────────

const DATE_KEYWORDS = ['date', 'transaction date', 'trans date', 'posting date', 'value date', 'txn date']
const AMOUNT_KEYWORDS = ['amount', 'sum', 'value', 'debit', 'credit', 'transaction amount']
// BUG-026: separate money-out / money-in columns, matched on the whole header.
const DEBIT_HEADER_RE = /^(debit|debits|withdrawals?|money out|paid out|dr)( amount)?( \(rm\)| \(myr\))?$/
const CREDIT_HEADER_RE = /^(credit|credits|deposits?|money in|paid in|cr)( amount)?( \(rm\)| \(myr\))?$/
const STATUS_HEADER_RE = /^(status|transaction status|txn status)$/
// BUG-039: statement lines that are not transactions.
// A date cell starting "Total" is a total line; a merchant cell must be the bare
// label, so fuel narratives like "TOTAL MALAYSIA KL" still import.
const TOTAL_IN_DATE_RE = /^\s*(grand\s+|sub\s*)?total\b/i
const TOTAL_LABEL_RE = /^\s*(grand\s+|sub\s*)?total\s*:?\s*$|^\s*(opening|closing)\s+balance\b|^\s*balance\s+[bc]\/f\b|^\s*(brought|carried)\s+forward\b/i
const FAILED_STATUS_RE = /fail|declin|reject|cancel|revers|void|unsuccessful/i
/** How far down a file to look for the real header row when a bank adds a preamble. */
const HEADER_SCAN_ROWS = 15
// Identity terms must precede generic narrative terms so a CSV with both a Payee
// and a Description column doesn't pick Description as merchant. The fallback
// (no identity column at all) still uses Description, which is correct.
const MERCHANT_KEYWORDS = ['merchant', 'payee', 'vendor', 'description', 'name', 'detail', 'details', 'narrative', 'particular', 'particulars', 'reference']
const DESCRIPTION_KEYWORDS = ['description', 'memo', 'note', 'remarks', 'remark', 'detail', 'details', 'narrative', 'particular', 'particulars', 'reference']

// ── Parse CSV file ──────────────────────────────────

export function parseCSV(file: File, headerRow = true): Promise<ParsedCSVResult> {
  return new Promise((resolve) => {
    if (headerRow) {
      Papa.parse<string[]>(file, {
        header: false,
        skipEmptyLines: true,
        complete: (results) => {
          const errors = results.errors.map((e) => `Row ${e.row ?? '?'}: ${e.message}`)
          const { headers, rows, warnings } = rowsUnderHeader(results.data as string[][])
          resolve({ headers, rows, errors: [...errors, ...warnings] })
        },
        error: (error: Error) => resolve({ headers: [], rows: [], errors: [error.message] }),
      })
    } else {
      // No header row — treat every row as data and auto-generate column names.
      Papa.parse<string[]>(file, {
        header: false,
        skipEmptyLines: true,
        complete: (results) => {
          const errors = results.errors.map((e) => `Row ${e.row ?? '?'}: ${e.message}`)
          const allRows = results.data as string[][]
          if (allRows.length === 0) {
            resolve({ headers: [], rows: [], errors })
            return
          }
          const maxCols = Math.max(...allRows.map((r) => r.length))
          const headers = Array.from({ length: maxCols }, (_, i) => `Column ${i + 1}`)
          const rows = allRows.map((row) =>
            Object.fromEntries(headers.map((h, i) => [h, (row[i] ?? '').trim()]))
          )
          resolve({ headers, rows, errors })
        },
        error: (error: Error) => resolve({ headers: [], rows: [], errors: [error.message] }),
      })
    }
  })
}

/**
 * BUG-039: banks often put an account name or a date range above the real
 * header. Take the first row (within HEADER_SCAN_ROWS) that has both a date and
 * an amount column as the header, and everything below it as data. Falls back
 * to the first row, which is what a plain header-mode parse did.
 */
export function rowsUnderHeader(allRows: string[][]): { headers: string[]; rows: Record<string, string>[]; warnings: string[] } {
  if (allRows.length === 0) return { headers: [], rows: [], warnings: [] }
  let at = allRows.slice(0, HEADER_SCAN_ROWS).findIndex((r) => {
    const m = detectColumns(r.map((h) => (h ?? '').trim()))
    return !!m.date && !!m.amount
  })
  if (at === -1) at = 0
  const seen = new Map<string, number>()
  const headers = allRows[at].map((h, i) => {
    const base = (h ?? '').trim() || `Column ${i + 1}`
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    return n === 1 ? base : `${base} (${n})`
  })
  const body = allRows.slice(at + 1)
  const rows = body.map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ''])))
  // What Papa's header mode reported as TooFewFields / TooManyFields.
  const warnings = body.flatMap((r, i) =>
    r.length === headers.length ? [] : [`Row ${i + 1}: expected ${headers.length} fields, found ${r.length}`])
  return { headers, rows, warnings }
}

// ── Auto-detect column mapping ──────────────────────

export function detectColumns(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {
    date: null,
    amount: null,
    merchant: null,
    description: null,
  }

  const lowerHeaders = headers.map((h) => h.toLowerCase().trim())

  // Find date column
  for (const keyword of DATE_KEYWORDS) {
    const idx = lowerHeaders.findIndex((h) => h === keyword || h.includes(keyword))
    if (idx !== -1) {
      mapping.date = headers[idx]
      break
    }
  }

  // BUG-026: a Debit column plus a Credit column is one signed amount split in two.
  const debitIdx = lowerHeaders.findIndex((h) => DEBIT_HEADER_RE.test(h))
  const creditIdx = lowerHeaders.findIndex((h) => CREDIT_HEADER_RE.test(h))
  if (debitIdx !== -1 && creditIdx !== -1) {
    mapping.amount = headers[debitIdx]
    mapping.credit = headers[creditIdx]
  }
  const statusIdx = lowerHeaders.findIndex((h) => STATUS_HEADER_RE.test(h))
  if (statusIdx !== -1) mapping.status = headers[statusIdx]

  // Find amount column
  for (const keyword of mapping.amount ? [] : AMOUNT_KEYWORDS) {
    const idx = lowerHeaders.findIndex((h) => h === keyword || h.includes(keyword))
    if (idx !== -1) {
      mapping.amount = headers[idx]
      break
    }
  }

  // Find merchant column — prefer exact match, then partial
  for (const keyword of MERCHANT_KEYWORDS) {
    const idx = lowerHeaders.findIndex((h) => h === keyword)
    if (idx !== -1) {
      mapping.merchant = headers[idx]
      break
    }
  }
  if (!mapping.merchant) {
    for (const keyword of MERCHANT_KEYWORDS) {
      const idx = lowerHeaders.findIndex((h) => h.includes(keyword))
      if (idx !== -1) {
        mapping.merchant = headers[idx]
        break
      }
    }
  }

  // Find description column — skip if same as merchant
  for (const keyword of DESCRIPTION_KEYWORDS) {
    const idx = lowerHeaders.findIndex(
      (h, i) => (h === keyword || h.includes(keyword)) && headers[i] !== mapping.merchant
    )
    if (idx !== -1) {
      mapping.description = headers[idx]
      break
    }
  }

  // Fallback: if no merchant found, use description column
  if (!mapping.merchant && mapping.description) {
    mapping.merchant = mapping.description
    mapping.description = null
  }

  return mapping
}

// ── Compute import hash ─────────────────────────────

// crypto.subtle only exists in secure contexts (HTTPS or http://localhost).
// When the app is served over plain HTTP on the LAN (e.g. from a phone), it is
// undefined — so we fall back to a pure-JS SHA-256. Both paths produce the same
// digest, keeping duplicate detection consistent across access methods.
export async function computeImportHash(
  date: string,
  amount: number,
  merchant: string
): Promise<string> {
  const input = `${date}|${amount}|${merchant}`
  const data = new TextEncoder().encode(input)
  if (crypto?.subtle) {
    const hashBuffer = await crypto.subtle.digest('SHA-256', data)
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  }
  // Build a latin1 binary string from the UTF-8 bytes so the fallback digests
  // the exact same bytes as crypto.subtle (parity for non-ASCII merchants).
  let bin = ''
  for (const byte of data) bin += String.fromCharCode(byte)
  return sha256(bin)
}

// Minimal pure-JS SHA-256 (hex digest). Operates on a binary string (one byte
// per char). Used only as a fallback when the Web Crypto SubtleCrypto API is
// unavailable (non-secure browsing contexts).
function sha256(ascii: string): string {
  function rightRotate(value: number, amount: number) {
    return (value >>> amount) | (value << (32 - amount))
  }

  const mathPow = Math.pow
  const maxWord = mathPow(2, 32)
  let result = ''

  const words: number[] = []
  const asciiBitLength = ascii.length * 8

  const hash: number[] = []
  const k: number[] = []
  let primeCounter = 0

  const isComposite: Record<number, number> = {}
  for (let candidate = 2; primeCounter < 64; candidate++) {
    if (!isComposite[candidate]) {
      for (let i = 0; i < 313; i += candidate) {
        isComposite[i] = candidate
      }
      hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0
      k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0
    }
  }

  ascii += '\x80'
  while ((ascii.length % 64) - 56) ascii += '\x00'
  for (let i = 0; i < ascii.length; i++) {
    const j = ascii.charCodeAt(i)
    if (j >> 8) return '' // ASCII only; inputs here are date|amount|merchant
    words[i >> 2] |= j << (((3 - i) % 4) * 8)
  }
  words[words.length] = (asciiBitLength / maxWord) | 0
  words[words.length] = asciiBitLength

  for (let j = 0; j < words.length; ) {
    const w = words.slice(j, (j += 16))
    const oldHash = hash.slice(0)

    for (let i = 0; i < 64; i++) {
      const w15 = w[i - 15]
      const w2 = w[i - 2]

      const a = hash[0]
      const e = hash[4]
      const temp1 =
        hash[7] +
        (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
        ((e & hash[5]) ^ (~e & hash[6])) +
        k[i] +
        (w[i] =
          i < 16
            ? w[i]
            : (w[i - 16] +
                (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                w[i - 7] +
                (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
              0)

      const temp2 =
        (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
        ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]))

      hash.unshift((temp1 + temp2) | 0)
      hash[4] = (hash[4] + temp1) | 0
    }

    for (let i = 0; i < 8; i++) {
      hash[i] = (hash[i] + oldHash[i]) | 0
    }
  }

  for (let i = 0; i < 8; i++) {
    for (let j = 3; j + 1; j--) {
      const b = (hash[i] >> (j * 8)) & 255
      result += (b < 16 ? 0 : '') + b.toString(16)
    }
  }
  return result
}

// ── Check duplicates against DB ─────────────────────

export interface PossibleDuplicateCandidate {
  id: string
  merchant: string
  date: string
  amount: number
}

export interface DuplicateCheckResult {
  duplicateHashes: Set<string>
  possibleDuplicates: Map<string, PossibleDuplicateCandidate[]>
  /** Captures still waiting in the inbox that match an import row (R18 gap 1). */
  pendingCaptureMatches: Map<string, PossibleDuplicateCandidate[]>
}

/**
 * Three-layer duplicate check (docs/archive/design-adoption/duplicate-detection.md):
 * exact import_hash, exact canonical duplicate_key (closes the CSV-vs-photo
 * merchant-text gap), and — for anything neither catches — a dismissible
 * "possible duplicate" hint for same-date/same-amount rows with a different
 * merchant. Only the first two auto-exclude a row; the third never does.
 */
export async function checkDuplicates(
  items: { importHash: string; date: string; amount: number; merchant: string; type: string }[],
): Promise<DuplicateCheckResult> {
  if (items.length === 0) {
    return { duplicateHashes: new Set(), possibleDuplicates: new Map(), pendingCaptureMatches: new Map() }
  }

  const res = await api.post<{
    duplicateHashes: string[]
    possibleDuplicates: Record<string, PossibleDuplicateCandidate[]>
    pendingCaptureMatches?: Record<string, PossibleDuplicateCandidate[]>
  }>('/transactions/check-duplicates', {
    items: items.map((r) => ({ hash: r.importHash, date: r.date, amount: r.amount, merchant: r.merchant, type: r.type })),
  })
  return {
    duplicateHashes: new Set(res.duplicateHashes),
    possibleDuplicates: new Map(Object.entries(res.possibleDuplicates ?? {})),
    pendingCaptureMatches: new Map(Object.entries(res.pendingCaptureMatches ?? {})),
  }
}

// ── AI-assisted merchant name resolution ────────────
// docs/archive/flow-plan.md. Only rows whose merchant was split out of a narrative
// column (narrativeRaw set) participate — a real merchant column is left
// untouched (spec 61's contract).

export interface MerchantResolution {
  guess: string
  name: string
  source: 'correction' | 'history' | 'builtin' | 'ai'
}

export interface MerchantResolveResult {
  resolutions: MerchantResolution[]
  failedGuesses: string[]
  failureReason?: string
}

/**
 * `useAI` mirrors A4's category-suggestion split: the automatic on-import
 * pass (ImportModal.tsx) calls this with `useAI: false` — corrections cache
 * and the caller's own history only, zero AI spend — and the review page's
 * explicit "Ask AI to resolve merchant names" button calls it again with
 * `useAI: true` for whatever rules left unresolved.
 */
export async function resolveMerchants(
  items: Array<{ raw: string; guess: string }>,
  useAI: boolean,
): Promise<MerchantResolveResult> {
  if (items.length === 0) return { resolutions: [], failedGuesses: [] }
  return api.post<MerchantResolveResult>('/merchants/resolve', { items, useAI })
}

// ── Parse date string to ISO format ─────────────────

export function parseDateToISO(dateStr: string): string {
  const trimmed = dateStr.trim()

  // Try ISO format first: YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed
  }

  // DD/MM/YYYY or MM/DD/YYYY — disambiguate per row (B-13). A component > 12 can
  // only be the day; when both are ≤ 12 the format is ambiguous, so default to
  // DD/MM (the Malaysian convention). This also stops 12/31/2025 from producing
  // an invalid "2025-31-12" that fails the whole atomic import.
  const dmy = trimmed.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/)
  if (dmy) {
    const [, a, b, year] = dmy
    const first = parseInt(a, 10)
    const second = parseInt(b, 10)
    let day = a
    let month = b
    if (first <= 12 && second > 12) {
      // second component must be the day → MM/DD
      day = b
      month = a
    }
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
  }

  // YYYY/MM/DD
  const yyyymmdd = trimmed.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/)
  if (yyyymmdd) {
    const [, year, month, day] = yyyymmdd
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
  }

  // Try Date.parse as a last resort
  const parsed = new Date(trimmed)
  if (!isNaN(parsed.getTime())) {
    const y = parsed.getFullYear()
    const m = String(parsed.getMonth() + 1).padStart(2, '0')
    const d = String(parsed.getDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  }

  // Return original if unparseable
  return trimmed
}

// ── Parse amount string to number ───────────────────

export function parseAmount(amountStr: string): { amount: number; isNegative: boolean; marker: 'CR' | 'DR' | null } {
  const trimmed = amountStr.trim()
  // BUG-027: "816.32 CR" is money in to that account (a deposit, or a card
  // payment or refund); "DR" is money out. The marker beats the sign.
  // No \b: "50.00DR" has no word boundary between the digit and the D.
  const markerMatch = trimmed.match(/(?<![A-Za-z])(CR|DR)\.?\s*$/i)
  const marker = markerMatch ? (markerMatch[1].toUpperCase() as 'CR' | 'DR') : null

  // Sign can be leading (-12), trailing (12- — common in bank exports, B-14), or
  // parenthesised ((12)). Detect all three before stripping non-numeric chars.
  const inParens = /\(([^)]+)\)/.test(trimmed)
  const leadingMinus = /^\s*-/.test(trimmed)
  const trailingMinus = /-\s*$/.test(trimmed)
  const isNegative = inParens || leadingMinus || trailingMinus

  // Keep only digits and separators, then figure out which separator is the
  // decimal point (B-14). A trailing "[.,]dd" (1–2 digits) is the decimal; every
  // other separator is a thousands group. This makes both "1,234.56" and the
  // European "1.234,56" parse to 1234.56 instead of 1.23456.
  let s = trimmed.replace(/[^\d.,]/g, '')
  const decimal = s.match(/[.,](\d{1,2})$/)
  if (decimal) {
    const sepIdx = s.length - decimal[0].length
    const intPart = s.slice(0, sepIdx).replace(/[.,]/g, '')
    s = `${intPart}.${decimal[1]}`
  } else {
    s = s.replace(/[.,]/g, '')
  }

  const val = parseFloat(s)
  if (isNaN(val)) {
    return { amount: 0, isNegative: false, marker: null }
  }
  return { amount: Math.abs(val), isNegative, marker }
}

// ── Build import rows from parsed CSV ───────────────

/** One row's amount and direction, from a signed column or a Debit/Credit pair. */
export function rowAmount(
  amountRaw: string,
  creditRaw: string,
  mapping: Pick<ColumnMapping, 'credit' | 'invertSigns'>,
): { amount: number; type: 'income' | 'expense' } {
  if (mapping.credit) {
    // BUG-026: Debit is money out, Credit is money in; a row normally fills one.
    const net = parseAmount(creditRaw).amount - parseAmount(amountRaw).amount
    return { amount: Math.round(Math.abs(net) * 100) / 100, type: net > 0 ? 'income' : 'expense' }
  }
  const { amount, isNegative, marker } = parseAmount(amountRaw)
  if (marker) return { amount, type: marker === 'CR' ? 'income' : 'expense' }
  const spending = mapping.invertSigns ? !isNegative : isNegative
  return { amount, type: spending ? 'expense' : 'income' }
}

/** BUG-039: why a parsed row should come in unticked, or undefined for a normal row. */
function skipReasonFor(
  row: Record<string, string>,
  date: string,
  dateRaw: string,
  merchantRaw: string,
  descriptionRaw: string,
  mapping: ColumnMapping,
): string | undefined {
  if (TOTAL_IN_DATE_RE.test(dateRaw) || [dateRaw, merchantRaw, descriptionRaw].some((v) => TOTAL_LABEL_RE.test(v))) {
    return 'Looks like a total line'
  }
  if (!isValidIsoDate(date)) return `Not a valid date: ${dateRaw.trim()}`
  const status = mapping.status ? (row[mapping.status] ?? '').trim() : ''
  if (status && FAILED_STATUS_RE.test(status)) return `Status: ${status}`
  return undefined
}

export async function buildImportRows(
  rows: Record<string, string>[],
  mapping: ColumnMapping
): Promise<ImportRow[]> {
  if (!mapping.date || !mapping.amount) {
    return []
  }

  const importRows: ImportRow[] = []

  // Check if merchant column is a narrative-only column (e.g. "Description", "Narrative").
  // If description is null and merchant came from a narrative keyword, we'll split it:
  // canonicalize goes to merchant, raw text goes to description.
  const isNarrativeColumn =
    mapping.merchant &&
    mapping.description === null &&
    DESCRIPTION_KEYWORDS.some((kw) => mapping.merchant?.toLowerCase().includes(kw))

  // First pass: build rows and compute hashes
  for (const row of rows) {
    const dateRaw = row[mapping.date] ?? ''
    const amountRaw = row[mapping.amount] ?? ''
    const creditRaw = mapping.credit ? (row[mapping.credit] ?? '') : ''
    const merchantRaw = mapping.merchant ? (row[mapping.merchant] ?? '') : ''
    const descriptionRaw = mapping.description ? (row[mapping.description] ?? '') : ''

    if (!dateRaw || (!amountRaw.trim() && !creditRaw.trim())) continue

    const date = parseDateToISO(dateRaw)
    const { amount, type } = rowAmount(amountRaw, creditRaw, mapping)

    if (amount === 0) continue

    let merchant = merchantRaw.trim()
    let description = descriptionRaw.trim()

    // Hash is computed on the raw merchant text before canonicalization, so that
    // duplicate detection works correctly across re-imports (bank statements always
    // export the same raw narrative, not the cleaned version).
    const hash = await computeImportHash(date, amount, merchant)

    // If merchant came from a narrative column, split it: canonicalize for merchant,
    // preserve raw text in description.
    let narrativeRaw: string | undefined
    if (isNarrativeColumn && merchant) {
      const canonical = canonicalizeMerchantForDisplay(merchant)
      if (canonical) {
        narrativeRaw = merchant // keep the raw text for the AI resolution ladder
        description = merchant // raw text → description
        merchant = canonical   // canonical → merchant
      }
    }

    importRows.push({
      date,
      amount,
      merchant,
      description,
      type: type as 'income' | 'expense',
      categoryId: null,
      destinationAccountId: null,
      importHash: hash,
      isDuplicate: false,
      included: true,
      originalRow: row,
      narrativeRaw,
      skipReason: skipReasonFor(row, date, dateRaw, merchantRaw, descriptionRaw, mapping),
    })
  }

  // Second pass: check duplicates
  const { duplicateHashes, possibleDuplicates, pendingCaptureMatches } = await checkDuplicates(importRows)
  for (const importRow of importRows) {
    if (importRow.skipReason) importRow.included = false
    if (duplicateHashes.has(importRow.importHash)) {
      importRow.isDuplicate = true
      importRow.included = false
      continue
    }
    const candidates = possibleDuplicates.get(importRow.importHash)
    if (candidates && candidates.length > 0) {
      importRow.possibleDuplicateOf = candidates
      // Default to updating the existing entry; the review table can untick it.
      if (importRow.type !== 'transfer') importRow.replaceExistingId = candidates[0].id
    }
    const waiting = pendingCaptureMatches.get(importRow.importHash)
    if (waiting && waiting.length > 0) importRow.pendingCaptureOf = waiting
  }

  return importRows
}
