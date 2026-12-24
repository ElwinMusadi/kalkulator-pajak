import assert from "node:assert/strict"
import {
  lookupWithFallback,
  mapSenacodeResponseToVehicleData,
  parseSenacodeBobot,
  parseSenacodeRupiah,
  resolveSenacodeNjkb,
  sanitizeUbahBentuk,
  SENACODE_DEFAULT_URL,
  SenacodeVehicleDataSource,
  UBAH_BENTUK_TANPA_KETERANGAN,
  type VehicleDataSource,
  type VehicleLookupResult,
} from "../src/services/vehicle-data/index.ts"

function pass(name: string) {
  console.log(`  ✓  ${name}`)
}

const KUNCI_UJI = "kunci-senacode-uji-123456"

/** Respons Senacode lengkap, termasuk field pribadi yang TIDAK boleh diteruskan. */
function senacodeFound(nopol = "DH2565LB", overrides: Record<string, unknown> = {}) {
  return {
    status: "success",
    message: "Data kendaraan berhasil ditemukan.",
    count: 1,
    data: {
      no_polisi: nopol,
      nama: "PEMILIK CADANGAN",
      alamat: "JL. RAHASIA NO. 9",
      telp: "081234567890",
      jenis: "SEPEDA MOTOR",
      merk: "YAMAHA",
      tipe: "3C1 (V-IXION/FZ150)",
      tahun_buat: "2008",
      penggunaan: "PRIBADI",
      bahan_bakar: "PREMIUM",
      kode_uptd_asal: "011",
      uptd_asal: "Kab. Kupang",
      kode_rubah_bentuk: null,
      rubah_bentuk: null,
      jatuh_tempo: "2024-06-04",
      jatuh_tempo_stnk: "04-06-2024",
      cc: "150",
      warna_kendaraan: "HITAM",
      no_rangka: "MH3RANGKA12345678",
      no_mesin: "MESIN12345",
      bpkb: "-",
      warna_plat: "PUTIH",
      njkb: "12,600,000",
      njkb_raw: 12_600_000,
      njkb_detail: {
        bobot: "1.000",
        dasar_pkb: "12,600,000",
        pkb_biasa: "151,200",
        pkb_umum: "63,000",
        kode_tipe: "701421 08849",
      },
      ...overrides,
    },
  }
}

const SENACODE_NOT_FOUND = {
  status: "success",
  message: "Data kendaraan tidak ditemukan.",
  count: 0,
  data: [],
}

function jsonResponse(payload: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json; charset=UTF-8", ...headers },
  })
}

function expectError(result: VehicleLookupResult, code: string): Extract<VehicleLookupResult, { status: "error" }> {
  assert.equal(result.status, "error", JSON.stringify(result))
  if (result.status !== "error") throw new Error("unreachable")
  assert.equal(result.code, code)
  return result
}

console.log("Menjalankan Senacode (sumber cadangan) tests...\n")

// ---------------------------------------------------------------------------
// 1. Parser nilai Senacode
// ---------------------------------------------------------------------------
{
  assert.equal(parseSenacodeRupiah(12_600_000), 12_600_000)
  assert.equal(parseSenacodeRupiah("12,600,000"), 12_600_000)
  assert.equal(parseSenacodeRupiah("12600000"), 12_600_000)
  assert.equal(parseSenacodeRupiah("12,600,000.00"), 12_600_000)
  assert.equal(parseSenacodeRupiah(0), 0)
  for (const absent of [undefined, null, "", "   "]) assert.equal(parseSenacodeRupiah(absent), undefined)
  for (const invalid of [-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1, "12.600.000", "1,2,3", "12,600,000.50", "-5", "1e6", true, {}]) {
    assert.equal(parseSenacodeRupiah(invalid), null, String(invalid))
  }
  pass("parseSenacodeRupiah: angka/teks berpemisah koma; selain itu tidak ada atau tidak valid")

  assert.equal(resolveSenacodeNjkb(12_600_000, "12,600,000"), 12_600_000)
  assert.equal(resolveSenacodeNjkb(12_600_000, "teks rusak"), 12_600_000)
  assert.equal(resolveSenacodeNjkb(undefined, "12,600,000"), 12_600_000)
  assert.equal(resolveSenacodeNjkb(null, null), 0)
  assert.equal(resolveSenacodeNjkb(12_600_000, "12,700,000"), null)
  assert.equal(resolveSenacodeNjkb(-1, "12,600,000"), null)
  assert.equal(resolveSenacodeNjkb(undefined, "rusak"), null)
  pass("resolveSenacodeNjkb: njkb_raw utama, beda dengan teks → tolak, kosong → 0")

  assert.equal(parseSenacodeBobot("1.000"), 1)
  assert.equal(parseSenacodeBobot("1.085"), 1.085)
  assert.equal(parseSenacodeBobot(1.3), 1.3)
  assert.equal(parseSenacodeBobot(undefined), undefined)
  assert.equal(parseSenacodeBobot(""), undefined)
  for (const invalid of ["0.000", "abc", 0, -1, "1,05"]) assert.equal(parseSenacodeBobot(invalid), null, String(invalid))
  pass("parseSenacodeBobot: teks/angka positif, kosong = tidak ada, sisanya tidak valid")

  assert.equal(sanitizeUbahBentuk(null, null), null)
  assert.equal(sanitizeUbahBentuk("-", null), null)
  assert.equal(sanitizeUbahBentuk("  ", "---"), null)
  assert.equal(sanitizeUbahBentuk("PICK UP  KE  BOX", null), "PICK UP KE BOX")
  assert.equal(sanitizeUbahBentuk(null, "UB-01"), "UB-01")
  assert.equal(sanitizeUbahBentuk("<script>", null), UBAH_BENTUK_TANPA_KETERANGAN)
  assert.equal(sanitizeUbahBentuk("A".repeat(81), null), UBAH_BENTUK_TANPA_KETERANGAN)
  pass("sanitizeUbahBentuk: '-' berarti tidak ada; label tidak aman → Tanpa keterangan")
}

// ---------------------------------------------------------------------------
// 2. Mapper respons Senacode
// ---------------------------------------------------------------------------
{
  const result = mapSenacodeResponseToVehicleData(senacodeFound(), "dh 2565 lb")
  assert.equal(result.status, "found")
  if (result.status !== "found") throw new Error("unreachable")
  assert.equal(result.source, "senacode")
  assert.deepEqual(result.data, {
    nopol: "DH2565LB",
    nama: "PEMILIK CADANGAN",
    jenis: "SEPEDA MOTOR",
    jatuhTempoStnk: "2024-06-04",
    jatuhTempoPajak: "2024-06-04",
    njkb: 12_600_000,
    njub: 0,
    bobot: 1,
    isiSilinder: 150,
    warnaPlat: "putih",
    originUpt: "Kab. Kupang",
    syncedAt: null,
    ubahBentuk: null,
    source: "senacode",
    njkbStatus: "matched",
  })
  const serialized = JSON.stringify(result)
  for (const secret of ["RAHASIA", "081234567890", "MH3RANGKA", "MESIN12345", "YAMAHA", "PRIBADI", "kode_tipe"]) {
    assert.equal(serialized.includes(secret), false, secret)
  }
  pass("Data ditemukan dipetakan lengkap; alamat, telepon, rangka, mesin tidak diteruskan")
}

{
  assert.deepEqual(mapSenacodeResponseToVehicleData(SENACODE_NOT_FOUND, "DH2565LB"), {
    status: "not_found",
    message: "Data kendaraan tidak ditemukan.",
  })
  assert.equal(mapSenacodeResponseToVehicleData({ status: "success", data: null }, "DH2565LB").status, "not_found")

  const wrapped = mapSenacodeResponseToVehicleData(
    { status: "success", count: 1, data: [senacodeFound().data] },
    "DH2565LB",
  )
  assert.equal(wrapped.status, "found")
  pass("data [] → not_found; data array berisi satu kendaraan tetap diterima")
}

{
  const two = senacodeFound().data
  expectError(mapSenacodeResponseToVehicleData({ status: "success", count: 2, data: [two, two] }, "DH2565LB"), "SENACODE_INVALID_PAYLOAD")
  expectError(mapSenacodeResponseToVehicleData({ status: "success", count: 2, data: two }, "DH2565LB"), "SENACODE_INVALID_PAYLOAD")
  expectError(mapSenacodeResponseToVehicleData({ status: "success", count: 1, data: [] }, "DH2565LB"), "SENACODE_INVALID_PAYLOAD")
  expectError(mapSenacodeResponseToVehicleData({ status: "success", count: "1", data: two }, "DH2565LB"), "SENACODE_INVALID_PAYLOAD")
  pass("Lebih dari satu kendaraan atau jumlah tidak cocok → error, tidak memilih salah satu")
}

{
  const mismatch = expectError(mapSenacodeResponseToVehicleData(senacodeFound("DH1111AA"), "DH2565LB"), "SENACODE_INVALID_PAYLOAD")
  assert.equal(mismatch.httpStatus, 502)
  assert.equal(JSON.stringify(mismatch).includes("DH1111AA"), false)
  expectError(mapSenacodeResponseToVehicleData(senacodeFound("", {}), "DH2565LB"), "SENACODE_INVALID_PAYLOAD")
  pass("no_polisi berbeda dari Nopol yang dicari → 502 tanpa data kendaraan lain")
}

{
  for (const payload of [null, [], "teks", { status: "error", data: senacodeFound().data }, { data: senacodeFound().data }]) {
    expectError(mapSenacodeResponseToVehicleData(payload, "DH2565LB"), "SENACODE_INVALID_PAYLOAD")
  }
  expectError(mapSenacodeResponseToVehicleData({ status: "success", count: 1, data: ["bukan objek"] }, "DH2565LB"), "SENACODE_INVALID_PAYLOAD")
  expectError(mapSenacodeResponseToVehicleData(senacodeFound("DH2565LB", { njkb_detail: "rusak" }), "DH2565LB"), "SENACODE_INVALID_PAYLOAD")
  pass("Status bukan success, root/data bukan objek → SENACODE_INVALID_PAYLOAD")
}

{
  expectError(mapSenacodeResponseToVehicleData(senacodeFound("DH2565LB", { njkb: "12,700,000" }), "DH2565LB"), "SENACODE_INVALID_PAYLOAD")
  expectError(mapSenacodeResponseToVehicleData(senacodeFound("DH2565LB", { njkb_raw: -5 }), "DH2565LB"), "SENACODE_INVALID_PAYLOAD")
  expectError(mapSenacodeResponseToVehicleData(senacodeFound("DH2565LB", { njkb_detail: { bobot: "0.000" } }), "DH2565LB"), "SENACODE_INVALID_PAYLOAD")
  pass("NJKB tidak cocok/negatif dan bobot rusak → fail closed (502)")
}

{
  const noBobot = mapSenacodeResponseToVehicleData(
    senacodeFound("DH2565LB", { jenis: "Pick Up", njkb_detail: {} }),
    "DH2565LB",
  )
  assert.equal(noBobot.status, "found")
  if (noBobot.status === "found") assert.equal(noBobot.data.bobot, 1.085)

  expectError(
    mapSenacodeResponseToVehicleData(senacodeFound("DH2565LB", { jenis: "BUS", njkb_detail: null }), "DH2565LB"),
    "SENACODE_INVALID_PAYLOAD",
  )

  const manual = mapSenacodeResponseToVehicleData(
    senacodeFound("DH2565LB", { jenis: "BUS", njkb: null, njkb_raw: null, njkb_detail: null }),
    "DH2565LB",
  )
  assert.equal(manual.status, "found")
  if (manual.status === "found") {
    assert.equal(manual.data.njkb, 0)
    assert.equal(manual.data.bobot, 1)
    assert.equal(manual.data.njkbStatus, "not_found")
  }
  pass("Tanpa bobot: tabel bobot per jenis; NJKB kosong → isi manual (njkbStatus not_found)")
}

{
  const ubah = mapSenacodeResponseToVehicleData(
    senacodeFound("DH2565LB", { kode_rubah_bentuk: "07", rubah_bentuk: "PICK UP KE BOX" }),
    "DH2565LB",
  )
  assert.equal(ubah.status, "found")
  if (ubah.status === "found") {
    assert.equal(ubah.data.ubahBentuk, "PICK UP KE BOX")
    assert.equal(ubah.data.njub, 0)
  }
  const tanpaData = mapSenacodeResponseToVehicleData(
    senacodeFound("DH2565LB", { jatuh_tempo: "-", jatuh_tempo_stnk: "", cc: "abc", warna_plat: "HIJAU", uptd_asal: "<b>" }),
    "DH2565LB",
  )
  assert.equal(tanpaData.status, "found")
  if (tanpaData.status === "found") {
    assert.equal(tanpaData.data.jatuhTempoPajak, null)
    assert.equal(tanpaData.data.jatuhTempoStnk, null)
    assert.equal(tanpaData.data.isiSilinder, null)
    assert.equal(tanpaData.data.warnaPlat, null)
    assert.equal(tanpaData.data.originUpt, null)
  }
  const kuning = mapSenacodeResponseToVehicleData(
    senacodeFound("DH2565LB", { warna_plat: "KUNING" }),
    "DH2565LB",
  )
  assert.equal(kuning.status === "found" && kuning.data.warnaPlat, "kuning")
  pass("Ubah bentuk diteruskan (NJUB tetap 0); field tampilan rusak → null tanpa menggagalkan lookup")
}

// ---------------------------------------------------------------------------
// 3. Adapter HTTP Senacode
// ---------------------------------------------------------------------------
{
  const requests: Array<{ url: string; init: RequestInit }> = []
  const source = new SenacodeVehicleDataSource({
    apiKey: `  ${KUNCI_UJI}  `,
    customFetch: async (url, init) => {
      requests.push({ url: String(url), init: init ?? {} })
      return jsonResponse(senacodeFound())
    },
  })
  const result = await source.lookup("dh-2565 lb")
  assert.equal(result.status, "found")
  assert.equal(requests.length, 1)
  const [{ url, init }] = requests
  assert.equal(url, SENACODE_DEFAULT_URL)
  assert.equal(init.method, "POST")
  assert.equal(init.redirect, "manual")
  assert.deepEqual(JSON.parse(String(init.body)), { nopol: "DH2565LB" })
  const headers = init.headers as Record<string, string>
  assert.equal(headers["X-Api-Key"], KUNCI_UJI)
  assert.equal(headers["Content-Type"], "application/json")
  assert.equal(headers.Accept, "application/json")
  assert.ok(init.signal instanceof AbortSignal)
  pass("POST ke URL default dengan X-Api-Key, body { nopol } ternormalisasi, redirect manual")
}

{
  let calls = 0
  const fetchSpy: typeof fetch = async () => {
    calls++
    return jsonResponse(senacodeFound())
  }
  for (const config of [
    { customFetch: fetchSpy },
    { apiKey: "   ", customFetch: fetchSpy },
    { apiKey: KUNCI_UJI, url: "http://api.senacode.my.id/kendaraan/", customFetch: fetchSpy },
    { apiKey: KUNCI_UJI, url: "https://user:pass@api.senacode.my.id/kendaraan/", customFetch: fetchSpy },
  ]) {
    const result = expectError(await new SenacodeVehicleDataSource(config).lookup("DH2565LB"), "SENACODE_CONFIG_ERROR")
    assert.equal(result.httpStatus, 500)
  }
  const invalid = await new SenacodeVehicleDataSource({ apiKey: KUNCI_UJI, customFetch: fetchSpy }).lookup("DH")
  assert.equal(invalid.status, "error")
  assert.equal(calls, 0)
  pass("Kunci kosong, URL bukan HTTPS/ber-credential, Nopol invalid → tanpa request")
}

{
  const customUrl = "http://localhost:9000/kendaraan/"
  let seenUrl = ""
  await new SenacodeVehicleDataSource({
    apiKey: KUNCI_UJI,
    url: customUrl,
    customFetch: async (url) => {
      seenUrl = String(url)
      return jsonResponse(SENACODE_NOT_FOUND, 404)
    },
  }).lookup("DH2565LB")
  assert.equal(seenUrl, customUrl)
  pass("SENACODE_API_URL kustom (termasuk loopback HTTP) dipakai apa adanya")
}

async function lookupWith(response: Response | (() => Promise<Response>), timeoutMs?: number) {
  return new SenacodeVehicleDataSource({
    apiKey: KUNCI_UJI,
    timeoutMs,
    customFetch: typeof response === "function" ? response : async () => response,
  }).lookup("DH2565LB")
}

{
  assert.equal((await lookupWith(jsonResponse(SENACODE_NOT_FOUND, 404))).status, "not_found")
  assert.equal(
    (await lookupWith(jsonResponse({ status: "error", code: 400, message: "Format nomor polisi tidak valid." }, 400))).status,
    "not_found",
  )
  assert.equal((await lookupWith(jsonResponse(SENACODE_NOT_FOUND, 200))).status, "not_found")
  pass("HTTP 404, HTTP 400 (format tidak dikenali Senacode), dan data [] → not_found")
}

{
  for (const status of [401, 403]) {
    const result = expectError(
      await lookupWith(jsonResponse({ status: "error", message: `Akses ditolak ${KUNCI_UJI}` }, status)),
      "SENACODE_AUTH_ERROR",
    )
    assert.equal(result.httpStatus, 502)
    assert.equal(result.upstreamStatus, status)
    assert.equal(JSON.stringify(result).includes(KUNCI_UJI), false)
  }
  pass("HTTP 401/403 → SENACODE_AUTH_ERROR (502), teks upstream & kunci tidak diteruskan")
}

{
  const reset = expectError(
    await lookupWith(jsonResponse({}, 429, { "x-ratelimit-reset": "41" })),
    "SENACODE_UPSTREAM_HTTP_ERROR",
  )
  assert.equal(reset.upstreamStatus, 429)
  assert.match(reset.message ?? "", /41 detik/)
  const retryAfter = expectError(
    await lookupWith(jsonResponse({}, 429, { "retry-after": "12", "x-ratelimit-reset": "41" })),
    "SENACODE_UPSTREAM_HTTP_ERROR",
  )
  assert.match(retryAfter.message ?? "", /12 detik/)
  const epoch = expectError(
    await lookupWith(jsonResponse({}, 429, { "x-ratelimit-reset": "1766563200" })),
    "SENACODE_UPSTREAM_HTTP_ERROR",
  )
  assert.match(epoch.message ?? "", /beberapa saat lagi/)
  pass("HTTP 429 → pesan tunggu dari Retry-After / x-ratelimit-reset (epoch diabaikan)")
}

{
  let calls = 0
  const result = expectError(
    await lookupWith(async () => {
      calls++
      return new Response("bad gateway", { status: 502 })
    }),
    "SENACODE_UPSTREAM_HTTP_ERROR",
  )
  assert.equal(calls, 1)
  assert.equal(result.httpStatus, 502)
  assert.equal(expectError(await lookupWith(new Response("", { status: 503 })), "SENACODE_UPSTREAM_HTTP_ERROR").httpStatus, 503)
  assert.equal(expectError(await lookupWith(new Response("", { status: 504 })), "SENACODE_UPSTREAM_HTTP_ERROR").httpStatus, 504)
  const redirect = expectError(
    await lookupWith(new Response(null, { status: 302, headers: { Location: "https://lain.example/" } })),
    "SENACODE_UPSTREAM_HTTP_ERROR",
  )
  assert.equal(redirect.upstreamStatus, 302)
  pass("HTTP 5xx & 3xx → error tanpa retry (kuota 30/menit), redirect tidak diikuti")
}

{
  expectError(await lookupWith(new Response("<html>", { status: 200, headers: { "Content-Type": "text/html" } })), "SENACODE_INVALID_PAYLOAD")
  expectError(await lookupWith(new Response("{rusak", { status: 200, headers: { "Content-Type": "application/json" } })), "SENACODE_INVALID_PAYLOAD")
  pass("Body bukan JSON / JSON rusak → SENACODE_INVALID_PAYLOAD")
}

{
  const timeout = expectError(
    await new SenacodeVehicleDataSource({
      apiKey: KUNCI_UJI,
      timeoutMs: 30,
      customFetch: (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const error = new Error("aborted")
            error.name = "AbortError"
            reject(error)
          })
        }),
    }).lookup("DH2565LB"),
    "SENACODE_CLIENT_TIMEOUT",
  )
  assert.equal(timeout.httpStatus, 504)
  const network = expectError(
    await lookupWith(async () => {
      throw new TypeError(`fetch failed ${KUNCI_UJI}`)
    }),
    "SENACODE_NETWORK_ERROR",
  )
  assert.equal(JSON.stringify(network).includes(KUNCI_UJI), false)
  pass("Timeout client → SENACODE_CLIENT_TIMEOUT (504); error jaringan tanpa detail mentah")
}

// ---------------------------------------------------------------------------
// 4. lookupWithFallback: Data Potensi utama, Senacode hanya bila not_found
// ---------------------------------------------------------------------------
function fakeSource(name: VehicleDataSource["name"], result: VehicleLookupResult) {
  const calls: string[] = []
  const source: VehicleDataSource = {
    name,
    async lookup(nopol) {
      calls.push(nopol)
      return result
    },
  }
  return { source, calls }
}

const FOUND_API: VehicleLookupResult = {
  status: "found",
  source: "api",
  data: { nopol: "DH2565LB", nama: null, jenis: null, jatuhTempoStnk: null, jatuhTempoPajak: null, njkb: 1, njub: 0, bobot: 1, source: "api" },
}
const FOUND_SENACODE: VehicleLookupResult = { ...FOUND_API, source: "senacode", data: { ...FOUND_API.data, source: "senacode" } }
const NOT_FOUND: VehicleLookupResult = { status: "not_found", message: "Data kendaraan tidak ditemukan." }

{
  const primary = fakeSource("api", FOUND_API)
  const fallback = fakeSource("senacode", FOUND_SENACODE)
  const { result, fallback: outcome } = await lookupWithFallback(primary.source, fallback.source, "DH2565LB")
  assert.equal(result, FOUND_API)
  assert.equal(outcome, "skipped")
  assert.equal(fallback.calls.length, 0)
  pass("Data Potensi menemukan data → Senacode tidak dipanggil")
}

{
  for (const primaryError of [
    { status: "error", error: "timeout", message: "timeout", code: "NJKB_CLIENT_TIMEOUT", httpStatus: 504 },
    { status: "error", error: "wilayah", message: "wilayah", code: "NJKB_REGION_NOT_ALLOWED", httpStatus: 403 },
  ] as VehicleLookupResult[]) {
    const fallback = fakeSource("senacode", FOUND_SENACODE)
    const { result, fallback: outcome } = await lookupWithFallback(fakeSource("api", primaryError).source, fallback.source, "DH2565LB")
    assert.equal(result, primaryError)
    assert.equal(outcome, "skipped")
    assert.equal(fallback.calls.length, 0)
  }
  pass("Error Data Potensi (timeout, region_not_allowed) → dikembalikan tanpa cadangan")
}

{
  const primary = fakeSource("api", NOT_FOUND)
  assert.deepEqual(await lookupWithFallback(primary.source, null, "DH2565LB"), { result: NOT_FOUND, fallback: "unconfigured" })

  const fallback = fakeSource("senacode", FOUND_SENACODE)
  const found = await lookupWithFallback(primary.source, fallback.source, "DH2565LB")
  assert.equal(found.result, FOUND_SENACODE)
  assert.equal(found.fallback, "found")
  assert.deepEqual(fallback.calls, ["DH2565LB"])

  const empty = await lookupWithFallback(primary.source, fakeSource("senacode", { status: "not_found" }).source, "DH2565LB")
  assert.equal(empty.result, NOT_FOUND)
  assert.equal(empty.fallback, "not_found")
  pass("Data Potensi not_found → Senacode; cadangan kosong/tidak terpasang → not_found Data Potensi")
}

{
  const fallbackError: VehicleLookupResult = {
    status: "error",
    error: "API Senacode tidak merespons dalam 10 detik.",
    message: "API Senacode tidak merespons dalam 10 detik.",
    code: "SENACODE_CLIENT_TIMEOUT",
    httpStatus: 504,
  }
  const { result, fallback } = await lookupWithFallback(
    fakeSource("api", NOT_FOUND).source,
    fakeSource("senacode", fallbackError).source,
    "DH2565LB",
  )
  assert.equal(fallback, "error")
  const error = expectError(result, "SENACODE_CLIENT_TIMEOUT")
  assert.equal(error.httpStatus, 504)
  assert.equal(
    error.message,
    "Nopol tidak ada di Data Potensi, dan sumber cadangan gagal: API Senacode tidak merespons dalam 10 detik. Coba lagi atau lengkapi data secara manual.",
  )
  assert.equal(error.error, error.message)
  pass("Data Potensi not_found + Senacode error → error dengan penjelasan, bukan 'tidak ditemukan'")
}

console.log("\nSemua Senacode tests: PASS ✓\n")
