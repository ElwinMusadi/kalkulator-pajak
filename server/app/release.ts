import type { AndroidRelease } from "../../src/types/app.ts"

/**
 * Rilis APK. Setiap rilis menaikkan `latest*`; `minimumCode` hanya dinaikkan
 * bila versi lama tidak boleh dipakai lagi.
 */
export const ANDROID_RELEASE: AndroidRelease = {
  latestVersion: "1.0.0",
  latestCode: 1,
  minimumCode: 1,
  downloadUrl: null,
}
