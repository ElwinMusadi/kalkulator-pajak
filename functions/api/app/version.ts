/**
 * GET /api/app/version — publik: versi APK terbaru dan versi minimum.
 */

import { ANDROID_RELEASE } from "../../../server/app/release.ts"
import { jsonResponse } from "../../../server/http.ts"
import type { AppFunction } from "../../../server/types.ts"

export const onRequestGet: AppFunction = async () => jsonResponse(ANDROID_RELEASE)
