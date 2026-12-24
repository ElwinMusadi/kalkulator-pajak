-- Migration 0006: langganan bulanan (Rp25.000 lewat QRIS Midtrans).
--
-- - user_subscriptions: satu baris = user dipilih Admin untuk wajib langganan.
--   Baris dihapus saat kewajiban dicabut dan ikut terhapus bersama user.
-- - subscription_payments: riwayat tagihan QRIS dan pelunasan manual. Tanpa FK
--   dan menyimpan salinan username agar catatan uang tetap ada setelah user
--   dihapus.
-- - Tanggal ditulis 'YYYY-MM-DD' menurut WITA. Masa aktif user berakhir pada
--   ends_on terbesar dari pembayarannya yang lunas; aturannya ada di
--   src/lib/billing-period.ts.
-- - Idempoten (IF NOT EXISTS). Tabel lain tidak disentuh.
--
-- DEPLOY: kode langganan tidak membaca tabel ini selama SUBSCRIPTION_START_DATE
-- belum dipasang. Apply migration ini ke D1 production SEBELUM memasangnya.

CREATE TABLE IF NOT EXISTS user_subscriptions (
  user_id    TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  first_due  TEXT NOT NULL,                                      -- terkunci mulai tanggal ini bila belum membayar
  created_at TEXT NOT NULL,
  created_by TEXT                                                -- Admin yang memilih
);

CREATE TABLE IF NOT EXISTS subscription_payments (
  id                TEXT    PRIMARY KEY NOT NULL,                -- UUID v4
  order_id          TEXT    NOT NULL UNIQUE,                     -- order_id di Midtrans
  user_id           TEXT    NOT NULL,
  username          TEXT    NOT NULL,
  amount            INTEGER NOT NULL CHECK (amount > 0),         -- rupiah
  method            TEXT    NOT NULL CHECK (method IN ('qris', 'manual')),
  status            TEXT    NOT NULL CHECK (status IN ('pending', 'paid', 'expired')),
  sandbox           INTEGER NOT NULL DEFAULT 0 CHECK (sandbox IN (0, 1)),
  starts_on         TEXT,                                        -- masa aktif yang dibeli; diisi saat lunas
  ends_on           TEXT,                                        -- hari terakhir, termasuk hari itu
  qr_string         TEXT,                                        -- isi QRIS, dipakai ulang selama berlaku
  expires_at        TEXT,
  checked_at        TEXT,                                        -- cek status terakhir ke Midtrans
  created_at        TEXT    NOT NULL,
  paid_at           TEXT,
  confirmed_by      TEXT,                                        -- Admin yang menandai lunas manual
  confirmed_by_name TEXT,
  CHECK (status <> 'paid' OR (starts_on IS NOT NULL AND ends_on >= starts_on AND paid_at IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_subscription_payments_user
  ON subscription_payments(user_id, created_at);
