import type {
  VehicleData,
  VehicleDataSourceMode,
  VehicleDataSourceName,
  VehicleLookupResult,
} from "../../types/tax"

export type { VehicleData, VehicleDataSourceMode, VehicleDataSourceName, VehicleLookupResult }

/**
 * Interface abstrak untuk satu sumber data kendaraan (D1, API Data Potensi,
 * atau API Senacode sebagai cadangan).
 */
export interface VehicleDataSource {
  readonly name: VehicleDataSourceName
  lookup(nopol: string): Promise<VehicleLookupResult>
}

/**
 * Interface minimal untuk client Cloudflare D1 agar mudah dimock dalam pengujian.
 */
export interface D1DatabaseLike {
  prepare(query: string): {
    bind(...values: unknown[]): {
      first<T = unknown>(): Promise<T | null>
    }
  }
}

/**
 * Baris tabel vehicle_njkb pada D1 database.
 */
export interface VehicleRow {
  nopol: string
  nama: string | null
  jenis: string | null
  jatuh_tempo_stnk: string | null
  jatuh_tempo_pajak: string | null
  njkb: number
  njub: number
  bobot: number
  /**
   * Warna TNKB (migration 0002). Opsional: kolom belum ada sebelum migration
   * diterapkan; NULL = tidak diketahui (frontend default putih).
   */
  warna_plat?: string | null
}

/**
 * Konfigurasi untuk ApiVehicleDataSource.
 */
export interface ApiVehicleDataSourceConfig {
  baseUrl?: string
  /** Kunci API Data Potensi (`ptn_…`) untuk header `Authorization: Bearer`. */
  apiKey?: string
  timeoutMs?: number
  /**
   * Custom fetcher untuk mocking tingkat tinggi dalam pengujian.
   */
  fetcher?: (nopol: string) => Promise<VehicleLookupResult>
  /**
   * Custom fetch function (misalnya untuk pengujian unit HTTP mock).
   */
  customFetch?: typeof fetch
  /**
   * Custom sleep function untuk mocking backoff delay dalam pengujian.
   */
  sleepFn?: (ms: number) => Promise<void>
}

/**
 * Opsi inisialisasi VehicleDataResolver.
 */
export interface VehicleDataResolverOptions {
  d1Source?: VehicleDataSource
  apiSource?: VehicleDataSource
  mode?: VehicleDataSourceMode
}
