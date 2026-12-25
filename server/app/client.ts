/**
 * Mengenali permintaan dari aplikasi Android lewat `X-KP-Client: android/<kode versi>`.
 * Permintaan ini memakai token di header Authorization dan tidak pernah cookie.
 */

import { SESSION_TOKEN_PATTERN } from "../auth/crypto.ts"

export const APP_DEVICE_LABEL = "Aplikasi Android"

export interface AppClient {
  versionCode: number
}

export function readAppClient(request: Request): AppClient | null {
  const match = /^android\/(\d{1,9})$/.exec(request.headers.get("X-KP-Client") ?? "")
  return match ? { versionCode: Number(match[1]) } : null
}

export function readBearerToken(request: Request): string | null {
  const token = /^Bearer (\S+)$/i.exec(request.headers.get("Authorization") ?? "")?.[1]
  return token && SESSION_TOKEN_PATTERN.test(token) ? token : null
}
