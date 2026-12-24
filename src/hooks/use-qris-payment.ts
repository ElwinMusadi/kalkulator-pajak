import { useCallback, useEffect, useRef, useState } from "react"
import { useAuth } from "@/auth/auth-context"
import { checkPayment, createQris } from "@/lib/billing-api"
import { isApiError } from "@/lib/http"
import type { QrisPayment } from "@/types/billing"

/** Irama membaca status di server selama QR tampil. Midtrans tidak ikut dipanggil. */
const POLL_INTERVAL_MS = 5_000

const NOT_PAID_MESSAGE =
  "Pembayaran belum kami terima. Bila saldo sudah terpotong, tunggu sekitar 1 menit lalu cek lagi."
const FALLBACK_ERROR = "Terjadi gangguan. Coba lagi."

export type QrisPhase = "idle" | "creating" | "ready" | "expired"

interface ActivePayment extends QrisPayment {
  /** Batas waktu menurut jam perangkat, dihitung dari sisa waktu server. */
  deadline: number
}

/**
 * Alur satu pembayaran QRIS. Setelah lunas tidak ada status khusus di sini:
 * `refresh` memperbarui tagihan di AuthProvider dan layar bayar tertutup sendiri.
 */
export function useQrisPayment() {
  const { refresh } = useAuth()
  const [phase, setPhase] = useState<QrisPhase>("idle")
  const [payment, setPayment] = useState<ActivePayment | null>(null)
  const [remainingMs, setRemainingMs] = useState(0)
  const [checking, setChecking] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const create = useCallback(async () => {
    setPhase("creating")
    setMessage(null)
    try {
      const { payment: next } = await createQris()
      if (!mounted.current) return
      if (!next) {
        await refresh()
        if (mounted.current) setPhase("idle")
        return
      }
      setPayment({ ...next, deadline: Date.now() + next.remainingMs })
      setRemainingMs(next.remainingMs)
      setPhase("ready")
    } catch (error) {
      if (!mounted.current) return
      setPhase("idle")
      setMessage(isApiError(error) ? error.message : FALLBACK_ERROR)
      // Status tagihan di layar mungkin sudah usang (mis. baru dibebaskan Admin).
      if (isApiError(error) && error.status === 409) void refresh()
    }
  }, [refresh])

  const check = useCallback(async () => {
    if (!payment) return
    setChecking(true)
    setMessage(null)
    try {
      const { paid } = await checkPayment({ orderId: payment.orderId })
      if (paid) await refresh()
      else if (mounted.current) setMessage(NOT_PAID_MESSAGE)
    } catch (error) {
      if (mounted.current) setMessage(isApiError(error) ? error.message : FALLBACK_ERROR)
    } finally {
      if (mounted.current) setChecking(false)
    }
  }, [payment, refresh])

  // Hitung mundur dan pembacaan status hanya selama QR berlaku.
  useEffect(() => {
    if (phase !== "ready" || !payment) return
    const tick = window.setInterval(() => {
      const left = payment.deadline - Date.now()
      setRemainingMs(Math.max(0, left))
      if (left <= 0) setPhase("expired")
    }, 1_000)
    const poll = () => {
      if (document.visibilityState === "visible" && navigator.onLine) void refresh()
    }
    const polling = window.setInterval(poll, POLL_INTERVAL_MS)
    // Kembali dari aplikasi bank: baca status saat itu juga.
    document.addEventListener("visibilitychange", poll)
    return () => {
      window.clearInterval(tick)
      window.clearInterval(polling)
      document.removeEventListener("visibilitychange", poll)
    }
  }, [phase, payment, refresh])

  return { phase, payment, remainingMs, checking, message, setMessage, create, check }
}
