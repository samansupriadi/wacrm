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

> Mau memasang semuanya di server sendiri (Supabase self-hosted, HTTPS
> gratis, cron, backup)? Ikuti [self-host.md](./self-host.md).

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

## Instagram Direct & Facebook Messenger

Pelanggan bisa membalas chat Instagram dan Messenger dari kotak masuk yang
sama dengan WhatsApp. Menu: _Pengaturan → Instagram & Messenger_.

Setup sekali di Meta App (aplikasi yang sama dengan WhatsApp):

1. Tambahkan produk **Messenger** dan **Instagram** (Instagram API with Facebook
   Login).
2. **Webhooks**: untuk objek _Page_ dan _Instagram_, isi Callback URL
   `https://<domain-anda>/api/meta/webhook` dan Verify Token
   `META_WEBHOOK_VERIFY_TOKEN`. Subscribe field `messages` (dan
   `messaging_postbacks` untuk Page).
3. App Review: izin `pages_messaging`, `pages_manage_metadata`,
   `pages_show_list`, `instagram_basic`, `instagram_manage_messages`, dan
   `business_management`.
4. Isi `NEXT_PUBLIC_META_APP_ID` agar tombol **Lanjutkan dengan Facebook**
   muncul. Tanpa itu, pelanggan tetap bisa menempel _Page access token_
   secara manual.

Catatan:

- Instagram harus berupa akun **profesional** (bisnis/kreator) yang terhubung
  ke Page Facebook.
- Aturan 24 jam berlaku: balasan hanya bisa dikirim dalam 24 jam setelah pesan
  terakhir pelanggan. Template dan pesan interaktif WhatsApp tidak tersedia di
  channel ini.
- Broadcast, flow, otomasi, dan auto-reply AI saat ini **khusus WhatsApp**.
  Kontak Instagram/Messenger otomatis dilewati oleh broadcast.

## Posting Sosmed (Facebook Page, Instagram, Telegram)

Menu **Posting Sosmed**: kalender konten untuk menjadwalkan dan
mempublikasikan posting ke Facebook Page, akun Instagram profesional, dan
channel/grup Telegram. Ada tiga tampilan: **Kalender**, **Posting** (riwayat dan
hasil per akun, beserta tautannya), dan **Ide** (draf yang belum dijadwalkan).
Caption bisa ditulis dengan AI memakai key dari menu Agen AI.

Tab lain di menu yang sama:

- **Feed**: posting terbaru di Facebook Page / Instagram yang terhubung
  (termasuk yang tidak dibuat dari aplikasi), dengan tombol **Tarik komentar**.
- **Komentar**: komentar dari posting Facebook/Instagram. Masuk real-time lewat
  webhook Meta, dan posting 30 hari terakhir yang dibuat dari aplikasi juga
  disinkronkan cron kira-kira tiap 15 menit. Bisa dibalas (dengan saran AI),
  disembunyikan, atau ditandai selesai.
- **Balas otomatis**: aturan kata kunci untuk komentar baru: balasan publik
  dan/atau DM pribadi ke orang yang berkomentar (`{name}` = nama depan). Setiap
  komentar dicek sekali. Komentar yang dibuat sebelum aturan ada tidak dibalas.
- **Analitik**: suka, komentar, dibagikan, dan jangkauan per platform serta
  posting teratas (7/30/90 hari).
- **Link bio**: satu halaman publik `https://<domain>/l/<alamat>` berisi tombol
  link dan tombol WhatsApp. Jumlah kunjungan dan klik dihitung.

Setup sekali di Meta App (aplikasi yang sama dengan WhatsApp):

1. Tambahkan use case **Manage everything on your Page** dan **Instagram API
   with Facebook Login**.
2. App Review: izin `pages_show_list`, `pages_read_engagement`,
   `pages_manage_posts`, `instagram_basic`, `instagram_content_publish`, dan
   `business_management`. Untuk Komentar dan Analitik tambahkan
   `pages_read_user_content`, `pages_manage_engagement`, `read_insights`,
   `instagram_manage_comments`, dan `instagram_manage_insights`. Sebelum
   disetujui, izin ini hanya berlaku untuk akun yang punya peran di app
   (admin/developer/tester). Untuk Balas otomatis (DM) dan komentar real-time
   tambahkan juga `pages_manage_metadata`, `pages_messaging`, dan
   `instagram_manage_messages`. Akun yang sudah terhubung sebelum izin baru
   ditambahkan perlu dihubungkan ulang lewat dialog **Akun**.
3. Webhook komentar real-time (callback yang sama, `/api/meta/webhook`):
   di produk **Messenger/Pages** centang field `feed`, dan di produk
   **Instagram** centang field `comments`. Saat Page dihubungkan, aplikasi
   otomatis berlangganan webhook Page tersebut.
4. Pastikan cron berjalan. `scripts/cron.sh` memanggil `/api/social/cron` setiap
   menit untuk menerbitkan posting terjadwal dan menyelesaikan video Instagram.

Telegram tidak butuh App Review. Pelanggan cukup membuat bot lewat
@BotFather, menjadikan bot admin di channel, lalu menempel token dan nama
channel di dialog **Akun**.

Catatan:

- Media diambil dari Pustaka media lewat URL publik. Server Meta/Telegram
  mengunduhnya sendiri, jadi URL storage Supabase harus bisa diakses dari
  internet.
- Instagram hanya menerima foto **JPG**. Video diposting sebagai Reels dan
  diproses Meta beberapa menit (status "Sedang terbit").
- Posting juga bisa dibuat lewat REST API (`GET /api/v1/social/accounts`,
  `GET|POST /api/v1/social/posts`, scope `social:read` / `social:write`).
- **MCP**: `https://<domain>/api/mcp` (Streamable HTTP, header
  `Authorization: Bearer <API key>`). Claude, ChatGPT, atau agent lain bisa
  memakai tool `list_social_accounts`, `list_social_posts`,
  `create_social_post`, `get_social_analytics`, dan `search_contacts`. Tool yang
  tampil mengikuti scope API key.
- TikTok, YouTube, LinkedIn, X, dan Threads belum didukung. Tiap platform butuh
  developer app dan review sendiri.

## Program afiliasi

Setiap akun (pemilik/admin) bisa bergabung di menu **Afiliasi** dan mendapat
link `https://<domain>/signup?ref=KODE`. Pengunjung yang membuka link itu
diingat selama 60 hari. Jika ia mendaftar lalu membayar paket, komisi otomatis
tercatat.

Pengaturan di **Admin platform → Program afiliasi**:

| Pengaturan        | Default   | Arti                                                                                 |
| ----------------- | --------- | ------------------------------------------------------------------------------------ |
| Komisi            | 20%       | dari setiap pembayaran akun yang diajak                                              |
| Bulan berulang    | 12        | komisi untuk pembayaran dalam 12 bulan setelah daftar (0 = hanya pembayaran pertama) |
| Masa tahan        | 14 hari   | komisi baru bisa dicairkan setelahnya (antisipasi refund)                            |
| Minimal pencairan | Rp100.000 |                                                                                      |

Afiliator mengisi rekening bank dan mengajukan pencairan. Anda mentransfer
manual, lalu klik **Tandai sudah ditransfer** (atau **Tolak** untuk
mengembalikan saldonya).

## Pustaka media

Menu **Media**: tim bisa mengunggah foto produk, katalog PDF, video, dan lain-lain
satu kali, lalu memakainya berulang di chat lewat _lampiran → Dari pustaka
media_. File disimpan di bucket `flow-media` milik Supabase (per akun).

## Pengumuman

Di **Admin platform → Pengumuman**, Anda bisa menampilkan banner di dasbor semua
pelanggan (misalnya perubahan harga WhatsApp atau jadwal maintenance), lengkap
dengan jadwal tampil dan tautan.

## Halaman Bantuan

Menu **Bantuan** berisi FAQ dan kontak dukungan. Atur dengan
`NEXT_PUBLIC_SUPPORT_WHATSAPP` (nomor WA support, format `628…`),
`NEXT_PUBLIC_SUPPORT_EMAIL`, dan `NEXT_PUBLIC_DOCS_URL` (opsional). Build ulang
setelah mengubahnya.

## Email pengingat tagihan

Pemilik dan admin akun menerima email:

- **3 hari sebelum** trial atau paket berbayar berakhir, dan
- **saat sudah berakhir** (maksimal 7 hari setelahnya).

Setiap email terkirim sekali per siklus. Kalau langganan diperpanjang, siklus
berikutnya bisa mendapat pengingat lagi.

Setup:

1. Buat akun di [Resend](https://resend.com), verifikasi domain pengirim, lalu
   isi `RESEND_API_KEY` dan `EMAIL_FROM` (misalnya
   `KontakKu <billing@kontakku.id>`).
2. Isi `NEXT_PUBLIC_SITE_URL` supaya tombol di email mengarah ke aplikasi Anda.
3. Jadwalkan pemanggilan `GET /api/billing/cron` **setiap jam** dengan header
   `x-cron-secret: <AUTOMATION_CRON_SECRET>`. Bisa memakai cron-job.org, GitHub
   Actions, atau cron di server Anda.

Endpoint yang sama juga menandai checkout yang tidak dibayar lebih dari 48 jam
sebagai _kedaluwarsa_. Selama email belum dikonfigurasi, pengingat tidak
dikirim dan juga tidak ditandai terkirim, jadi tetap akan dikirim setelah email
diaktifkan (selama masih dalam jangka waktunya).

## Faktur PDF

Setiap pembayaran yang lunas otomatis mendapat nomor faktur berurutan
(`INV-2026-000001`, dan seterusnya). Admin pelanggan bisa mengunduh fakturnya di
_Pengaturan → Paket & tagihan → Riwayat pembayaran → Unduh PDF_.

Data penjual di faktur diambil dari environment variable:

| Variabel                  | Contoh                                                                   |
| ------------------------- | ------------------------------------------------------------------------ |
| `BILLING_COMPANY_NAME`    | `PT Contoh Teknologi Indonesia` (default: nama brand)                    |
| `BILLING_COMPANY_ADDRESS` | `Jl. Sudirman No. 1\|Jakarta Selatan 12190` (pisahkan baris dengan `\|`) |
| `BILLING_COMPANY_TAX_ID`  | NPWP, dicetak jika diisi                                                 |
| `BILLING_INVOICE_NOTE`    | misalnya `Harga sudah termasuk PPN 11%.`                                 |

Faktur ini adalah bukti pembayaran, **bukan e-Faktur pajak (Coretax/DJP)**.
Jika Anda PKP dan pelanggan meminta Faktur Pajak, terbitkan lewat sistem DJP.

## Syarat & Ketentuan dan Kebijakan Privasi

Halaman publik `/terms` dan `/privacy` tersedia dalam Bahasa Indonesia, atau
bahasa Inggris untuk locale lain. Tautannya muncul di footer dan di form
pendaftaran. Isinya mengacu pada UU PDP No. 27/2022, kebijakan WhatsApp Business,
dan alur pembayaran Midtrans, dan memakai `BILLING_COMPANY_NAME`,
`BILLING_COMPANY_ADDRESS`, `NEXT_PUBLIC_SUPPORT_EMAIL`, serta
`LEGAL_EFFECTIVE_DATE`.

Untuk Meta App Review, isi di _App Settings → Basic_:

- **Privacy Policy URL**: `https://<domain-anda>/privacy`
- **Terms of Service URL**: `https://<domain-anda>/terms`
- **User data deletion** → _Data deletion instructions URL_:
  `https://<domain-anda>/privacy#hapus-data`

> **Penting:** teks ini adalah _template_, bukan nasihat hukum. Minta konsultan
> hukum meninjaunya sebelum dipakai, terutama bagian batasan tanggung jawab,
> refund, dan transfer data ke luar negeri. Isinya bisa diubah di
> `src/components/marketing/legal-content.ts`.

## Yang belum termasuk

- **e-Faktur pajak (Coretax/DJP).** Aplikasi hanya membuat faktur PDF sebagai
  bukti pembayaran.
- **Refund dan chargeback** tidak memengaruhi langganan secara otomatis.
  Tangani manual lewat panel admin.
