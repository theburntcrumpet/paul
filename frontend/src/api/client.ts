/** Error thrown for any non-2xx API response. */
export class ApiError extends Error {
  readonly status: number
  readonly code: string | undefined
  readonly body: unknown

  constructor(status: number, message: string, body?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.body = body
    this.code = isRecord(body) && typeof body.code === 'string' ? body.code : undefined
  }

  /** Field-level validation messages, when the server sent them. */
  get fields(): Record<string, string> {
    return isRecord(this.body) && isRecord(this.body.fields)
      ? (this.body.fields as Record<string, string>)
      : {}
  }
}

export interface RequestOptions extends Omit<RequestInit, 'body'> {
  /** Serialised as JSON when present. */
  json?: unknown
  /** Sent as-is (e.g. an image), with the blob's type as its Content-Type. */
  blob?: Blob
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])
const CSRF_COOKIE = 'XSRF-TOKEN'
const CSRF_HEADER = 'X-XSRF-TOKEN'

/** Reads the CSRF token the server hands out in a (non-HttpOnly) cookie. */
export function csrfToken(): string | undefined {
  const match = document.cookie
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${CSRF_COOKIE}=`))
  return match ? decodeURIComponent(match.slice(CSRF_COOKIE.length + 1)) : undefined
}

/**
 * Thin fetch wrapper for the Paul API. Sends cookies (session / remember-me), echoes the CSRF
 * token on state-changing requests, encodes JSON bodies, and turns error responses into
 * {@link ApiError}s.
 */
export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { json, blob, headers, ...rest } = options
  const method = (rest.method ?? 'GET').toUpperCase()
  const token = SAFE_METHODS.has(method) ? undefined : csrfToken()
  const init: RequestInit = {
    credentials: 'same-origin',
    ...rest,
    headers: {
      Accept: 'application/json',
      ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(blob?.type ? { 'Content-Type': blob.type } : {}),
      ...(token ? { [CSRF_HEADER]: token } : {}),
      ...headers,
    },
    ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
    ...(blob !== undefined ? { body: blob } : {}),
  }

  const response = await fetch(path, init)
  const text = await response.text()
  const body: unknown = text ? safeJson(text) : undefined

  if (!response.ok) {
    const message =
      (isRecord(body) && typeof body.message === 'string' && body.message) ||
      `${response.status} ${response.statusText}`.trim()
    throw new ApiError(response.status, message, body)
  }
  return body as T
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export interface Health {
  status: string
  version: string
}

export interface Me {
  id: number
  username: string
  mustChangePassword: boolean
}

export interface UserSummary {
  id: number
  username: string
  mustChangePassword: boolean
  createdAt: string
}

export interface Book {
  id: number
  title: string
  description: string
  tags: string[]
  currentVersion: number
  wordCount: number
  /** -1 keeps every version. */
  versionsToKeep: number
  versionCount: number
  /** Language for spelling and grammar checks, e.g. en-GB. */
  language: string
  createdAt: string
  updatedAt: string
}

export interface BookInput {
  title: string
  description: string
  tags: string[]
}

export const DELETE_CONFIRMATION = 'delete me'

export interface Manuscript {
  version: number
  content: string
  wordCount: number
}

export interface SaveResult {
  version: number
  wordCount: number
}

export interface BookVersionSummary {
  version: number
  kind: 'CREATE' | 'METADATA' | 'AUTOSAVE' | 'MANUAL' | 'REVERT'
  title: string
  wordCount: number
  createdAt: string
  createdBy: string | null
}

/** A spelling, grammar or style issue found by LanguageTool; offsets refer to the checked text. */
export interface CheckIssue {
  offset: number
  length: number
  message: string
  shortMessage: string | null
  replacements: string[]
  ruleId: string | null
  category: string | null
  /** e.g. misspelling, grammar, style, typographical */
  issueType: string | null
}

export interface CheckLanguage {
  name: string
  code: string
  longCode: string
}

export type RelationshipType = 'PARENT' | 'PARTNER' | 'SIBLING' | 'FRIEND' | 'RIVAL' | 'OTHER'

export interface Character {
  id: number
  name: string
  aliases: string[]
  summary: string
  /** Markdown. */
  description: string
  /** e.g. #a1b2c3, or null for none. */
  colour: string | null
  createdAt: string
  updatedAt: string
}

export interface CharacterInput {
  name?: string
  aliases?: string[]
  summary?: string
  description?: string
  /** '' clears the colour. */
  colour?: string
}

export interface Relationship {
  id: number
  /** For PARENT, the parent; other types are symmetric. */
  fromId: number
  toId: number
  type: RelationshipType
  label: string
}

export interface Position {
  x: number
  y: number
}

export interface Cast {
  characters: Character[]
  relationships: Relationship[]
  layout: Record<string, Position>
}

/** 'notes' or 'whiteboards': both are titled documents belonging to a book. */
export type DocumentKind = 'notes' | 'whiteboards'

export interface DocumentSummary {
  id: number
  title: string
  revision: number
  createdAt: string
  updatedAt: string
}

export interface BookDocument {
  id: number
  title: string
  revision: number
  /** Markdown for notes; Excalidraw scene JSON for whiteboards. */
  content: string
  updatedAt: string
}

/** True when a note/whiteboard save was refused because another device saved first. */
export function isRevisionConflict(
  e: unknown,
): e is ApiError & { body: { currentRevision: number } } {
  return e instanceof ApiError && e.status === 409 && e.code === 'REVISION_CONFLICT'
}

/** True when a save/revert was refused because the book moved on (another device saved). */
export type TrimSize =
  | 'T5X8'
  | 'T5_06X7_81'
  | 'T5_25X8'
  | 'T5_5X8_5'
  | 'T6X9'
  | 'T6_14X9_21'
  | 'T6_69X9_61'
  | 'T7X10'
  | 'T7_5X9_25'
  | 'T8X10'
  | 'T8_5X11'
export type Paper = 'CREAM' | 'WHITE'
export type ChapterStart = 'ANY' | 'RIGHT'
export type ExportFont = 'CRIMSON_TEXT' | 'TEX_GYRE_PAGELLA'
export type ExportFormat = 'PDF' | 'EPUB'

export interface ExportOptions {
  author: string
  /** Blank means "© year author. All rights reserved." */
  rights: string
  trimSize: TrimSize
  paper: Paper
  chapterStart: ChapterStart
  tableOfContents: boolean
  font: ExportFont
  fontSize: number
}

export interface CoverInfo {
  type: 'JPEG' | 'PNG'
  width: number
  height: number
  size: number
  warnings: string[]
}

export interface ExportSettings {
  options: ExportOptions
  /** False when the export tools aren't installed (outside the container image). */
  available: boolean
  trimSizes: { id: TrimSize; label: string; width: number; height: number }[]
  fonts: { id: ExportFont; label: string }[]
  cover: CoverInfo | null
}

export interface QuoteWarning {
  line: number
  chapter: string
  excerpt: string
  opening: number
  closing: number
}

export interface PdfResult {
  fileName: string
  fileSize: number
  pageCount: number
  trimSize: TrimSize
  paper: Paper
  innerMargin: number
  outerMargin: number
  fonts: { name: string; embedded: boolean }[]
  allFontsEmbedded: boolean
  quoteWarnings: number
  warnings: string[]
}

export interface EpubResult {
  fileName: string
  fileSize: number
  valid: boolean
  errors: number
  warnings: number
  messages: { severity: string; message: string; location: string }[]
  cover: boolean
  quoteWarnings: number
}

export type ExportStatus = 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED'

export interface ExportJob {
  id: number
  format: ExportFormat
  status: ExportStatus
  step: number
  steps: number
  stepLabel: string
  versionNo: number
  createdAt: string
  finishedAt: string | null
  error: string | null
  /** PdfResult or EpubResult when it succeeded; `{ log }` with the tool's output when it failed. */
  result: PdfResult | EpubResult | { log: string } | null
}

export function isVersionConflict(
  e: unknown,
): e is ApiError & { body: { currentVersion: number } } {
  return e instanceof ApiError && e.status === 409 && e.code === 'VERSION_CONFLICT'
}

export const api = {
  health: () => apiFetch<Health>('/api/health'),
  auth: {
    /** The signed-in user, or `null` when nobody is signed in. */
    me: async (): Promise<Me | null> => {
      try {
        return await apiFetch<Me>('/api/auth/me')
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null
        throw e
      }
    },
    login: (username: string, password: string) =>
      apiFetch<Me>('/api/auth/login', { method: 'POST', json: { username, password } }),
    logout: () => apiFetch<void>('/api/auth/logout', { method: 'POST' }),
    changePassword: (currentPassword: string, newPassword: string) =>
      apiFetch<Me>('/api/auth/password', {
        method: 'POST',
        json: { currentPassword, newPassword },
      }),
  },
  books: {
    list: () => apiFetch<Book[]>('/api/books'),
    get: (id: number) => apiFetch<Book>(`/api/books/${id}`),
    create: (input: BookInput) => apiFetch<Book>('/api/books', { method: 'POST', json: input }),
    update: (id: number, changes: Partial<BookInput>) =>
      apiFetch<Book>(`/api/books/${id}`, { method: 'PATCH', json: changes }),
    delete: (id: number, confirm: string) =>
      apiFetch<void>(`/api/books/${id}`, { method: 'DELETE', json: { confirm } }),
    content: (id: number) => apiFetch<Manuscript>(`/api/books/${id}/content`),
    saveContent: (id: number, baseVersion: number, content: string, autosave = false) =>
      apiFetch<SaveResult>(`/api/books/${id}/content`, {
        method: 'PUT',
        json: { baseVersion, content, autosave },
      }),
    setLanguage: (id: number, language: string) =>
      apiFetch<Book>(`/api/books/${id}`, { method: 'PATCH', json: { language } }),
    setVersionsToKeep: (id: number, versionsToKeep: number) =>
      apiFetch<Book>(`/api/books/${id}`, { method: 'PATCH', json: { versionsToKeep } }),
    versions: (id: number) => apiFetch<BookVersionSummary[]>(`/api/books/${id}/versions`),
    versionContent: (id: number, version: number) =>
      apiFetch<Manuscript>(`/api/books/${id}/versions/${version}/content`),
    revert: (id: number, version: number, baseVersion: number) =>
      apiFetch<SaveResult>(`/api/books/${id}/versions/${version}/revert`, {
        method: 'POST',
        json: { baseVersion },
      }),
    downloadUrl: (id: number, version?: number) =>
      `/api/books/${id}/download${version === undefined ? '' : `?version=${version}`}`,
  },
  characters: {
    cast: (bookId: number) => apiFetch<Cast>(`/api/books/${bookId}/characters`),
    create: (bookId: number, input: CharacterInput) =>
      apiFetch<Character>(`/api/books/${bookId}/characters`, { method: 'POST', json: input }),
    update: (bookId: number, id: number, input: CharacterInput) =>
      apiFetch<Character>(`/api/books/${bookId}/characters/${id}`, {
        method: 'PATCH',
        json: input,
      }),
    delete: (bookId: number, id: number) =>
      apiFetch<void>(`/api/books/${bookId}/characters/${id}`, { method: 'DELETE' }),
    relate: (bookId: number, fromId: number, toId: number, type: RelationshipType, label = '') =>
      apiFetch<Relationship>(`/api/books/${bookId}/relationships`, {
        method: 'POST',
        json: { fromId, toId, type, label },
      }),
    unrelate: (bookId: number, id: number) =>
      apiFetch<void>(`/api/books/${bookId}/relationships/${id}`, { method: 'DELETE' }),
    saveLayout: (bookId: number, positions: Record<string, Position>) =>
      apiFetch<Record<string, Position>>(`/api/books/${bookId}/character-layout`, {
        method: 'PUT',
        json: { positions },
      }),
  },
  documents: {
    list: (bookId: number, kind: DocumentKind) =>
      apiFetch<DocumentSummary[]>(`/api/books/${bookId}/${kind}`),
    get: (bookId: number, kind: DocumentKind, id: number) =>
      apiFetch<BookDocument>(`/api/books/${bookId}/${kind}/${id}`),
    create: (bookId: number, kind: DocumentKind, title?: string, content?: string) =>
      apiFetch<BookDocument>(`/api/books/${bookId}/${kind}`, {
        method: 'POST',
        json: { title, content },
      }),
    save: (
      bookId: number,
      kind: DocumentKind,
      id: number,
      baseRevision: number,
      changes: { title?: string; content?: string },
    ) =>
      apiFetch<BookDocument>(`/api/books/${bookId}/${kind}/${id}`, {
        method: 'PUT',
        json: { baseRevision, ...changes },
      }),
    delete: (bookId: number, kind: DocumentKind, id: number) =>
      apiFetch<void>(`/api/books/${bookId}/${kind}/${id}`, { method: 'DELETE' }),
  },
  check: {
    status: () => apiFetch<{ enabled: boolean }>('/api/check/status'),
    languages: () => apiFetch<CheckLanguage[]>('/api/check/languages'),
    text: (text: string, language: string, signal?: AbortSignal) =>
      apiFetch<{ matches: CheckIssue[] }>('/api/check', {
        method: 'POST',
        json: { text, language },
        signal,
      }),
  },
  dictionary: {
    list: () => apiFetch<string[]>('/api/dictionary'),
    add: (word: string) =>
      apiFetch<{ word: string }>('/api/dictionary', { method: 'POST', json: { word } }),
    remove: (word: string) =>
      apiFetch<void>(`/api/dictionary/${encodeURIComponent(word)}`, { method: 'DELETE' }),
  },
  exports: {
    settings: (bookId: number) => apiFetch<ExportSettings>(`/api/books/${bookId}/export/settings`),
    saveSettings: (bookId: number, options: ExportOptions) =>
      apiFetch<ExportSettings>(`/api/books/${bookId}/export/settings`, {
        method: 'PUT',
        json: options,
      }),
    typography: (bookId: number) =>
      apiFetch<{ version: number; warnings: QuoteWarning[] }>(
        `/api/books/${bookId}/export/typography`,
      ),
    jobs: (bookId: number) => apiFetch<ExportJob[]>(`/api/books/${bookId}/export/jobs`),
    start: (bookId: number, format: ExportFormat) =>
      apiFetch<ExportJob>(`/api/books/${bookId}/export/jobs`, { method: 'POST', json: { format } }),
    downloadUrl: (bookId: number, jobId: number) =>
      `/api/books/${bookId}/export/jobs/${jobId}/download`,
    coverUrl: (bookId: number) => `/api/books/${bookId}/export/cover`,
    uploadCover: (bookId: number, image: Blob) =>
      apiFetch<CoverInfo>(`/api/books/${bookId}/export/cover`, { method: 'PUT', blob: image }),
    deleteCover: (bookId: number) =>
      apiFetch<void>(`/api/books/${bookId}/export/cover`, { method: 'DELETE' }),
  },
  users: {
    list: () => apiFetch<UserSummary[]>('/api/users'),
    create: (username: string, password: string) =>
      apiFetch<UserSummary>('/api/users', { method: 'POST', json: { username, password } }),
    resetPassword: (id: number, password: string) =>
      apiFetch<UserSummary>(`/api/users/${id}/password`, { method: 'POST', json: { password } }),
  },
}
