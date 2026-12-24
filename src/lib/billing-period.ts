/**
 * src/lib/billing-period.ts
 *
 * Aturan masa aktif langganan, dipakai server dan frontend. Semua tanggal
 * 'YYYY-MM-DD' menurut WITA, sehingga dapat dibandingkan sebagai teks.
 *
 * Setiap pembayaran memberi satu bulan penuh: disambung dari masa aktif lama
 * bila dibayar lebih awal, atau dihitung dari hari bayar bila sudah terkunci.
 * Hari saat aplikasi terkunci tidak pernah ditagih.
 */

export const BILLING_AMOUNT = 25_000
/** Lama pengingat sebelum terkunci, sekaligus waktu bayar user yang baru dipilih. */
export const BILLING_NOTICE_DAYS = 4

const WITA_OFFSET_MS = 8 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

const BULAN = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
] as const

/**
 * - `upcoming`: wajib langganan, tetapi belum waktunya membayar.
 * - `paid`: masa aktif masih panjang.
 * - `reminder`: aplikasi masih terbuka, terkunci dalam 4 hari atau kurang.
 * - `due`: masa aktif habis atau belum pernah membayar, aplikasi terkunci.
 */
export type BillingState = "upcoming" | "paid" | "reminder" | "due"

export interface BillingResolution {
  state: BillingState
  /** Hari pertama yang belum terbayar; aplikasi terkunci mulai tanggal ini. */
  dueOn: string
  /** Awal masa aktif bila dibayar sekarang. */
  startsOn: string
}

const toDate = (utcMs: number) => new Date(utcMs).toISOString().slice(0, 10)
const laterOf = (a: string, b: string) => (a > b ? a : b)

export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return false
  const utcMs = Date.parse(value)
  return !Number.isNaN(utcMs) && toDate(utcMs) === value
}

/** Tanggal kalender WITA. */
export function witaDate(nowMs: number): string {
  return toDate(nowMs + WITA_OFFSET_MS)
}

export function addDays(date: string, count: number): string {
  return toDate(Date.parse(date) + count * DAY_MS)
}

/**
 * Hari terakhir dari satu bulan masa aktif: 20 Februari → 19 Maret. Di bulan
 * yang lebih pendek berhenti di akhir bulan itu: 31 Januari → 28 Februari.
 */
export function coverageEnd(startsOn: string): string {
  const [year, month, day] = startsOn.split("-").map(Number)
  // `month` sudah menunjuk bulan berikutnya karena Date.UTC menghitung dari 0.
  return toDate(Math.min(Date.UTC(year, month, day - 1), Date.UTC(year, month + 1, 0)))
}

/** Tanggal terkunci untuk user yang dipilih hari ini. */
export function firstDueFor(today: string, startDate: string): string {
  return laterOf(addDays(today, BILLING_NOTICE_DAYS), startDate)
}

/** `activeUntil`: hari terakhir yang sudah dibayar, null bila belum pernah. */
export function resolveBilling(
  today: string,
  firstDue: string,
  activeUntil: string | null,
): BillingResolution {
  const renewal = activeUntil ? addDays(activeUntil, 1) : ""
  const dueOn = laterOf(renewal, firstDue)
  const startsOn = laterOf(today, dueOn)
  if (today >= dueOn) return { state: "due", dueOn, startsOn }
  if (today >= addDays(dueOn, -BILLING_NOTICE_DAYS)) return { state: "reminder", dueOn, startsOn }
  return { state: dueOn === renewal ? "paid" : "upcoming", dueOn, startsOn }
}

/** "5 Februari 2027" */
export function formatDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number)
  return `${day} ${BULAN[month - 1]} ${year}`
}

/** Hari terakhir aplikasi terbuka: "19 Maret 2027". */
export function formatActiveUntil(dueOn: string): string {
  return formatDate(addDays(dueOn, -1))
}

/** "20 Februari – 19 Maret 2027"; tahun awal ditulis bila melewati tahun baru. */
export function formatCoverage(startsOn: string, endsOn = coverageEnd(startsOn)): string {
  const [year, month, day] = startsOn.split("-").map(Number)
  if (startsOn.slice(0, 7) === endsOn.slice(0, 7)) return `${day} – ${formatDate(endsOn)}`
  const start =
    startsOn.slice(0, 4) === endsOn.slice(0, 4)
      ? `${day} ${BULAN[month - 1]}`
      : `${day} ${BULAN[month - 1]} ${year}`
  return `${start} – ${formatDate(endsOn)}`
}
