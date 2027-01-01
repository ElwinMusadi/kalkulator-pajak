// ============================================================
// Tipe data untuk Kalkulator Pajak Kendaraan
// (Pergub NTT 54/2026 dan 64/2026)
// ============================================================

/** Identitas Pergub keringanan PKB; aturannya ada di src/lib/pergub.ts. */
export type PergubId = "54-2026" | "64-2026"

/**
 * Golongan SWDKLLJ Jasa Raharja yang dihitung kalkulator; tarifnya ada di
 * src/lib/swdkllj.ts. Angkutan umum (DU/EU) dan alat berat (B) tidak didukung.
 */
export type GolonganSwdkllj = "A" | "C1" | "C2" | "DP" | "EP" | "F"

/** Jenis kendaraan yang didukung oleh kalkulator */
export type JenisKendaraan =
  | "SEPEDA MOTOR"
  | "MINIBUS"
  | "PICK UP"
  | "SEDAN"
  | "JEEP"
  | "LIGHT TRUCK"
  | "MICROBUS"
  | "TRUCK"

/** Peta bobot per jenis kendaraan */
export const BOBOT_MAP: Record<JenisKendaraan, number> = {
  "SEPEDA MOTOR": 1.0,
  MINIBUS: 1.05,
  "PICK UP": 1.085,
  SEDAN: 1.025,
  JEEP: 1.05,
  "LIGHT TRUCK": 1.3,
  MICROBUS: 1.085,
  TRUCK: 1.4,
}

/**
 * Warna plat (TNKB) yang menentukan tarif PKB.
 * - putih / hitam: kendaraan pribadi/badan — tarif 1,5% (sebelum 5 Jan 2025) / 1,2%.
 * - merah: kendaraan dinas pemerintah — tarif 0,5% untuk semua periode.
 * - kuning: angkutan umum — tarif 0,5% untuk semua periode, tetapi SWDKLLJ
 *   memakai golongan non-angkutan umum, sehingga totalnya hanya KISARAN.
 *   Biaya pasti melalui Penetapan Jasa Raharja di Loket SAMSAT; form
 *   menampilkan modal pemberitahuan (result-notice.tsx).
 */
export type WarnaPlat = "putih" | "hitam" | "merah" | "kuning"

export const WARNA_PLAT_OPTIONS: readonly WarnaPlat[] = ["putih", "hitam", "merah", "kuning"]

export const WARNA_PLAT_LABEL: Record<WarnaPlat, string> = {
  putih: "Putih",
  hitam: "Hitam",
  merah: "Merah",
  kuning: "Kuning",
}

/** Default bila sumber data tidak menyediakan warna plat; petugas dapat mengoreksi. */
export const DEFAULT_WARNA_PLAT: WarnaPlat = "putih"

/** Tarif PKB plat merah (kendaraan dinas), berlaku untuk seluruh periode. */
export const TARIF_PKB_PLAT_MERAH = 0.005

/** Tarif PKB plat kuning (angkutan umum), berlaku untuk seluruh periode. */
export const TARIF_PKB_PLAT_KUNING = 0.005

export function isWarnaPlat(value: unknown): value is WarnaPlat {
  return typeof value === "string" && (WARNA_PLAT_OPTIONS as readonly string[]).includes(value)
}

const WARNA_PLAT_TOKENS: Record<string, WarnaPlat> = {
  PUTIH: "putih",
  WHITE: "putih",
  HITAM: "hitam",
  BLACK: "hitam",
  MERAH: "merah",
  RED: "merah",
  KUNING: "kuning",
  YELLOW: "kuning",
}
const WARNA_TIDAK_DIDUKUNG = new Set(["HIJAU", "GREEN", "BIRU", "BLUE"])

/**
 * Normalisasi teks warna plat dari sumber eksternal ("PUTIH", "Merah", "red",
 * "TNKB HITAM", "DASAR MERAH TULISAN PUTIH", ...).
 *
 * Aturan (gagal aman → null; frontend memakai default dan user dapat mengubah):
 * - Mengandung warna yang tidak didukung (HIJAU/BIRU) → null.
 * - Bila ada kata "DASAR", warna dasar plat (token setelahnya) yang dipakai.
 * - Selain itu tepat satu warna yang dikenali → warna tersebut; lebih dari satu
 *   warna berbeda (ambigu) → null.
 */
export function normalizeWarnaPlat(raw: unknown): WarnaPlat | null {
  if (typeof raw !== "string") return null
  const tokens = raw.toUpperCase().split(/[^A-Z]+/).filter(Boolean)
  if (tokens.length === 0) return null
  if (tokens.some((token) => WARNA_TIDAK_DIDUKUNG.has(token))) return null

  const dasarIndex = tokens.indexOf("DASAR")
  if (dasarIndex >= 0) {
    const dasar = WARNA_PLAT_TOKENS[tokens[dasarIndex + 1] ?? ""]
    if (dasar) return dasar
  }

  const found = new Set(
    tokens.map((token) => WARNA_PLAT_TOKENS[token]).filter((warna): warna is WarnaPlat => Boolean(warna)),
  )
  return found.size === 1 ? [...found][0] : null
}

/** Data kendaraan dari API /api/njkb/:nopol */
export interface VehicleData {
  nopol: string
  nama: string | null
  jenis: string | null
  jatuhTempoStnk: string | null   // ISO YYYY-MM-DD
  jatuhTempoPajak: string | null  // ISO YYYY-MM-DD
  njkb: number
  njub: number
  bobot: number
  /** Isi silinder (CC) dari vehicle.engine_capacity_cc; null bila tidak tersedia. */
  isiSilinder?: number | null
  /**
   * Warna plat (TNKB). null = sumber tidak menyediakan / nilai tidak dikenali;
   * frontend memakai DEFAULT_WARNA_PLAT dan user dapat mengubah manual.
   */
  warnaPlat?: WarnaPlat | null
  /** Label UPT asal dari Data Potensi, bukan alamat lengkap pemilik. */
  originUpt?: string | null
  /** Waktu sinkronisasi dataset pusat (ISO), null bila tidak tersedia. */
  syncedAt?: string | null
  /**
   * Keterangan ubah bentuk dari API Senacode (cadangan). Senacode tidak memuat
   * nilai NJUB, jadi bila terisi petugas perlu memeriksa NJUB secara manual.
   */
  ubahBentuk?: string | null
  /** "senacode" = API cadangan, dipakai bila Nopol tidak ada di Data Potensi. */
  source?: VehicleDataSourceName
  njkbStatus?: "matched" | "not_found" | "reference_unavailable" | "conflict" | "ambiguous"
}

/** Asal data kendaraan pada hasil lookup. */
export type VehicleDataSourceName = "d1" | "api" | "senacode"

/**
 * Mode kompatibilitas sumber data. Lookup produksi selalu memakai API Data
 * Kendaraan; nilai lama dipertahankan untuk adapter/test historis dan klien lama.
 */
export type VehicleDataSourceMode = "d1" | "api" | "d1_then_api" | "api_then_d1"

/** Sumber aktif tunggal. Mode lama dipertahankan sebagai tipe kompatibilitas. */
export const DEFAULT_VEHICLE_DATA_SOURCE_MODE: VehicleDataSourceMode = "api"

export const VEHICLE_DATA_SOURCE_MODES: readonly VehicleDataSourceMode[] = [
  "d1",
  "api",
  "d1_then_api",
  "api_then_d1",
]

/** Metadata aman untuk kegagalan lookup; bukan detail error upstream mentah. */
export type VehicleLookupErrorCode =
  | "NJKB_CONFIG_ERROR"
  | "NJKB_CLIENT_TIMEOUT"
  | "NJKB_UPSTREAM_TIMEOUT"
  | "NJKB_UPSTREAM_HTTP_ERROR"
  | "NJKB_NETWORK_ERROR"
  | "NJKB_INVALID_PAYLOAD"
  /** Upstream 403 `region_not_allowed`: nopol di luar wilayah UPT kunci API. */
  | "NJKB_REGION_NOT_ALLOWED"
  /** API Senacode (cadangan): kunci/URL belum benar di server. */
  | "SENACODE_CONFIG_ERROR"
  /** API Senacode menolak kunci API (HTTP 401/403). */
  | "SENACODE_AUTH_ERROR"
  | "SENACODE_CLIENT_TIMEOUT"
  | "SENACODE_UPSTREAM_HTTP_ERROR"
  | "SENACODE_NETWORK_ERROR"
  | "SENACODE_INVALID_PAYLOAD"

/** Hasil pencarian data kendaraan dari sumber data */
export type VehicleLookupResult =
  | {
      status: "found"
      data: VehicleData
      source: VehicleDataSourceName
    }
  | {
      status: "not_found"
      message?: string
    }
  | {
      status: "error"
      error: Error | string
      message?: string
      code?: VehicleLookupErrorCode
      httpStatus?: 403 | 500 | 502 | 503 | 504
      upstreamStatus?: number
    }

/**
 * Biaya layanan BBN & Mutasi (bagian 5). Nominal diisi manual oleh petugas
 * karena bersifat dinamis; kosong/0 berarti tidak dikenakan.
 */
export const BIAYA_LAYANAN_KEYS = [
  "pendaftaranBbn",
  "bpkb",
  "cekFisik",
  "mutasiMasuk",
  "mutasiKeluar",
  "arsipFiskal",
] as const
export type BiayaLayananKey = (typeof BIAYA_LAYANAN_KEYS)[number]

export const BIAYA_LAYANAN_LABEL: Record<BiayaLayananKey, string> = {
  pendaftaranBbn: "Biaya Pendaftaran BBN",
  bpkb: "Biaya BPKB",
  cekFisik: "Biaya Cek Fisik / Cek Fisik Bantuan",
  mutasiMasuk: "Biaya Mutasi Masuk",
  mutasiKeluar: "Biaya Mutasi Keluar",
  arsipFiskal: "Biaya Arsip STNK & BPKB (Fiskal)",
}

/** Batas atas per biaya (pengaman salah ketik), dalam Rupiah. */
export const BIAYA_LAYANAN_MAX = 100_000_000

export type BiayaLayanan = Partial<Record<BiayaLayananKey, number>>

/** Input untuk fungsi calculateTax */
export interface TaxCalculatorInput {
  njkb: number
  njub: number   // Nilai Jual Ubah Bentuk; 0 jika tidak ada
  bobot: number
  jenisKendaraan: JenisKendaraan
  /**
   * Isi silinder (CC); menentukan golongan SWDKLLJ sepeda motor dan mobil
   * barang. Kosong → golongan bawaan jenis (lihat golonganSwdkllj).
   */
  isiSilinder?: number | null
  jatuhTempoPajak: Date   // SD Notice — tanggal jatuh tempo pajak
  jatuhTempoStnk: Date    // SD STNK — tanggal berakhir STNK
  tanggalBayar: Date
  isDomisiliGempa: boolean
  isMutasiMasuk?: boolean // Pengurangan PKB berjalan 50% untuk Mutasi Masuk Luar Daerah
  /**
   * Bayar via payment online (Bank NTT, PRO NTT, SIGNAL). Hanya berlaku pada
   * Pergub yang memberi diskon online; diabaikan untuk Mutasi Masuk.
   */
  isBayarOnline?: boolean
  isTembakRu: boolean
  /**
   * Paksa aturan Pergub tertentu (simulasi/test). Default: ditentukan dari
   * tanggalBayar; di luar masa berlaku calculateTax melempar RangeError.
   */
  pergub?: PergubId
  /** Admin menguji kalkulator selama maintenance (lihat resolvePergub). */
  isUjiCoba?: boolean
  /** Warna plat (TNKB); default "putih". Plat merah → tarif PKB 0,5% semua periode. */
  warnaPlat?: WarnaPlat
  /** Biaya BBN & Mutasi (bagian 5); nilai kosong/≤0/tidak valid diabaikan. */
  biayaLayanan?: BiayaLayanan
}

/** Rincian komponen pajak hasil kalkulasi */
export interface TaxCalculationResult {
  /** Pergub yang dipakai untuk perhitungan ini. */
  pergub: PergubId
  /** Dihitung dengan Pergub yang sudah berakhir; bukan untuk penetapan. */
  isUjiCoba: boolean

  // PKB
  pkbBerjalan: number
  pkbDiscount: number              // Total diskon PKB berjalan (0–0.5), termasuk diskon online
  /** Porsi diskon payment online di dalam pkbDiscount (0, 0.02, 0.05). */
  diskonPaymentOnline: number
  /** Pembayaran online yang benar-benar dipakai (false bila Mutasi Masuk / tidak berlaku). */
  isBayarOnline: boolean
  isMutasiMasuk: boolean
  /** Pilihan wilayah gempa yang benar-benar digunakan pada hasil perhitungan. */
  isDomisiliGempa: boolean
  /** Pengurangan pokok PKB tunggakan (0.5 / 0.75 / 1 = dihapus). */
  diskonTunggakan: number
  pkbTunggakanPra2025: number      // PKB tunggakan periode sebelum 5 Jan 2025 (tanpa Opsen)
  pkbTunggakanPost2025: number     // PKB tunggakan periode mulai 5 Jan 2025 (kena Opsen)
  warnaPlat: WarnaPlat             // Warna plat yang dipakai dalam perhitungan
  tarifPkbBerjalan: number         // Tarif PKB periode berjalan (0.012 / 0.015 / 0.005)
  /**
   * Selisih hari dari tanggal bayar ke tanggal Jatuh Tempo Pajak yang diisi.
   * Positif = sebelum jatuh tempo; negatif = sudah lewat. Informasi tampilan
   * saja (status "Pajak Aktif" bila > 90 hari) — tidak memengaruhi nominal.
   */
  hariMenujuJatuhTempo: number
  tahunTunggakanPra: number        // Jumlah tahun tunggakan pra-cutoff
  tahunTunggakanPost: number       // Jumlah tahun tunggakan post-cutoff
  tahunTunggakan: number           // Total tahun tunggakan (max 4)

  // Denda PKB — selalu 0 (tax amnesty)
  dendaPkb: number

  // Opsen PKB
  opsenBerjalan: number
  opsenTunggakan: number

  // Denda Opsen PKB — selalu 0 (Tax Amnesty)
  dendaOpsen: number
  bulanTerlambat: number

  // SWDKLLJ
  /** Golongan Jasa Raharja yang menentukan pokok dan denda SWDKLLJ. */
  golonganSwdkllj: GolonganSwdkllj
  swdklljBerjalan: number
  swdklljTunggakan: number
  dendaSwdkllj: number             // Denda masa berjalan saja
  /** Ada tunggakan dan denda SWDKLLJ masa tunggakan dihapus (Pergub 64). */
  dendaSwdklljTunggakanDihapus: boolean

  // PNBP (hanya jika STNK jatuh tempo ≤ 90 hari)
  biayaStnk: number
  biayaTnkb: number

  // Biaya tambahan
  biayaTembakRu: number

  // Biaya BBN & Mutasi (bagian 5) — setiap key selalu ada; 0 = tidak dikenakan
  biayaLayanan: Record<BiayaLayananKey, number>
  totalBiayaLayanan: number

  // Grand total
  total: number
}

/** Status lookup Nopol */
export type NopolLookupStatus =
  | "idle"
  | "loading"
  | "found"
  | "not_found"
  | "error"
