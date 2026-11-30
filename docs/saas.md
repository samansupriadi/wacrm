# Menjalankan wacrm sebagai SaaS (Bahasa Indonesia)

Panduan ini menjelaskan fitur SaaS yang ditambahkan di migrasi `061_saas_billing.sql`:
paket langganan, batasan pemakaian, pembayaran Midtrans, panel admin platform,
landing page, halaman harga, branding, dan Bahasa Indonesia.

## Ringkasan arsitektur

- **Satu instalasi untuk banyak pelanggan (tenant).** Setiap orang yang mendaftar
  mendapat _akun_ sendiri (sudah ada sejak migrasi 017). Data antar-akun
  dipisahkan oleh RLS di Postgres.
- **WhatsApp per akun.** Tiap akun menghubungkan nomor WhatsApp Business-nya
  sendiri di _Pengaturan → WhatsApp_. Anda cukup punya **satu Meta App**
  (lihat `docs/multi-waba.md`, Setup A).
- **Paket & batasan** disimpan di tabel `plans`. Langganan tiap akun ada di
  `account_subscriptions`, dan pembayaran di `billing_invoices`.
- **Batasan ditegakkan di database** (trigger), jadi tidak bisa dilewati dari
  browser:
  - jumlah kontak (`max_contacts`)
  - broadcast per bulan (`max_broadcasts_per_month`)
  - anggota tim (`max_members`), dicek saat undangan dibuat dan saat diterima
  - fitur AI (`ai_enabled`) dan REST API publik (`api_enabled`), dicek di API
- **Pesan masuk dari pelanggan tidak pernah diblokir.** Kontak baru dari webhook
  WhatsApp tetap dibuat walaupun kuota kontak penuh.
- **Trial otomatis.** Akun baru mendapat trial paket Pro selama 14 hari. Setelah
  trial habis, akun otomatis turun ke batasan paket Free (data tidak dihapus).
- **Akun ditangguhkan** (status `suspended`) hanya bisa melihat layar
  "Akun ditangguhkan". Pesan masuk tetap disimpan, tetapi tidak ada yang
  terkirim: inbox, broadcast, flow, automation, dan balasan AI berhenti
  sampai akun dipulihkan.

## Langkah setup

### 1. Jalankan migrasi database

Jalankan semua file di `supabase/migrations/` secara berurutan (termasuk
`061_saas_billing.sql`) di Supabase SQL Editor, atau dengan
`supabase db push`. Migrasi ini idempoten, jadi aman dijalankan ulang.

Akun yang sudah ada sebelum migrasi otomatis mendapat trial.

### 2. Atur environment variable

Selain variabel wajib di `.env.local.example`, tambahkan:

| Variabel                    | Contoh                    | Keterangan                                                         |
| --------------------------- | ------------------------- | ------------------------------------------------------------------ |
| `NEXT_PUBLIC_APP_LOCALE`    | `id`                      | Bahasa antarmuka. `id` = Bahasa Indonesia                          |
| `NEXT_PUBLIC_APP_NAME`      | `KontakKu`                | Nama brand Anda (menggantikan "wacrm" di UI)                       |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | `halo@kontakku.id`        | Email dukungan di footer landing page                              |
| `NEXT_PUBLIC_SITE_URL`      | `https://app.kontakku.id` | URL publik aplikasi (dipakai untuk redirect pembayaran)            |
| `PLATFORM_ADMIN_EMAILS`     | `anda@kontakku.id`        | Email pengelola SaaS (boleh lebih dari satu, pisahkan dengan koma) |
| `MIDTRANS_SERVER_KEY`       | `SB-Mid-server-…`         | Server key Midtrans                                                |
| `MIDTRANS_IS_PRODUCTION`    | `false`                   | Isi `true` untuk pembayaran sungguhan                              |

Variabel `NEXT_PUBLIC_*` dimasukkan saat build, jadi **build ulang** setelah
mengubahnya.

### 3. Konfigurasi Midtrans

1. Daftar di [midtrans.com](https://midtrans.com) dan buka Dashboard.
2. **Settings → Access Keys**: salin _Server Key_ ke `MIDTRANS_SERVER_KEY`.
   Pakai key Sandbox (`SB-Mid-server-…`) dulu untuk uji coba.
3. **Settings → Payment → Notification URL**: isi
   `https://<domain-anda>/api/billing/midtrans/notification`.
4. Untuk production, ganti ke key Production dan set
   `MIDTRANS_IS_PRODUCTION=true`.

Alur pembayaran:

1. Pelanggan membuka _Pengaturan → Paket & tagihan_, memilih paket dan periode
   (1, 3, 6, atau 12 bulan; tahunan = bayar 10 bulan).
2. Pelanggan diarahkan ke halaman pembayaran Midtrans (QRIS, VA bank, e-wallet,
   kartu).
3. Midtrans mengirim notifikasi ke server Anda. Server memverifikasi signature,
   mengecek ulang status ke API Midtrans, mencocokkan nominal, lalu
   memperpanjang langganan secara otomatis.

Kalau membayar lebih awal untuk paket yang sama, masa aktif ditambahkan dari
tanggal berakhir yang lama, jadi tidak ada hari yang hilang.

### 4. Jadikan diri Anda admin platform

1. Daftar akun di aplikasi dengan email yang ada di `PLATFORM_ADMIN_EMAILS`.
2. **Konfirmasi email tersebut.** Admin platform wajib punya email yang sudah
   terkonfirmasi.
3. Menu **Admin platform** muncul di sidebar. Dari sana Anda bisa:
   - melihat semua akun pelanggan, pemakaian, MRR, dan pendapatan bulan ini
   - mengubah paket atau status akun, misalnya untuk pembayaran manual lewat
     transfer bank, memperpanjang trial, atau menangguhkan akun
   - mengubah harga dan batasan setiap paket

Daftarkan email admin Anda **sebelum** membuka pendaftaran untuk umum.

### 5. Atur trial (opsional)

Pengaturan trial ada di tabel `billing_settings`:

```sql
-- Trial paket Starter selama 7 hari
UPDATE billing_settings SET trial_plan_id = 'starter', trial_days = 7;

-- Tanpa trial: akun baru langsung di paket Free
UPDATE billing_settings SET trial_days = 0;
```

### 6. Ubah paket

Paket bisa diubah lewat panel admin, atau dengan SQL:

```sql
UPDATE plans SET price_monthly_idr = 199000, max_contacts = 10000 WHERE id = 'starter';

-- Paket khusus (tidak tampil di halaman harga, hanya bisa diberikan admin)
INSERT INTO plans (id, name, price_monthly_idr, max_members, max_contacts,
                   max_broadcasts_per_month, ai_enabled, api_enabled, is_public, sort_order)
VALUES ('enterprise', 'Enterprise', 0, NULL, NULL, NULL, TRUE, TRUE, FALSE, 9);
```

Batasan berisi `NULL` berarti tanpa batas. Paket dengan ID `free` wajib ada,
karena itu paket cadangan saat langganan berakhir.

## Halaman publik

- `/`: landing page untuk pengunjung yang belum login (yang sudah login langsung
  diarahkan ke dashboard).
- `/pricing`: halaman harga, diambil langsung dari tabel `plans`.

## Hubungkan WhatsApp sekali klik (Meta Embedded Signup)

Dengan fitur ini pelanggan cukup klik **Hubungkan WhatsApp** di
_Pengaturan → WhatsApp_, login Facebook, lalu memilih atau membuat akun
WhatsApp Business dan nomornya. Token, subscribe webhook, dan registrasi
nomor diurus otomatis. Form manual tetap tersedia sebagai cadangan.

Syarat di sisi Meta (dilakukan sekali oleh Anda sebagai pengelola):

1. Meta App bertipe **Business** dengan produk **WhatsApp** dan
   **Facebook Login for Business**.
2. App Anda terdaftar sebagai **Tech Provider** (atau Solution Partner) dan
   lolos App Review untuk izin `whatsapp_business_management` dan
   `whatsapp_business_messaging`.
3. Di _Facebook Login for Business → Configurations_, buat konfigurasi
   bertipe **WhatsApp Embedded Signup**, lalu salin **Configuration ID**.
4. Tambahkan domain aplikasi Anda di _Allowed domains_ (Facebook Login for
   Business → Settings) dan _App Domains_ (Settings → Basic).
5. Di _WhatsApp → Configuration_, isi Callback URL
   `https://<domain-anda>/api/whatsapp/webhook` dan Verify Token yang sama
   dengan `META_WEBHOOK_VERIFY_TOKEN`, lalu subscribe field `messages`.

Environment variable:

| Variabel                                     | Keterangan                                                  |
| -------------------------------------------- | ----------------------------------------------------------- |
| `NEXT_PUBLIC_META_APP_ID`                    | App ID Meta                                                 |
| `NEXT_PUBLIC_META_EMBEDDED_SIGNUP_CONFIG_ID` | Configuration ID dari langkah 3                             |
| `META_APP_SECRET`                            | App Secret (entri pertama dipakai untuk menukar kode login) |
| `META_WEBHOOK_VERIFY_TOKEN`                  | Token verifikasi webhook tingkat platform                   |

Tombol hanya muncul jika kedua variabel `NEXT_PUBLIC_*` terisi (build
ulang setelah mengubahnya). Setelah terhubung, aplikasi membuat PIN
verifikasi dua langkah 6 digit untuk nomor tersebut dan menampilkannya sekali
ke admin pelanggan. Minta pelanggan menyimpannya.

## Yang belum termasuk

- **Faktur PDF / e-Faktur pajak.** Riwayat pembayaran tampil di aplikasi, dan
  bukti pembayaran dikirim oleh Midtrans.
- **Refund dan chargeback** tidak memengaruhi langganan secara otomatis.
  Tangani manual lewat panel admin.
