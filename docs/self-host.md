# Install di server sendiri (seminimal mungkin biaya)

Panduan ini memasang **semuanya di satu server**: aplikasi, Supabase
self-hosted (database, auth, storage, realtime), HTTPS gratis otomatis, cron
untuk otomasi dan email pengingat, serta backup harian. Tidak ada biaya
langganan Supabase/Vercel.

Alur ini sudah diuji dengan Supabase self-hosted resmi (Postgres 17,
gateway Envoy): migrasi, daftar akun, trial, panel admin, cron, dan backup/restore.

## Rincian biaya

| Komponen                              | Biaya                            | Catatan                                                                                                           |
| ------------------------------------- | -------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Aplikasi ini                          | **Gratis**                       | Lisensi MIT                                                                                                       |
| Supabase self-hosted                  | **Gratis**                       | Jalan di server Anda sendiri                                                                                      |
| Sertifikat HTTPS                      | **Gratis**                       | Let's Encrypt otomatis lewat Caddy                                                                                |
| Cron (otomasi, pengingat)             | **Gratis**                       | Sudah ada di `docker-compose.yml`                                                                                 |
| Email (konfirmasi akun dan pengingat) | **Gratis** sampai batas tertentu | Resend free: 3.000 email/bulan (100/hari)                                                                         |
| Server (VPS)                          | Gratis s/d ± Rp100rb/bulan       | Lihat bagian _Server_ di bawah                                                                                    |
| Domain                                | ± Rp15rb–200rb/tahun             | `.my.id` murah; `.com` / `.id` lebih mahal                                                                        |
| **Biaya WhatsApp dari Meta**          | Tidak bisa gratis                | Ditagih Meta per pesan template (marketing/utility). Balasan dalam 24 jam setelah pelanggan chat (service) gratis |
| **Midtrans**                          | Tidak bisa gratis                | Potongan per transaksi (mis. QRIS ± 0,7%, VA ± Rp4.000). Tanpa biaya bulanan                                      |
| AI (opsional)                         | Sesuai pemakaian                 | Pakai API key OpenAI/Anthropic milik tiap pelanggan                                                               |

## Server

Spesifikasi minimum untuk Supabase dan aplikasi: **2 vCPU, 4 GB RAM, 40 GB
disk**, Ubuntu 22.04/24.04. Disarankan 8 GB RAM.

Pilihan:

- **Oracle Cloud Always Free (ARM Ampere)**: hingga 4 OCPU dan 24 GB RAM,
  **gratis selamanya**. Butuh kartu kredit/debit untuk verifikasi (tidak
  ditagih), dan kuotanya sering habis di region populer, jadi mungkin perlu
  dicoba beberapa kali. Semua image yang dipakai mendukung ARM.
- VPS lokal atau internasional berbayar (Biznet Gio, IDCloudHost, Contabo,
  Hetzner, dan lain-lain) mulai ± Rp60–100rb/bulan untuk 4 GB RAM.

## Persiapan domain

Buat 2 subdomain (A record) yang mengarah ke IP server:

- `app.domainanda.com` untuk aplikasi (contoh di bawah memakai `app.kontakku.id`)
- `api.domainanda.com` untuk Supabase (contoh: `api.kontakku.id`)

---

## Langkah 1. Siapkan server

```bash
ssh root@IP_SERVER

# Docker + Compose
curl -fsSL https://get.docker.com | sh

# Firewall: hanya SSH, HTTP, HTTPS
apt-get install -y ufw git
ufw allow 22 && ufw allow 80 && ufw allow 443 && ufw --force enable

# Server 4 GB? Tambah swap 4 GB supaya build tidak kehabisan memori
fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
```

## Langkah 2. Pasang Supabase self-hosted

```bash
mkdir -p /opt && cd /opt
curl -fsSL https://raw.githubusercontent.com/supabase/supabase/master/docker/setup.sh -o supabase-setup.sh
sh supabase-setup.sh
```

Skrip resmi ini membuat folder `/opt/supabase-project` dan semua kunci
rahasianya. Isi pertanyaannya seperti ini:

| Pertanyaan            | Jawaban                                                 |
| --------------------- | ------------------------------------------------------- |
| `SUPABASE_PUBLIC_URL` | `https://api.kontakku.id`                               |
| `API_EXTERNAL_URL`    | biarkan default (`https://api.kontakku.id/auth/v1`)     |
| `SITE_URL`            | `https://app.kontakku.id`                               |
| `PROXY_DOMAIN`        | biarkan / kosongkan (HTTPS diurus Caddy milik aplikasi) |

Lalu edit `/opt/supabase-project/.env` (`nano /opt/supabase-project/.env`):

```bash
# Gateway hanya bisa diakses dari server itu sendiri; publik lewat HTTPS/Caddy
API_GW_HTTP_PORT=127.0.0.1:8000

# Izinkan redirect login ke aplikasi
ADDITIONAL_REDIRECT_URLS=https://app.kontakku.id/**

# Email konfirmasi akun & reset password lewat SMTP Resend (gratis)
SMTP_ADMIN_EMAIL=noreply@kontakku.id
SMTP_HOST=smtp.resend.com
SMTP_PORT=465
SMTP_USER=resend
SMTP_PASS=re_xxxxxxxx          # API key Resend
SMTP_SENDER_NAME=KontakKu
ENABLE_EMAIL_AUTOCONFIRM=false # wajib false di produksi
```

Jalankan Supabase:

```bash
cd /opt/supabase-project
docker compose pull
docker compose up -d
docker compose ps        # tunggu sampai semua "healthy"
```

> Kata sandi dashboard Supabase Studio ada di `DASHBOARD_USERNAME` /
> `DASHBOARD_PASSWORD` di file `.env` yang sama.

## Langkah 3. Pasang aplikasi

```bash
cd /opt
git clone https://github.com/samansupriadi/wacrm.git
cd wacrm
cp .env.local.example .env.local
ln -s .env.local .env   # supaya perintah docker compose tidak perlu --env-file

# Ambil kunci Supabase
grep -E '^(ANON_KEY|SERVICE_ROLE_KEY)=' /opt/supabase-project/.env

# Buat secret aplikasi (tanpa perlu Node di server)
docker run --rm -v "$PWD:/w" -w /w node:22-alpine node scripts/gen-secrets.mjs
```

Isi `.env.local` (`nano .env.local`). Bagian penting:

```bash
# Domain (dipakai Caddy untuk HTTPS)
APP_DOMAIN=app.kontakku.id
SUPABASE_DOMAIN=api.kontakku.id

# Supabase
NEXT_PUBLIC_SUPABASE_URL=https://api.kontakku.id
NEXT_PUBLIC_SUPABASE_ANON_KEY=<ANON_KEY dari .env Supabase>
SUPABASE_SERVICE_ROLE_KEY=<SERVICE_ROLE_KEY dari .env Supabase>

# Hasil gen-secrets.mjs
ENCRYPTION_KEY=...
AUTOMATION_CRON_SECRET=...
META_WEBHOOK_VERIFY_TOKEN=...

# Aplikasi
NEXT_PUBLIC_SITE_URL=https://app.kontakku.id
NEXT_PUBLIC_APP_LOCALE=id
NEXT_PUBLIC_APP_NAME=KontakKu
NEXT_PUBLIC_SUPPORT_EMAIL=halo@kontakku.id
PLATFORM_ADMIN_EMAILS=anda@kontakku.id

# Meta / WhatsApp
META_APP_SECRET=...
# NEXT_PUBLIC_META_APP_ID=...                     (opsional, Embedded Signup)
# NEXT_PUBLIC_META_EMBEDDED_SIGNUP_CONFIG_ID=...  (opsional)

# Pembayaran & email (opsional, tapi dibutuhkan untuk SaaS)
MIDTRANS_SERVER_KEY=...
MIDTRANS_IS_PRODUCTION=false
RESEND_API_KEY=re_xxxxxxxx
EMAIL_FROM=KontakKu <billing@kontakku.id>
```

Penjelasan semua variabel ada di `.env.local.example` dan `docs/saas.md`.

## Langkah 4. Jalankan migrasi database

```bash
cd /opt/wacrm
./scripts/migrate.sh
```

Skrip ini langsung memakai container `supabase-db`, menerapkan semua
migrasi secara berurutan, dan mencatat mana yang sudah dijalankan. Aman
dijalankan berulang kali.

## Langkah 5. Jalankan aplikasi + HTTPS + cron

```bash
cd /opt/wacrm
docker compose -f docker-compose.yml -f deploy/docker-compose.prod.yml up -d --build
docker compose -f docker-compose.yml -f deploy/docker-compose.prod.yml ps
```

Yang berjalan:

- `app`: aplikasi (tidak dibuka langsung ke internet)
- `caddy`: HTTPS otomatis untuk `APP_DOMAIN` dan `SUPABASE_DOMAIN`
- `cron`: memanggil endpoint otomasi/flow setiap menit dan pengingat tagihan
  setiap jam

Build pertama memakan waktu ± 3–8 menit. Setelah itu buka
`https://app.kontakku.id`.

## Langkah 6. Akun admin pertama

1. Buka `https://app.kontakku.id/signup` dan daftar dengan email yang ada di
   `PLATFORM_ADMIN_EMAILS`.
2. Klik tautan konfirmasi di email.
3. Login. Menu **Admin platform** muncul di sidebar.

Lakukan ini **sebelum** domain dipromosikan ke publik.

## Langkah 7. Webhook & pembayaran

- **Meta**: Callback URL `https://app.kontakku.id/api/whatsapp/webhook`,
  Verify Token = `META_WEBHOOK_VERIFY_TOKEN`.
- **Midtrans**: Notification URL
  `https://app.kontakku.id/api/billing/midtrans/notification`.

Detailnya ada di `docs/saas.md`.

## Langkah 8. Backup harian

```bash
mkdir -p /var/backups/wacrm
crontab -e
```

Tambahkan:

```cron
# Database setiap 03:15, simpan 14 hari
15 3 * * * cd /opt/wacrm && BACKUP_DIR=/var/backups/wacrm KEEP_DAYS=14 ./scripts/backup.sh >> /var/log/wacrm-backup.log 2>&1
# File upload (media chat, avatar)
30 3 * * * tar -czf /var/backups/wacrm/storage-$(date +\%F).tar.gz -C /opt/supabase-project/volumes storage && find /var/backups/wacrm -name 'storage-*.tar.gz' -mtime +14 -delete
```

Simpan salinan backup **di luar server** juga, misalnya dengan rclone ke Google
Drive (gratis 15 GB) atau ke storage lain.

Memulihkan database dari backup:

```bash
docker exec -i supabase-db pg_restore -U postgres -d postgres --clean --if-exists --no-owner \
  < /var/backups/wacrm/wacrm-YYYYMMDD-HHMMSS.dump
```

Pesan peringatan tentang objek bawaan Supabase yang sudah ada saat restore itu
normal.

## Update aplikasi

Satu perintah: cek kondisi server → backup database → `git pull` → migrasi →
build ulang → tunggu aplikasi sehat.

```bash
cd /opt/wacrm
COMPOSE_FILES="docker-compose.yml deploy/docker-compose.prod.yml" ./scripts/deploy.sh
```

- Tanpa `COMPOSE_FILES`, skrip memakai `docker-compose.yml`, ditambah
  `docker-compose.server.yml` kalau file itu ada (override khusus server,
  misalnya label `VIRTUAL_HOST` untuk nginx-proxy).
- Backup disimpan di `~/backups/wacrm` (ubah dengan `BACKUP_DIR=...`).
- Skrip berhenti di error pertama. Migrasi yang gagal dibatalkan dan aplikasi
  lama tetap berjalan.
- Kalau database sudah berisi tabel aplikasi tetapi belum punya catatan
  migrasi (`public.wacrm_schema_migrations`), skrip menolak jalan supaya
  migrasi lama tidak dijalankan ulang.

Cara manual (setara):

```bash
cd /opt/wacrm
./scripts/backup.sh
git pull
./scripts/migrate.sh
docker compose -f docker-compose.yml -f deploy/docker-compose.prod.yml up -d --build
docker compose -f docker-compose.yml -f deploy/docker-compose.prod.yml restart cron
```

Update Supabase mengikuti panduan resmi: `sh update.sh` di
`/opt/supabase-project`, setelah backup.

## Membuka Supabase Studio (dashboard database)

Studio sengaja tidak dibuka ke publik lewat port 8000. Ada dua cara:

- **SSH tunnel (paling aman)**: dari laptop jalankan
  `ssh -L 8000:localhost:8000 root@IP_SERVER`, lalu buka `http://localhost:8000`.
- Lewat `https://api.kontakku.id`, yang dilindungi username/password dashboard
  dari `.env` Supabase. Pakai kata sandi yang kuat.

## Troubleshooting

| Gejala                                                | Penyebab & solusi                                                                                                                          |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Caddy gagal membuat sertifikat                        | DNS belum mengarah ke server, atau port 80/443 tertutup. Cek `docker compose ... logs caddy`                                               |
| Login / daftar gagal, error CORS atau redirect        | Pastikan `SITE_URL` dan `ADDITIONAL_REDIRECT_URLS` di `.env` Supabase sudah benar, lalu jalankan `docker compose up -d` di folder Supabase |
| Email konfirmasi tidak sampai                         | Cek SMTP di `.env` Supabase dan domain pengirim sudah diverifikasi di Resend. Log: `docker logs supabase-auth`                             |
| Nama brand / bahasa tidak berubah                     | Variabel `NEXT_PUBLIC_*` dibaca saat build, jadi jalankan ulang dengan `--build`                                                           |
| Build berhenti karena memori                          | Tambahkan swap (Langkah 1)                                                                                                                 |
| `migrate.sh`: container `supabase-db` tidak ditemukan | Supabase belum berjalan. Jalankan `docker compose up -d` di `/opt/supabase-project`                                                        |
| Otomasi dengan _Wait_ tidak jalan                     | Pastikan `AUTOMATION_CRON_SECRET` terisi, lalu cek `docker compose ... logs cron`                                                          |
