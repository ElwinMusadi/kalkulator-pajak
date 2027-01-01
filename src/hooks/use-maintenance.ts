import { useMemo, useSyncExternalStore } from "react"
import { useAuth } from "@/auth/auth-context"
import { format, parseISO } from "date-fns"
import { getMaintenance, type MaintenanceInfo } from "@/lib/maintenance"

/** Pergantian hari saat aplikasi terbuka diperiksa tiap 30 detik. */
const DAY_CHECK_INTERVAL_MS = 30_000

function subscribeDay(onChange: () => void) {
  const timer = window.setInterval(onChange, DAY_CHECK_INTERVAL_MS)
  document.addEventListener("visibilitychange", onChange)
  return () => {
    window.clearInterval(timer)
    document.removeEventListener("visibilitychange", onChange)
  }
}

/** String agar snapshot stabil: komponen hanya dirender ulang saat hari berganti. */
function getDay() {
  return format(new Date(), "yyyy-MM-dd")
}

/** Info maintenance untuk hari ini (kalender perangkat); null bila kalkulator buka. */
export function useMaintenance(): MaintenanceInfo | null {
  const day = useSyncExternalStore(subscribeDay, getDay, getDay)
  return useMemo(() => getMaintenance(parseISO(day)), [day])
}

const TEST_KEY = "kp:uji-coba-maintenance"
const testListeners = new Set<() => void>()
/** Dipakai bila penyimpanan diblokir: uji coba berlaku sampai halaman ditutup. */
let testMemory: string | null = null

function readTest(): string | null {
  try {
    return localStorage.getItem(TEST_KEY) ?? testMemory
  } catch {
    return testMemory
  }
}

function writeTest(value: string | null): void {
  testMemory = value
  try {
    if (value) localStorage.setItem(TEST_KEY, value)
    else localStorage.removeItem(TEST_KEY)
  } catch {
    // Lihat testMemory.
  }
  for (const listener of [...testListeners]) listener()
}

function subscribeTest(listener: () => void) {
  testListeners.add(listener)
  return () => {
    testListeners.delete(listener)
  }
}

export interface MaintenanceMode {
  /** Terisi selama belum ada Pergub yang berlaku. */
  maintenance: MaintenanceInfo | null
  /** Admin menonaktifkan maintenance di perangkat ini untuk menguji kalkulator. */
  testing: boolean
  setTesting: (on: boolean) => void
}

/**
 * Status maintenance bagi user yang masuk. Uji coba hanya untuk Admin dan hanya
 * di perangkat ini, jadi Petugas tetap melihat halaman maintenance. Yang dicatat
 * adalah Pergub yang berakhir, supaya maintenance tahun berikutnya tidak ikut mati.
 */
export function useMaintenanceMode(): MaintenanceMode {
  const maintenance = useMaintenance()
  const { user } = useAuth()
  const stored = useSyncExternalStore(subscribeTest, readTest, readTest)
  const rule = maintenance?.aturanTerakhir.id ?? null
  return {
    maintenance,
    testing: user?.role === "admin" && rule !== null && stored === rule,
    setTesting: (on) => writeTest(on ? rule : null),
  }
}
