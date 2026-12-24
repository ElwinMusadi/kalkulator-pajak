/**
 * Penyimpanan langganan dan pembayaran di D1. Pelunasan hanya berhasil bila masa
 * aktif user belum berubah sejak dibaca, sehingga dua pembayaran bersamaan
 * masing-masing menambah satu bulan dan notifikasi ganda tidak dihitung dua kali.
 */

import {
  BILLING_AMOUNT,
  coverageEnd,
  resolveBilling,
  witaDate,
  type BillingResolution,
} from "../../src/lib/billing-period.ts"
import type { AdminPayment } from "../../src/types/billing.ts"
import { auditStatement } from "../auth/audit.ts"
import { nowMs, toIso } from "../clock.ts"
import type { AuthContext } from "../types.ts"

const CHANGED = { sql: "changes() > 0", params: [] as unknown[] }
const HISTORY_LIMIT = 36
const SETTLE_ATTEMPTS = 5

/**
 * Pembayaran sandbox hanya diakui selama aplikasi memakai kunci sandbox, agar
 * uji coba tidak membuka akses setelah production.
 */
export interface BillingScope {
  /** Tidak ada yang terkunci sebelum tanggal ini. */
  startDate: string | null
  sandbox: boolean
}

/** Hari terakhir yang sudah dibayar. Parameter: user_id (kecuali disebut), sandbox. */
const activeUntilSql = (userId = "?") =>
  `(SELECT MAX(p.ends_on) FROM subscription_payments p
    WHERE p.user_id = ${userId} AND p.status = 'paid' AND p.sandbox <= ?)`

const laterOf = (a: string, b: string | null) => (b && b > a ? b : a)

/** Status langganan seluruh user yang wajib. */
export async function loadSubscriptions(
  db: D1Database,
  scope: BillingScope,
): Promise<Map<string, BillingResolution>> {
  const today = witaDate(nowMs())
  const { results } = await db
    .prepare(
      `SELECT s.user_id, s.first_due, ${activeUntilSql("s.user_id")} AS active_until
       FROM user_subscriptions s`,
    )
    .bind(scope.sandbox ? 1 : 0)
    .all<{ user_id: string; first_due: string; active_until: string | null }>()
  return new Map(
    results.map((row) => [
      row.user_id,
      resolveBilling(today, laterOf(row.first_due, scope.startDate), row.active_until),
    ]),
  )
}

export interface UserBilling extends BillingResolution {
  /** False bila Admin sudah mencabut kewajibannya. */
  required: boolean
  activeUntil: string | null
}

/**
 * Status satu user. User yang tidak (lagi) wajib tetap punya awal masa aktif,
 * karena uang dari QR yang terlanjur dibuat harus tetap dicatat.
 */
export async function loadUserBilling(
  db: D1Database,
  userId: string,
  scope: BillingScope,
): Promise<UserBilling> {
  const today = witaDate(nowMs())
  const row = await db
    .prepare(
      `SELECT (SELECT first_due FROM user_subscriptions WHERE user_id = ?) AS first_due,
              ${activeUntilSql()} AS active_until`,
    )
    .bind(userId, userId, scope.sandbox ? 1 : 0)
    .first<{ first_due: string | null; active_until: string | null }>()
  const firstDue = row?.first_due ? laterOf(row.first_due, scope.startDate) : today
  const activeUntil = row?.active_until ?? null
  return {
    required: Boolean(row?.first_due),
    activeUntil,
    ...resolveBilling(today, firstDue, activeUntil),
  }
}

/** Mengaktifkan atau mencabut kewajiban langganan beserta auditnya. */
export async function setSubscription(
  db: D1Database,
  actor: AuthContext,
  userId: string,
  change: { required: true; firstDue: string } | { required: false },
): Promise<void> {
  const nowIso = toIso(nowMs())
  await db.batch([
    change.required
      ? db
          .prepare(
            `INSERT INTO user_subscriptions (user_id, first_due, created_at, created_by)
             VALUES (?, ?, ?, ?) ON CONFLICT (user_id) DO NOTHING`,
          )
          .bind(userId, change.firstDue, nowIso, actor.user.id)
      : db.prepare(`DELETE FROM user_subscriptions WHERE user_id = ?`).bind(userId),
    auditStatement(
      db,
      {
        actorUserId: actor.user.id,
        action: "user.subscription",
        targetUserId: userId,
        createdAt: nowIso,
        metadata: change,
      },
      CHANGED,
    ),
  ])
}

export interface PaymentRow {
  id: string
  order_id: string
  user_id: string
  amount: number
  status: "pending" | "paid" | "expired"
  qr_string: string | null
  expires_at: string | null
}

const PAYMENT_COLUMNS = `id, order_id, user_id, amount, status, qr_string, expires_at`

/** QR terakhir yang belum dibayar. */
export function findPendingPayment(
  db: D1Database,
  userId: string,
  sandbox: boolean,
): Promise<PaymentRow | null> {
  return db
    .prepare(
      `SELECT ${PAYMENT_COLUMNS} FROM subscription_payments
       WHERE user_id = ? AND sandbox = ? AND status = 'pending'
       ORDER BY created_at DESC LIMIT 1`,
    )
    .bind(userId, sandbox ? 1 : 0)
    .first<PaymentRow>()
}

export function findPaymentByOrder(
  db: D1Database,
  orderId: string,
  sandbox: boolean,
): Promise<PaymentRow | null> {
  return db
    .prepare(
      `SELECT ${PAYMENT_COLUMNS} FROM subscription_payments WHERE order_id = ? AND sandbox = ?`,
    )
    .bind(orderId, sandbox ? 1 : 0)
    .first<PaymentRow>()
}

export interface NewQrisPayment {
  orderId: string
  userId: string
  username: string
  amount: number
  sandbox: boolean
  qrString: string
  expiresAt: string
}

export async function insertQrisPayment(db: D1Database, input: NewQrisPayment): Promise<void> {
  await db
    .prepare(
      `INSERT INTO subscription_payments
         (id, order_id, user_id, username, amount, method, status, sandbox,
          qr_string, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, 'qris', 'pending', ?, ?, ?, ?)`,
    )
    .bind(
      crypto.randomUUID(),
      input.orderId,
      input.userId,
      input.username,
      input.amount,
      input.sandbox ? 1 : 0,
      input.qrString,
      input.expiresAt,
      toIso(nowMs()),
    )
    .run()
}

/**
 * Mencatat uang masuk dan menambah satu bulan masa aktif. Mengembalikan hari
 * terakhirnya, atau null bila pembayaran ini sudah tercatat sebelumnya. QR yang
 * dianggap kedaluwarsa tetap diterima karena uangnya benar-benar masuk.
 */
export async function settlePayment(
  db: D1Database,
  payment: Pick<PaymentRow, "id" | "user_id">,
  scope: BillingScope,
): Promise<string | null> {
  for (let attempt = 0; attempt < SETTLE_ATTEMPTS; attempt += 1) {
    const { startsOn, activeUntil } = await loadUserBilling(db, payment.user_id, scope)
    const endsOn = coverageEnd(startsOn)
    const [updated, current] = await db.batch<{ status: string }>([
      db
        .prepare(
          `UPDATE subscription_payments
           SET status = 'paid', starts_on = ?, ends_on = ?, paid_at = ?, qr_string = NULL
           WHERE id = ? AND status IN ('pending', 'expired') AND ${activeUntilSql()} IS ?`,
        )
        .bind(
          startsOn,
          endsOn,
          toIso(nowMs()),
          payment.id,
          payment.user_id,
          scope.sandbox ? 1 : 0,
          activeUntil,
        ),
      db.prepare(`SELECT status FROM subscription_payments WHERE id = ?`).bind(payment.id),
    ])
    if (updated.meta.changes > 0) return endsOn
    if (current.results[0]?.status === "paid") return null
    // Pembayaran lain baru saja menambah masa aktif: hitung ulang sambungannya.
  }
  throw new Error("Masa aktif terus berubah saat pelunasan dicatat")
}

export async function expirePayment(db: D1Database, id: string): Promise<void> {
  await db
    .prepare(
      `UPDATE subscription_payments SET status = 'expired', qr_string = NULL
       WHERE id = ? AND status = 'pending'`,
    )
    .bind(id)
    .run()
}

/**
 * Jatah cek status ke Midtrans, yang membatasi laju permintaan. Atomik: dua
 * permintaan bersamaan hanya satu yang mendapat jatah.
 */
export async function claimStatusCheck(
  db: D1Database,
  id: string,
  minIntervalMs: number,
): Promise<boolean> {
  const now = nowMs()
  const result = await db
    .prepare(
      `UPDATE subscription_payments SET checked_at = ?
       WHERE id = ? AND (checked_at IS NULL OR checked_at <= ?)`,
    )
    .bind(toIso(now), id, toIso(now - minIntervalMs))
    .run()
  return (result.meta.changes ?? 0) > 0
}

/**
 * Pelunasan manual oleh Admin. False bila tanggal terkunci user sudah bukan yang
 * dilihat Admin, misalnya karena user baru saja membayar sendiri.
 */
export async function markPaidManually(
  db: D1Database,
  actor: AuthContext,
  user: { id: string; username: string },
  dueOn: string,
  scope: BillingScope,
): Promise<boolean> {
  const billing = await loadUserBilling(db, user.id, scope)
  if (billing.dueOn !== dueOn) return false
  const { startsOn, activeUntil } = billing
  const endsOn = coverageEnd(startsOn)
  const nowIso = toIso(nowMs())
  const id = crypto.randomUUID()
  const [inserted] = await db.batch([
    db
      .prepare(
        `INSERT INTO subscription_payments
           (id, order_id, user_id, username, amount, method, status, sandbox,
            starts_on, ends_on, created_at, paid_at, confirmed_by, confirmed_by_name)
         SELECT ?, ?, ?, ?, ?, 'manual', 'paid', 0, ?, ?, ?, ?, ?, ?
         WHERE ${activeUntilSql()} IS ?`,
      )
      .bind(
        id,
        `MANUAL-${id}`,
        user.id,
        user.username,
        BILLING_AMOUNT,
        startsOn,
        endsOn,
        nowIso,
        nowIso,
        actor.user.id,
        actor.user.name,
        user.id,
        scope.sandbox ? 1 : 0,
        activeUntil,
      ),
    auditStatement(
      db,
      {
        actorUserId: actor.user.id,
        action: "payment.manual",
        targetUserId: user.id,
        createdAt: nowIso,
        metadata: { startsOn, endsOn, amount: BILLING_AMOUNT },
      },
      CHANGED,
    ),
  ])
  return inserted.meta.changes > 0
}

interface PaymentHistoryRow {
  id: string
  starts_on: string
  ends_on: string
  amount: number
  method: AdminPayment["method"]
  order_id: string
  paid_at: string
  confirmed_by_name: string | null
}

export async function listPayments(
  db: D1Database,
  userId: string,
  sandbox: boolean,
): Promise<AdminPayment[]> {
  const { results } = await db
    .prepare(
      `SELECT id, order_id, starts_on, ends_on, amount, method, paid_at, confirmed_by_name
       FROM subscription_payments
       WHERE user_id = ? AND status = 'paid' AND sandbox <= ?
       ORDER BY ends_on DESC LIMIT ?`,
    )
    .bind(userId, sandbox ? 1 : 0, HISTORY_LIMIT)
    .all<PaymentHistoryRow>()
  return results.map((row) => ({
    id: row.id,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    amount: row.amount,
    method: row.method,
    orderId: row.order_id,
    paidAt: row.paid_at,
    confirmedByName: row.confirmed_by_name,
  }))
}
