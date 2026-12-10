# Catatan proyek — Sinergi CRM

Catatan serah-terima untuk sesi kerja berikutnya (manusia atau Claude Code).
Isinya: apa yang sudah dibangun, bagaimana server berjalan, aturan kerja, dan
pekerjaan yang tertunda. **Tidak ada rahasia di sini** — password, token, dan
isi `.env` tidak pernah ditulis di repo atau di chat.

Terakhir diperbarui: 5 Desember 2026.

## Produk

- **Sinergi CRM**: SaaS CRM WhatsApp berbahasa Indonesia, fork dari template
  wacrm. Repo: `samansupriadi/wacrm`, branch utama `main`.
- Produksi: `https://wa.sinergifoundation.org` (self-hosted).
- Stack: Next.js 16 (App Router, versi dengan breaking changes — baca
  `node_modules/next/dist/docs/` sebelum menulis kode, lihat `AGENTS.md`),
  Supabase self-hosted (Postgres 17, Auth, Storage, Realtime), next-intl,
  Tailwind + shadcn/ui, Vitest.

## Riwayat fitur (semua sudah di `main`)

| PR / commit | Isi                                                                                                                                                                   |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1          | SaaS Indonesia: paket & trial, tagihan, invoice PDF, email pengingat, halaman Syarat & Privasi                                                                        |
| #2          | Self-host gratis: satu server dengan Supabase self-hosted, HTTPS, cron, backup (`docs/self-host.md`)                                                                  |
| (main)      | Onboarding dasbor, pengumuman platform, sidebar berkelompok, halaman Bantuan                                                                                          |
| (main)      | Program afiliasi: link referral, komisi otomatis, payout                                                                                                              |
| (main)      | Pustaka media (gambar, video, dokumen yang bisa dipakai ulang)                                                                                                        |
| #3          | Instagram Direct + Facebook Messenger di kotak masuk bersama                                                                                                          |
| #4          | Wizard **Admin platform → Koneksi Meta** (checklist sekali jalan untuk Meta App)                                                                                      |
| #5          | **Posting Sosmed** ala tebar.app: kalender, jadwal posting ke Facebook Page, Instagram, Telegram; ide; caption AI; REST API `/api/v1/social/posts`                    |
| #6          | Komentar sosmed (balas, sembunyikan, saran AI), Analitik, **Link bio** publik (`/l/<slug>`), server **MCP** (`/api/mcp`, lihat `docs/mcp.md`)                         |
| #7          | Komentar real-time lewat webhook Meta (field `feed` Page, `comments` Instagram), tab **Feed**, **Balas otomatis** (kata kunci → balasan publik dan/atau DM, `{name}`) |
| #8          | `scripts/deploy.sh`: update server satu perintah                                                                                                                      |

Menu **Sosial** (sidebar → Pemasaran) berisi tab: Posting, Feed, Komentar,
Balas otomatis, Analitik, Link bio.

**Daftar penerima** (Broadcast → Daftar penerima, `/broadcasts/lists`):
kelompok kontak tersimpan (isi lewat tag, CSV, atau cari manual) yang bisa
dipilih sebagai audiens di wizard broadcast.

**Laporan** (sidebar → Laporan, `/reports`), tab:
- **Campaign & biaya**: funnel terkirim/dibaca/dibalas/gagal dan perkiraan
  biaya (pesan terkirim × tarif kategori template). Tarif per akun ada di
  `accounts.wa_rate_*` (migrasi 071), diubah admin lewat tombol "Tarif pesan".
- **SLA & agen**: RPC `sla_report(p_days, p_tz)` (migrasi 072). Sesi dimulai
  saat pelanggan menulis setelah jeda lebih dari 24 jam; target = Pengaturan →
  Inbox (`reply_target_minutes`).
- **CSAT**: dari `csat_surveys` (migrasi 073).
- **Ekspor**: CSV dibuat di browser; riwayat di `export_jobs` (migrasi 074).

**Selesaikan otomatis & CSAT** (Pengaturan → Inbox, migrasi 073): cron
`/api/inbox/cron` (dipanggil `scripts/cron.sh` tiap menit) menutup percakapan
idle dan mengirim survei 1–5 (list message) selama jendela 24 jam masih
terbuka. Ketukan pelanggan dicatat webhook tanpa membuka ulang percakapan.

**Divisi** (Pengaturan → Divisi, migrasi 075): tim agen, `conversations.division_id`
(filter + pemilih di inbox), dan penyamaran nomor untuk agen/viewer di divisi
yang disamarkan. Penyamaran hanya di tampilan (inbox, kontak, laporan, ekspor),
bukan batas akses data.

**Kualitas AI** (AI Agent → Kualitas, migrasi 076): handover ke manusia saat
batas balasan AI tercapai (`ai_configs.handoff_on_limit`), daftar pertanyaan
tak terjawab (`ai_unanswered_questions`), dan test case (`ai_test_cases`).

Riwayat campaign per kontak tampil di panel kontak inbox dan tab Campaign di detail kontak (index migrasi 077).

**Tampilan inbox tersimpan** (migrasi 078, `inbox_views`): tiap pengguna
menyimpan kombinasi filter (status, tag, perusahaan, divisi) lewat menu
"Tampilan" di daftar percakapan; hanya terlihat pemiliknya. Footer daftar
menampilkan antrean "Belum ditugaskan" dan "Menunggu balasan".

**Penugasan otomatis** (Pengaturan → Inbox, migrasi 079): cron
`/api/inbox/cron` menugaskan percakapan yang menunggu balasan ke agen online
dengan beban paling sedikit (di dalam divisinya bila divisi punya anggota),
menghormati batas percakapan terbuka per agen, dan memindahkan percakapan
yang tidak dibalas agen setelah X menit (sekali per pesan pelanggan; waktu
dihitung dari pesan pelanggan atau `conversations.assigned_at`, mana yang
lebih akhir). Hanya anggota berperan Agen yang dipilih otomatis.
Hanya pesan pelanggan 24 jam terakhir; percakapan yang dijawab AI dilewati.
Langkah otomasi "assign → round robin" kini memakai pemilih yang sama.

Migrasi terakhir: `079_auto_assign.sql`.

## Server produksi

- Host Linux bersama dengan aplikasi lain (situs donasi, CSR, KPI, dll).
  Docker dijalankan **tanpa `sudo`** oleh user deploy (`sudo docker ps` kosong).
- Folder:
  - Aplikasi: `~/.infra/kontak` (checkout repo ini, nama project compose `wacrm`).
  - Supabase: `~/.infra/kontak-supabase` (container `supabase-db`,
    `supabase-envoy` sebagai API gateway di `127.0.0.1:8000`, dll).
- Reverse proxy: container **`nginx-proxy`** (nginxproxy/nginx-proxy +
  acme-companion) di network Docker `proxy`. Aplikasi dikenali lewat
  `VIRTUAL_HOST` / `VIRTUAL_PORT` / `LETSENCRYPT_HOST` yang ada di
  **`docker-compose.server.yml`** (file khusus server, tidak di-commit).
  Selalu jalankan compose dengan file itu, atau pakai `scripts/deploy.sh`
  yang otomatis menyertakannya.
- Pengaturan nginx per domain: `/etc/nginx/vhost.d/wa.sinergifoundation.org`
  di dalam container `nginx-proxy` (volume, tetap ada saat restart). Isinya:
  ```
  client_max_body_size 20m;
  proxy_buffer_size 128k;
  proxy_buffers 4 256k;
  proxy_busy_buffers_size 256k;
  ```
  Buffer besar wajib: cookie sesi Supabase membuat header respons > 8 KB.
  Tanpa itu, pengguna yang sudah login mendapat **502 Bad Gateway**
  (log: `upstream sent too big header`). Setelah mengubah file ini:
  `docker exec nginx-proxy nginx -t && docker exec nginx-proxy nginx -s reload`.
- `supabase-pooler` (supavisor) **dihentikan**: database `_supabase` tidak ada
  sehingga ia restart terus, aplikasi tidak memakainya, dan RAM server sesak
  (swap hampir penuh). Perbaiki dengan membuat database `_supabase` hanya jika
  nanti butuh koneksi Postgres langsung lewat pooler.
- RAM: server ini sudah padat. Build Next.js butuh ± 2–3 GB.

### Deploy

```bash
cd ~/.infra/kontak
./scripts/deploy.sh
```

Urutannya: cek kondisi → backup DB ke `~/backups/wacrm` → `git pull --ff-only`
→ `scripts/migrate.sh` (hanya file baru, tercatat di
`public.wacrm_schema_migrations`) → build ulang → restart `cron` → tunggu
aplikasi sehat. Mengubah variabel `NEXT_PUBLIC_*` juga butuh deploy (nilainya
tertanam saat build).

## Integrasi & status

- **Meta (WhatsApp, Instagram, Messenger, Facebook Page)**: Meta App belum
  lengkap. Tombol "Login dengan Facebook" di dialog Akun media sosial baru
  aktif setelah `NEXT_PUBLIC_META_APP_ID` dan `META_APP_SECRET` terisi di
  server (lalu deploy). Ikuti **Admin platform → Koneksi Meta**. Tambahan untuk
  fitur Sosial:
  - Produk **Facebook Login for Business**; domain aplikasi di _Allowed Domains
    for the JavaScript SDK_.
  - Webhook callback `/api/meta/webhook`: Page field `feed` (+ `messages`,
    `messaging_postbacks`), Instagram field `comments` (+ `messages`).
  - Izin: `pages_show_list`, `pages_manage_posts`, `pages_read_engagement`,
    `pages_read_user_content`, `pages_manage_engagement`, `read_insights`,
    `pages_manage_metadata`, `pages_messaging`, `business_management`,
    `instagram_basic`,
    `instagram_content_publish`, `instagram_manage_comments`,
    `instagram_manage_insights`, `instagram_manage_messages`.
  - Pilot: akun Facebook tim dijadikan Admin/Tester di Meta App → semua izin
    bisa dipakai tanpa App Review selama app masih mode Development.
  - Setelah webhook/izin berubah, sambungkan ulang Page lewat dialog **Akun**
    agar Page ter-subscribe ke webhook.
- **WhatsApp**: masih nomor tes Meta (+1 555…), yang **tidak bisa mengirim ke
  nomor Indonesia** (error 130497). Perlu nomor asli lewat Production setup.
- **Telegram**: siap dipakai (token bot + @channel di dialog Akun).

## Pekerjaan tertunda

1. Selesaikan Meta App (lihat di atas) dan daftarkan nomor WhatsApp asli.
2. **Rotasi token Cloudflare Tunnel** — token lama pernah terekspos.
3. Email: Resend/SMTP, lalu set `ENABLE_EMAIL_AUTOCONFIRM=false` di Supabase.
4. Pembayaran: Midtrans (production key).
5. Perbarui teks wizard Koneksi Meta: langkah webhook Instagram & Messenger
   belum menyebut field `feed` / `comments` untuk fitur Sosial.
6. Server: pertimbangkan server/VM terpisah (OS yang masih didukung, ≥ 8 GB
   RAM khusus CRM). Dievaluasi: server CentOS 7 (EOL, RAM sesak — tidak
   disarankan), Oracle Cloud Always Free (sekarang 2 OCPU / 12 GB ARM; sign-up
   ditolak sistem anti-fraud Oracle), Supabase Cloud (Free 500 MB DB / 1 GB
   storage tanpa backup; Pro ± $25/bulan).
7. Ide lanjutan (hanya jika diminta): platform lain (TikTok, YouTube, X,
   LinkedIn, Threads — masing-masing butuh developer app sendiri), OAuth untuk
   server MCP agar bisa jadi connector Claude.ai web.

## Aturan kerja

- Laporan ke pemilik proyek dalam **Bahasa Indonesia**. Kerjakan berurutan,
  buat PR, lalu merge ke `main` (squash).
- PR mengikuti `.github/pull_request_template.md` (Summary / What changed /
  Test plan / Related).
- Rahasia **tidak pernah** diminta atau ditempel di chat: password, SSH key,
  token, isi `.env`. Pemilik mengisinya langsung di file server. Sensor token
  di screenshot. Di server, hindari `ps aux` / `cat` pada cloudflared atau
  file `.env` karena bisa menampilkan token.
- Kode:
  - File route Next.js tidak boleh meng-export apa pun selain handler/config.
  - Params dynamic route: `{ params: Promise<{ id: string }> }`.
  - `useSearchParams` di halaman butuh pembungkus `<Suspense>`.
  - next-intl/ICU: tulis `{name}` literal sebagai `'{name}'`; jangan ada teks
    mirip tag HTML (`<...>`) di pesan yang dibaca dengan `t()` biasa
    (dijaga `src/i18n/icu-safety.test.ts`).
  - Pesan UI ada di `messages/{en,id,ko,pt,es}.json`; teks Indonesia di
    `id.json`, bahasa lain memakai teks Inggris.
  - Tabel baru yang terikat akun wajib ditambahkan ke fungsi
    `redeem_invitation` (dijaga test redeem) dan memakai RLS
    `is_account_member`.
  - Akses server-side memakai `supabaseAdmin()` dari
    `@/lib/flows/admin-client`; otorisasi `requireRole(...)`.
- Sebelum PR: `npm run typecheck`, `npm run lint`, `npm test`
  (± 1850 test), `npm run build`.
