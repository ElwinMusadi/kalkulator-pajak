import { createContext, useContext } from "react"
import type { NotificationGate, PushAvailability } from "@/lib/push"
import type { PushConfigResponse } from "@/types/push"

export interface DeviceNotificationState {
  /** Null sebelum server ditanya. */
  config: PushConfigResponse | null
  availability: PushAvailability
  gate: NotificationGate
  /** Perangkat ini terdaftar di server sebagai penerima pengumuman. */
  active: boolean
  /** Pendaftaran ke server sedang diulang. */
  busy: boolean
  /** Alasan pendaftaran terakhir gagal. */
  message: string | null
  /** Meminta izin; harus dipanggil dari klik pengguna (wajib di iPhone). */
  onEnable: () => void
  onRetry: () => void
}

export const DeviceNotificationContext = createContext<DeviceNotificationState | null>(null)

/** Status notifikasi perangkat ini; hanya di dalam NotificationCenterProvider. */
export function useDeviceNotifications(): DeviceNotificationState {
  const device = useContext(DeviceNotificationContext)
  if (!device) throw new Error("useDeviceNotifications harus di dalam NotificationCenterProvider.")
  return device
}
