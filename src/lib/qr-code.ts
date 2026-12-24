/**
 * src/lib/qr-code.ts — Menggambar isi QRIS di perangkat. Isi QR tidak pernah
 * dikirim ke layanan pembuat gambar pihak ketiga.
 */

import { encode } from "uqr"

/** Zona tenang 4 modul sesuai standar QR agar terbaca semua pemindai. */
const QUIET_ZONE = 4
const PNG_MODULE_PX = 12

export interface QrCode {
  size: number
  /** Path SVG seluruh modul gelap, satu satuan per modul. */
  path: string
}

export function createQrCode(content: string): QrCode {
  const { data, size } = encode(content, { ecc: "M", border: QUIET_ZONE })
  let path = ""
  data.forEach((row, y) => {
    for (let x = 0; x < size; x += 1) {
      if (!row[x]) continue
      const start = x
      while (row[x + 1]) x += 1
      path += `M${start} ${y}h${x - start + 1}v1H${start}z`
    }
  })
  return { size, path }
}

function toPngFile(code: QrCode, fileName: string): Promise<File> {
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = code.size * PNG_MODULE_PX
  const context = canvas.getContext("2d")
  if (!context) return Promise.reject(new Error("Canvas tidak tersedia."))
  context.fillStyle = "#fff"
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.scale(PNG_MODULE_PX, PNG_MODULE_PX)
  context.fillStyle = "#000"
  context.fill(new Path2D(code.path))
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(new File([blob], fileName, { type: "image/png" }))
          : reject(new Error("Gambar QR gagal dibuat.")),
      "image/png",
    )
  })
}

const isIos = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)

/**
 * Menyimpan QR sebagai gambar. iPhone memakai menu Bagikan ("Simpan Gambar")
 * karena unduhan biasa di sana tidak masuk ke Foto.
 */
export async function saveQrImage(code: QrCode, fileName: string): Promise<void> {
  const file = await toPngFile(code, fileName)
  if (isIos() && navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file] }).catch((error: unknown) => {
      if ((error as { name?: unknown }).name !== "AbortError") throw error
    })
    return
  }
  const url = URL.createObjectURL(file)
  const link = document.createElement("a")
  link.href = url
  link.download = fileName
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
