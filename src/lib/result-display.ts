/**
 * src/lib/result-display.ts
 *
 * Teks dan susunan rincian hasil penetapan. Dipakai web dan, lewat server,
 * aplikasi Android, supaya kalimat yang bergantung pada Pergub hanya ada di sini.
 */

import { differenceInCalendarDays, format } from "date-fns"
import { id as idLocale } from "date-fns/locale"
import { formatPersen, formatRupiah } from "./format.ts"
import { getPergub } from "./pergub.ts"
import {
  BIAYA_LAYANAN_KEYS,
  BIAYA_LAYANAN_LABEL,
  WARNA_PLAT_LABEL,
  type TaxCalculationResult,
  type TaxCalculatorInput,
} from "../types/tax.ts"

export type ComponentKey = "pkb" | "opsen" | "swdkllj" | "biaya" | "layanan";

export interface DetailRowData {
  label: string;
  value: number;
  waived?: boolean;
}

export interface ComponentTile {
  key: ComponentKey;
  label: string;
  hint: string;
  amount: number;
  rows: DetailRowData[];
}

/** Label PKB berjalan; persen dibulatkan agar galat float tidak tampil. */
function pkbBerjalanLabel(result: TaxCalculationResult): string {
  const total = Math.round(result.pkbDiscount * 100);
  const online = Math.round(result.diskonPaymentOnline * 100);
  if (total === 0) return "PKB berjalan";
  if (online === 0) return `PKB berjalan · diskon ${total}%`;
  const bayarAwal = total - online;
  return bayarAwal > 0
    ? `PKB berjalan · diskon ${bayarAwal}% + online ${online}%`
    : `PKB berjalan · diskon online ${online}%`;
}

/** Menyusun tile komponen dari hasil kalkulasi — angka identik dengan rumus. */
export function buildTiles(result: TaxCalculationResult): ComponentTile[] {
  // Pergub 64: pokok PKB tunggakan dihapus 100% → tampil sebagai baris Rp0.
  const tunggakanDihapus = result.diskonTunggakan >= 1;
  const tiles: ComponentTile[] = [
    {
      key: "pkb",
      label: "PKB",
      hint: "Pajak Kendaraan Bermotor",
      amount:
        result.pkbBerjalan +
        result.pkbTunggakanPra2025 +
        result.pkbTunggakanPost2025,
      rows: [
        {
          label: pkbBerjalanLabel(result),
          value: result.pkbBerjalan,
        },
        ...(tunggakanDihapus && result.tahunTunggakan > 0
          ? [
              {
                label: `Tunggakan PKB · ${result.tahunTunggakan} tahun · dihapus 100%`,
                value: 0,
                waived: true,
              },
            ]
          : []),
        ...(result.pkbTunggakanPost2025 > 0
          ? [
              {
                label: `Tunggakan ≥ 5 Jan 2025 · ${result.tahunTunggakanPost} tahun`,
                value: result.pkbTunggakanPost2025,
              },
            ]
          : []),
        ...(result.pkbTunggakanPra2025 > 0
          ? [
              {
                label: `Tunggakan < 5 Jan 2025 · ${result.tahunTunggakanPra} tahun`,
                value: result.pkbTunggakanPra2025,
              },
            ]
          : []),
        {
          label: "Denda PKB · dibebaskan 100%",
          value: result.dendaPkb,
          waived: true,
        },
      ],
    },
    {
      key: "opsen",
      label: "Opsen PKB",
      hint: "Opsen Pajak Kabupaten/Kota",
      amount: result.opsenBerjalan + result.opsenTunggakan,
      rows: [
        { label: "Opsen berjalan", value: result.opsenBerjalan },
        ...(result.opsenTunggakan > 0
          ? [
              {
                label: `Opsen tunggakan · ${result.tahunTunggakanPost} tahun`,
                value: result.opsenTunggakan,
              },
            ]
          : []),
        ...(tunggakanDihapus && result.tahunTunggakanPost > 0
          ? [
              {
                label: `Opsen tunggakan · ${result.tahunTunggakanPost} tahun · dihapus 100%`,
                value: 0,
                waived: true,
              },
            ]
          : []),
        {
          label: "Denda Opsen · dibebaskan 100%",
          value: result.dendaOpsen,
          waived: true,
        },
      ],
    },
    {
      key: "swdkllj",
      label: "SWDKLLJ",
      hint: `Jasa Raharja · Golongan ${result.golonganSwdkllj}`,
      amount:
        result.swdklljBerjalan +
        result.swdklljTunggakan +
        result.dendaSwdkllj,
      rows: [
        {
          label: `SWDKLLJ berjalan · Gol. ${result.golonganSwdkllj}`,
          value: result.swdklljBerjalan,
        },
        ...(result.swdklljTunggakan > 0
          ? [
              {
                label: `SWDKLLJ tunggakan · ${result.tahunTunggakan} tahun`,
                value: result.swdklljTunggakan,
              },
            ]
          : []),
        ...(result.dendaSwdkllj > 0
          ? [
              {
                label: result.dendaSwdklljTunggakanDihapus
                  ? `Denda SWDKLLJ berjalan · ${result.bulanTerlambat} bulan`
                  : `Denda SWDKLLJ · ${result.bulanTerlambat} bulan`,
                value: result.dendaSwdkllj,
              },
            ]
          : []),
        ...(result.dendaSwdklljTunggakanDihapus
          ? [
              {
                label: "Denda SWDKLLJ tunggakan · dihapus",
                value: 0,
                waived: true,
              },
            ]
          : []),
      ],
    },
  ];

  if (
    result.biayaStnk > 0 ||
    result.biayaTnkb > 0 ||
    result.biayaTembakRu > 0
  ) {
    tiles.push({
      key: "biaya",
      label: "STNK & TNKB",
      hint: "PNBP Penerbitan",
      amount: result.biayaStnk + result.biayaTnkb + result.biayaTembakRu,
      rows: [
        ...(result.biayaStnk > 0
          ? [{ label: "PNBP STNK", value: result.biayaStnk }]
          : []),
        ...(result.biayaTnkb > 0
          ? [{ label: "PNBP TNKB", value: result.biayaTnkb }]
          : []),
        ...(result.biayaTembakRu > 0
          ? [{ label: "Tembak RU/STNK", value: result.biayaTembakRu }]
          : []),
      ],
    });
  }

  // Biaya BBN & Mutasi (tahap 5): hanya tampil bila ada nominal yang diisi;
  // rinciannya memuat biaya bernilai > 0 saja.
  if (result.totalBiayaLayanan > 0) {
    tiles.push({
      key: "layanan",
      label: "BBN & Mutasi",
      hint: "Biaya Layanan",
      amount: result.totalBiayaLayanan,
      rows: BIAYA_LAYANAN_KEYS.filter((key) => result.biayaLayanan[key] > 0).map(
        (key) => ({
          label: BIAYA_LAYANAN_LABEL[key],
          value: result.biayaLayanan[key],
        }),
      ),
    });
  }

  return tiles;
}

export type NoticeKind = "pajak-aktif" | "stnk-habis" | "plat-kuning"

export interface ResultNotice {
  kind: NoticeKind
  title: string
  /** Bagian di antara dua tanda ** dicetak tebal. */
  paragraphs: string[]
}

/** Keadaan kendaraan yang diberitahukan lewat modal begitu total biayanya muncul. */
export function buildNotices(
  input: TaxCalculatorInput,
  result: TaxCalculationResult,
): ResultNotice[] {
  const tanggal = (date: Date) => format(date, "d MMMM yyyy", { locale: idLocale })
  const notices: ResultNotice[] = []
  if (isPajakAktif(result)) {
    notices.push({
      kind: "pajak-aktif",
      title: "Pajak Kendaraan Ini Masih Aktif",
      paragraphs: [
        `Pajaknya berlaku sampai **${tanggal(input.jatuhTempoPajak)}**, masih **${result.hariMenujuJatuhTempo} hari lagi**.`,
        `Total biaya yang muncul adalah hitungan bila pajaknya dibayar pada **${tanggal(input.tanggalBayar)}**.`,
      ],
    })
  }
  if (differenceInCalendarDays(input.jatuhTempoStnk, input.tanggalBayar) < 0) {
    notices.push({
      kind: "stnk-habis",
      title: "Masa Berlaku STNK Telah Habis",
      paragraphs: [
        `STNK kendaraan ini berakhir pada **${tanggal(input.jatuhTempoStnk)}**.`,
        `STNK dan pelat nomor (TNKB) harus diganti. Biayanya **${formatRupiah(result.biayaStnk + result.biayaTnkb)}** sudah termasuk dalam total biaya.`,
      ],
    })
  }
  if (result.warnaPlat === "kuning") {
    notices.push({
      kind: "plat-kuning",
      title: "Total Biaya Plat Kuning Bersifat Kisaran",
      paragraphs: [
        "Total biaya yang muncul untuk kendaraan plat kuning ini adalah **perkiraan, bukan biaya pasti**.",
        "Kendaraan plat kuning harus melalui proses **Penetapan Jasa Raharja (JR) di Loket SAMSAT**.",
      ],
    })
  }
  return notices
}

/**
 * Jatuh tempo pajak masih > 90 hari lagi dan tanpa tunggakan. Biaya tetap
 * ditampilkan; hanya keterangan statusnya yang berubah.
 */
function isPajakAktif(result: TaxCalculationResult): boolean {
  return result.tahunTunggakan === 0 && result.hariMenujuJatuhTempo > 90
}

export interface ResultDescription {
  pergubLabel: string
  /** Jatuh tempo masih lebih dari 90 hari lagi dan tanpa tunggakan. */
  isPajakAktif: boolean
  statusLine: string
  /** Hanya plat merah dan kuning, yang tarif PKB-nya khusus. */
  tarifLabel: string | null
  /** Plat kuning: total bukan biaya pasti. */
  isKisaran: boolean
  amnestyLine: string
  onlineLine: string | null
  gempaLine: string | null
  /** Ringkasan teks biasa untuk disalin. */
  copyText: string
}

export function describeResult(result: TaxCalculationResult): ResultDescription {
  const pokokPkb =
    result.pkbBerjalan +
    result.pkbTunggakanPra2025 +
    result.pkbTunggakanPost2025;
  const pokokOpsen = result.opsenBerjalan + result.opsenTunggakan;
  const swdkllj =
    result.swdklljBerjalan + result.swdklljTunggakan + result.dendaSwdkllj;
  const pnbp = result.biayaStnk + result.biayaTnkb;
  // Informasi tarif hanya ditampilkan untuk plat merah dan kuning (tarif khusus
  // 0,5%); plat putih/hitam memakai tarif umum sehingga tidak perlu ditandai.
  const isPlatMerah = result.warnaPlat === "merah";
  // Plat kuning: total hanya kisaran sampai ada Penetapan Jasa Raharja di loket.
  const isPlatKuning = result.warnaPlat === "kuning";
  const tarifLabel = formatPersen(result.tarifPkbBerjalan);
  const pajakAktif = isPajakAktif(result);
  const statusLine =
    result.tahunTunggakan > 0
      ? `${result.tahunTunggakan} tahun tunggakan · 1 tahun berjalan`
      : pajakAktif
        ? "Pajak Aktif"
        : "Tidak ada tunggakan · bayar tahun berjalan";
  // Mengikuti pilihan gempa yang benar-benar dipakai perhitungan (termasuk
  // override manual). Diskon 75% hanya berlaku pada pokok tunggakan.
  const gempaPersen = Math.round(result.diskonTunggakan * 100);
  const gempaLine = result.isDomisiliGempa
    ? result.tahunTunggakan > 0
      ? `Wilayah Terdampak Gempa — Diskon Tunggakan ${gempaPersen}%.`
      : `Wilayah Terdampak Gempa — Diskon Tunggakan ${gempaPersen}% berlaku bila ada tunggakan.`
    : null;
  const pergub = getPergub(result.pergub);
  // Pergub 64: pokok PKB (dan Opsen) tunggakan dihapus 100%.
  const tunggakanDihapus = result.diskonTunggakan >= 1;
  const amnestyLine = tunggakanDihapus
    ? "Denda PKB dan Opsen dibebaskan 100%; pokok PKB tunggakan dihapus 100%. SWDKLLJ berjalan dan pokok SWDKLLJ tunggakan tetap diperhitungkan."
    : "Denda PKB dan Opsen dibebaskan 100%; pokok pajak dan SWDKLLJ tetap diperhitungkan.";
  const onlineLine = result.isBayarOnline
    ? `Bayar via Payment Online — diskon PKB berjalan ${Math.round(result.diskonPaymentOnline * 100)}%.`
    : null;

  const copyText = [
    "RINGKASAN PENETAPAN PAJAK KENDARAAN",
    `Dasar: ${pergub.label}`,
    result.isUjiCoba
      ? "UJI COBA: Pergub ini sudah berakhir, jangan dipakai untuk penetapan."
      : null,
    isPlatMerah || isPlatKuning
      ? `Plat ${WARNA_PLAT_LABEL[result.warnaPlat]} · Tarif PKB ${tarifLabel}`
      : null,
    `PKB: ${formatRupiah(pokokPkb)}`,
    `Opsen PKB: ${formatRupiah(pokokOpsen)}`,
    `SWDKLLJ (Gol. ${result.golonganSwdkllj}): ${formatRupiah(swdkllj)}`,
    `PNBP: ${formatRupiah(pnbp)}`,
    result.biayaTembakRu > 0
      ? `Biaya tambahan: ${formatRupiah(result.biayaTembakRu)}`
      : null,
    // Biaya BBN & Mutasi: satu baris total diikuti rincian biaya yang terisi.
    ...(result.totalBiayaLayanan > 0
      ? [
          `Biaya BBN & Mutasi: ${formatRupiah(result.totalBiayaLayanan)}`,
          ...BIAYA_LAYANAN_KEYS.filter((key) => result.biayaLayanan[key] > 0).map(
            (key) =>
              `  - ${BIAYA_LAYANAN_LABEL[key]}: ${formatRupiah(result.biayaLayanan[key])}`,
          ),
        ]
      : []),
    `Total bayar${isPlatKuning ? " (kisaran)" : ""}: ${formatRupiah(result.total)}`,
    isPlatKuning
      ? "Plat Kuning: total bersifat kisaran, bukan biaya pasti. Biaya pasti melalui Penetapan Jasa Raharja (JR) di Loket SAMSAT."
      : null,
    "Denda PKB dan Opsen: dibebaskan 100%",
    tunggakanDihapus && result.tahunTunggakan > 0
      ? `PKB tunggakan ${result.tahunTunggakan} tahun: dihapus 100%`
      : null,
    result.dendaSwdklljTunggakanDihapus
      ? "Denda SWDKLLJ tunggakan: dihapus"
      : null,
    onlineLine,
    gempaLine,
  ]
    .filter(Boolean)
    .join("\n");

  return {
    pergubLabel: result.isUjiCoba ? `${pergub.shortLabel} (uji coba)` : pergub.shortLabel,
    isPajakAktif: pajakAktif,
    statusLine,
    tarifLabel: isPlatMerah || isPlatKuning ? tarifLabel : null,
    isKisaran: isPlatKuning,
    amnestyLine,
    onlineLine,
    gempaLine,
    copyText,
  }
}
