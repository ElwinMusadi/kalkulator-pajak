import { useMemo, useSyncExternalStore } from "react"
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
