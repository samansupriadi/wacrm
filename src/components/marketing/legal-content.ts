// ============================================================
// Terms of Service + Privacy Policy content (Indonesian and English).
//
// Templates, not legal advice: the operator should have them reviewed.
// Operator-specific values come from env (see `legalVars`):
//   BILLING_COMPANY_NAME, BILLING_COMPANY_ADDRESS, NEXT_PUBLIC_SUPPORT_EMAIL,
//   LEGAL_EFFECTIVE_DATE (free text, e.g. "1 Desember 2026").
// Paragraphs are plain strings; `{company}`, `{brand}`, `{email}`,
// `{address}` are substituted at render time.
// ============================================================

export interface LegalSection {
  id: string;
  title: string;
  paragraphs: string[];
}

export interface LegalDoc {
  title: string;
  intro: string;
  sections: LegalSection[];
}

type Lang = 'id' | 'en';

const TERMS: Record<Lang, LegalDoc> = {
  id: {
    title: 'Syarat & Ketentuan',
    intro:
      'Syarat & Ketentuan ini mengatur penggunaan layanan {brand} yang disediakan oleh {company}. Dengan mendaftar atau menggunakan layanan, Anda menyetujui syarat berikut atas nama Anda sendiri dan badan usaha yang Anda wakili.',
    sections: [
      {
        id: 'layanan',
        title: '1. Layanan',
        paragraphs: [
          '{brand} adalah perangkat lunak CRM berbasis web untuk mengelola percakapan WhatsApp melalui WhatsApp Business Platform (Cloud API) resmi dari Meta, termasuk kotak masuk bersama, kontak, pipeline penjualan, broadcast, otomasi, dan asisten AI.',
          '{brand} bukan bagian dari, dan tidak berafiliasi dengan, Meta Platforms, Inc. atau WhatsApp LLC. Penggunaan WhatsApp tunduk juga pada ketentuan Meta.',
        ],
      },
      {
        id: 'akun',
        title: '2. Akun',
        paragraphs: [
          'Anda wajib memberikan data yang benar, menjaga kerahasiaan kata sandi, dan bertanggung jawab atas semua aktivitas di akun Anda, termasuk aktivitas anggota tim yang Anda undang.',
          'Pemilik akun dan admin dapat mengatur peran anggota tim. Segera hubungi kami jika Anda menduga ada akses tanpa izin.',
        ],
      },
      {
        id: 'langganan',
        title: '3. Paket, Trial, dan Pembayaran',
        paragraphs: [
          'Layanan tersedia dalam beberapa paket dengan batasan pemakaian (misalnya jumlah anggota tim, kontak, dan broadcast per bulan) sebagaimana tercantum di halaman harga. Harga dalam Rupiah.',
          'Akun baru dapat memperoleh masa trial gratis. Setelah trial atau masa berlangganan berakhir, akun otomatis beralih ke batasan paket Free; data Anda tidak dihapus.',
          'Pembayaran diproses oleh Midtrans. Langganan tidak diperpanjang otomatis; Anda memperpanjang dengan melakukan pembayaran baru. Kami tidak menyimpan data kartu Anda.',
          'Pembayaran yang telah berhasil tidak dapat dikembalikan, kecuali diwajibkan oleh hukum atau terjadi kesalahan penagihan dari pihak kami.',
          'Biaya percakapan WhatsApp yang dikenakan Meta ditagihkan langsung oleh Meta kepada Anda dan tidak termasuk dalam harga paket.',
        ],
      },
      {
        id: 'penggunaan',
        title: '4. Penggunaan yang Diizinkan',
        paragraphs: [
          'Anda wajib mematuhi WhatsApp Business Policy, WhatsApp Commerce Policy, serta peraturan perundang-undangan yang berlaku, termasuk UU ITE dan UU Pelindungan Data Pribadi.',
          'Anda hanya boleh mengirim pesan kepada orang yang telah memberikan persetujuan (opt-in) untuk dihubungi melalui WhatsApp, dan wajib menghormati permintaan berhenti berlangganan.',
          'Dilarang menggunakan layanan untuk spam, penipuan, konten ilegal, perjudian, produk terlarang, atau upaya mengganggu keamanan sistem.',
        ],
      },
      {
        id: 'data',
        title: '5. Data Anda',
        paragraphs: [
          'Anda tetap memiliki seluruh data yang Anda masukkan atau terima melalui layanan, termasuk kontak dan isi percakapan. Kami memproses data tersebut hanya untuk menyediakan layanan, sebagaimana dijelaskan dalam Kebijakan Privasi.',
          'Anda bertanggung jawab memastikan Anda memiliki dasar hukum untuk memproses data pribadi pelanggan Anda.',
        ],
      },
      {
        id: 'ketersediaan',
        title: '6. Ketersediaan Layanan',
        paragraphs: [
          'Kami berupaya menjaga layanan tetap tersedia, tetapi layanan diberikan "sebagaimana adanya" tanpa jaminan bebas gangguan. Layanan bergantung pada pihak ketiga (Meta, penyedia hosting, dan payment gateway) yang berada di luar kendali kami.',
        ],
      },
      {
        id: 'penangguhan',
        title: '7. Penangguhan dan Penghentian',
        paragraphs: [
          'Kami dapat menangguhkan atau menghentikan akun yang melanggar Syarat & Ketentuan ini, kebijakan Meta, atau hukum yang berlaku. Selama ditangguhkan, pesan masuk tetap disimpan tetapi tidak ada pesan yang dikirim.',
          'Anda dapat berhenti menggunakan layanan kapan saja dan meminta penghapusan akun sesuai Kebijakan Privasi.',
        ],
      },
      {
        id: 'tanggung-jawab',
        title: '8. Batasan Tanggung Jawab',
        paragraphs: [
          'Sejauh diizinkan hukum, kami tidak bertanggung jawab atas kerugian tidak langsung, kehilangan keuntungan, atau pemblokiran nomor WhatsApp oleh Meta. Total tanggung jawab kami terbatas pada jumlah yang Anda bayarkan dalam 3 (tiga) bulan terakhir.',
        ],
      },
      {
        id: 'perubahan',
        title: '9. Perubahan',
        paragraphs: [
          'Kami dapat mengubah Syarat & Ketentuan ini. Perubahan material akan diberitahukan melalui aplikasi atau email. Penggunaan layanan setelah perubahan berlaku berarti Anda menyetujuinya.',
        ],
      },
      {
        id: 'hukum',
        title: '10. Hukum yang Berlaku',
        paragraphs: [
          'Syarat & Ketentuan ini diatur oleh hukum Republik Indonesia. Sengketa diselesaikan terlebih dahulu secara musyawarah, dan apabila tidak tercapai, melalui pengadilan negeri yang berwenang.',
        ],
      },
      {
        id: 'kontak',
        title: '11. Kontak',
        paragraphs: ['{company} · {address} · {email}'],
      },
    ],
  },
  en: {
    title: 'Terms of Service',
    intro:
      'These Terms govern your use of {brand}, provided by {company}. By signing up or using the service you agree to them on behalf of yourself and the business you represent.',
    sections: [
      {
        id: 'service',
        title: '1. The service',
        paragraphs: [
          "{brand} is web-based CRM software for managing WhatsApp conversations through Meta's official WhatsApp Business Platform (Cloud API): shared inbox, contacts, sales pipelines, broadcasts, automations and an AI assistant.",
          "{brand} is not part of, or affiliated with, Meta Platforms, Inc. or WhatsApp LLC. Your use of WhatsApp is also subject to Meta's terms.",
        ],
      },
      {
        id: 'accounts',
        title: '2. Accounts',
        paragraphs: [
          'You must provide accurate information, keep your password secret, and you are responsible for all activity in your account, including that of teammates you invite.',
          'Contact us immediately if you suspect unauthorised access.',
        ],
      },
      {
        id: 'billing',
        title: '3. Plans, trials and payment',
        paragraphs: [
          'The service is offered in plans with usage limits (e.g. team members, contacts, broadcasts per month) as listed on the pricing page. Prices are in Indonesian Rupiah.',
          'New accounts may receive a free trial. When a trial or paid period ends, the account moves to the Free plan limits; your data is not deleted.',
          'Payments are processed by Midtrans. Subscriptions do not renew automatically; you extend by making a new payment. We never store your card details.',
          'Successful payments are non-refundable except where required by law or in case of a billing error on our side.',
          'WhatsApp conversation fees charged by Meta are billed to you by Meta and are not included in plan prices.',
        ],
      },
      {
        id: 'use',
        title: '4. Acceptable use',
        paragraphs: [
          'You must comply with the WhatsApp Business Policy, the WhatsApp Commerce Policy and all applicable laws, including Indonesian electronic-transactions and personal-data-protection law.',
          'Only message people who have opted in to be contacted on WhatsApp, and honour opt-out requests.',
          'No spam, fraud, illegal content, gambling, prohibited goods, or attempts to compromise the system.',
        ],
      },
      {
        id: 'data',
        title: '5. Your data',
        paragraphs: [
          'You own all data you put into or receive through the service, including contacts and message content. We process it only to provide the service, as described in the Privacy Policy.',
          "You are responsible for having a lawful basis to process your customers' personal data.",
        ],
      },
      {
        id: 'availability',
        title: '6. Availability',
        paragraphs: [
          'We work to keep the service available, but it is provided "as is" without a guarantee of uninterrupted operation. It depends on third parties (Meta, hosting and payment providers) outside our control.',
        ],
      },
      {
        id: 'suspension',
        title: '7. Suspension and termination',
        paragraphs: [
          "We may suspend or terminate accounts that breach these Terms, Meta's policies or the law. While suspended, inbound messages are stored but nothing is sent.",
          'You may stop using the service at any time and request deletion of your account as described in the Privacy Policy.',
        ],
      },
      {
        id: 'liability',
        title: '8. Limitation of liability',
        paragraphs: [
          'To the extent permitted by law, we are not liable for indirect losses, lost profits, or WhatsApp numbers blocked by Meta. Our total liability is limited to the amount you paid in the previous 3 (three) months.',
        ],
      },
      {
        id: 'changes',
        title: '9. Changes',
        paragraphs: [
          'We may update these Terms. Material changes will be announced in the app or by email. Continuing to use the service after they take effect means you accept them.',
        ],
      },
      {
        id: 'law',
        title: '10. Governing law',
        paragraphs: [
          'These Terms are governed by the laws of the Republic of Indonesia. Disputes are first settled amicably and otherwise before the competent district court.',
        ],
      },
      {
        id: 'contact',
        title: '11. Contact',
        paragraphs: ['{company} · {address} · {email}'],
      },
    ],
  },
};

const PRIVACY: Record<Lang, LegalDoc> = {
  id: {
    title: 'Kebijakan Privasi',
    intro:
      'Kebijakan Privasi ini menjelaskan bagaimana {company} ("kami") mengumpulkan, menggunakan, dan melindungi data pribadi saat Anda menggunakan {brand}, sesuai Undang-Undang No. 27 Tahun 2022 tentang Pelindungan Data Pribadi (UU PDP).',
    sections: [
      {
        id: 'peran',
        title: '1. Peran Kami',
        paragraphs: [
          'Untuk data akun Anda (nama, email, data tagihan), kami adalah Pengendali Data Pribadi.',
          'Untuk data pelanggan Anda yang Anda kelola di {brand} (kontak, isi percakapan WhatsApp, catatan, deal), Anda adalah Pengendali Data dan kami bertindak sebagai Prosesor Data yang memproses data tersebut atas instruksi Anda.',
        ],
      },
      {
        id: 'data-dikumpulkan',
        title: '2. Data yang Kami Kumpulkan',
        paragraphs: [
          'Data akun: nama, alamat email, kata sandi (disimpan dalam bentuk hash oleh penyedia autentikasi), foto profil, dan peran dalam tim.',
          'Data bisnis: nama usaha, konfigurasi WhatsApp Business (ID nomor, ID WABA, dan token akses yang disimpan terenkripsi AES-256-GCM).',
          'Data pelanggan Anda: nomor WhatsApp, nama, tag, kolom kustom, isi pesan dan media yang dikirim atau diterima.',
          'Data pembayaran: riwayat transaksi, metode pembayaran, dan status dari Midtrans. Kami tidak menerima atau menyimpan nomor kartu Anda.',
          'Data teknis: log akses, alamat IP, dan cookie sesi yang diperlukan agar Anda tetap masuk.',
        ],
      },
      {
        id: 'penggunaan',
        title: '3. Tujuan Penggunaan',
        paragraphs: [
          'Menyediakan dan mengoperasikan layanan, termasuk mengirim dan menerima pesan WhatsApp atas nama Anda.',
          'Memproses pembayaran, mengirim faktur, dan pengingat langganan.',
          'Menjaga keamanan, mencegah penyalahgunaan, dan memenuhi kewajiban hukum.',
          'Kami tidak menjual data pribadi dan tidak menggunakan data pelanggan Anda untuk iklan.',
        ],
      },
      {
        id: 'pihak-ketiga',
        title: '4. Pihak Ketiga',
        paragraphs: [
          'Meta Platforms (WhatsApp Business Platform) — untuk mengirim dan menerima pesan WhatsApp.',
          'Supabase — penyimpanan database, autentikasi, dan file.',
          'Midtrans — pemrosesan pembayaran.',
          'Penyedia email transaksional — untuk email akun dan tagihan.',
          'Penyedia AI (misalnya OpenAI atau Anthropic) — hanya jika Anda mengaktifkan asisten AI dengan API key Anda sendiri; potongan percakapan dikirim ke penyedia tersebut untuk membuat balasan.',
          'Sebagian penyedia ini dapat memproses data di luar Indonesia. Kami memilih penyedia dengan perlindungan data yang memadai sesuai ketentuan UU PDP mengenai transfer data lintas negara.',
        ],
      },
      {
        id: 'keamanan',
        title: '5. Keamanan',
        paragraphs: [
          'Kami menerapkan enkripsi saat transit (HTTPS), enkripsi token sensitif, pemisahan data antar-akun dengan Row Level Security, verifikasi tanda tangan webhook, dan pembatasan akses berbasis peran.',
          'Jika terjadi kegagalan pelindungan data pribadi, kami akan memberitahu Anda dan otoritas terkait sesuai ketentuan UU PDP.',
        ],
      },
      {
        id: 'retensi',
        title: '6. Penyimpanan Data',
        paragraphs: [
          'Data disimpan selama akun Anda aktif. Setelah akun dihapus, data dihapus dari sistem produksi dalam 30 hari, kecuali data transaksi yang wajib kami simpan untuk keperluan perpajakan dan akuntansi sesuai peraturan.',
        ],
      },
      {
        id: 'hak',
        title: '7. Hak Anda',
        paragraphs: [
          'Sesuai UU PDP, Anda berhak mengakses, memperbaiki, memperoleh salinan, membatasi pemrosesan, menarik persetujuan, dan meminta penghapusan data pribadi Anda.',
          'Pelanggan Anda yang ingin menggunakan haknya atas data yang Anda kelola sebaiknya menghubungi Anda selaku Pengendali Data; kami akan membantu Anda memenuhinya.',
        ],
      },
      {
        id: 'hapus-data',
        title: '8. Instruksi Penghapusan Data',
        paragraphs: [
          'Untuk menghapus data Anda: (1) putuskan koneksi WhatsApp di Pengaturan → WhatsApp → Reset Konfigurasi untuk menghapus token akses; (2) hapus kontak dan percakapan yang tidak ingin disimpan; (3) kirim email ke {email} dari alamat email akun Anda dengan subjek "Hapus Akun". Kami akan menghapus akun dan seluruh datanya dalam 30 hari dan mengonfirmasi melalui email.',
          'Jika Anda menghubungkan WhatsApp melalui login Facebook dan ingin mencabut akses aplikasi, Anda juga dapat menghapusnya di Pengaturan Facebook → Integrasi Bisnis.',
        ],
      },
      {
        id: 'cookie',
        title: '9. Cookie',
        paragraphs: [
          'Kami hanya menggunakan cookie yang diperlukan untuk autentikasi sesi dan penyimpanan preferensi tampilan di browser Anda. Kami tidak menggunakan cookie pelacakan iklan.',
        ],
      },
      {
        id: 'anak',
        title: '10. Anak-anak',
        paragraphs: [
          'Layanan ini ditujukan untuk bisnis dan tidak diperuntukkan bagi anak di bawah 18 tahun.',
        ],
      },
      {
        id: 'perubahan',
        title: '11. Perubahan',
        paragraphs: [
          'Kami dapat memperbarui Kebijakan Privasi ini. Perubahan material akan diberitahukan melalui aplikasi atau email.',
        ],
      },
      {
        id: 'kontak',
        title: '12. Kontak',
        paragraphs: [
          'Pertanyaan tentang privasi dan permintaan terkait data pribadi: {email}. {company} · {address}',
        ],
      },
    ],
  },
  en: {
    title: 'Privacy Policy',
    intro:
      'This Privacy Policy explains how {company} ("we") collects, uses and protects personal data when you use {brand}, in line with Indonesia\'s Personal Data Protection Law (Law No. 27 of 2022).',
    sections: [
      {
        id: 'roles',
        title: '1. Our role',
        paragraphs: [
          'For your account data (name, email, billing data) we are the data controller.',
          "For your customers' data that you manage in {brand} (contacts, WhatsApp message content, notes, deals) you are the controller and we act as a processor on your instructions.",
        ],
      },
      {
        id: 'collected',
        title: '2. Data we collect',
        paragraphs: [
          'Account data: name, email, password (stored hashed by our authentication provider), avatar and team role.',
          'Business data: business name and WhatsApp Business configuration (number ID, WABA ID and an access token stored AES-256-GCM encrypted).',
          "Your customers' data: WhatsApp numbers, names, tags, custom fields, and message content and media sent or received.",
          'Payment data: transaction history, payment method and status from Midtrans. We never receive or store card numbers.',
          'Technical data: access logs, IP addresses and the session cookie needed to keep you signed in.',
        ],
      },
      {
        id: 'use',
        title: '3. How we use it',
        paragraphs: [
          'To provide and operate the service, including sending and receiving WhatsApp messages on your behalf.',
          'To process payments and send invoices and subscription reminders.',
          'To keep the service secure, prevent abuse and meet legal obligations.',
          "We do not sell personal data and do not use your customers' data for advertising.",
        ],
      },
      {
        id: 'third-parties',
        title: '4. Third parties',
        paragraphs: [
          'Meta Platforms (WhatsApp Business Platform) — to send and receive WhatsApp messages.',
          'Supabase — database, authentication and file storage.',
          'Midtrans — payment processing.',
          'A transactional email provider — account and billing emails.',
          'AI providers (e.g. OpenAI or Anthropic) — only if you enable the AI assistant with your own API key; conversation excerpts are sent to that provider to generate replies.',
          "Some providers may process data outside Indonesia; we choose providers with adequate data protection, consistent with the law's cross-border transfer rules.",
        ],
      },
      {
        id: 'security',
        title: '5. Security',
        paragraphs: [
          'We use encryption in transit (HTTPS), encryption of sensitive tokens, per-account isolation with Row Level Security, webhook signature verification and role-based access.',
          'In the event of a personal data breach we will notify you and the relevant authority as required by law.',
        ],
      },
      {
        id: 'retention',
        title: '6. Retention',
        paragraphs: [
          'Data is kept while your account is active. After an account is deleted its data is removed from production systems within 30 days, except transaction records we must keep for tax and accounting purposes.',
        ],
      },
      {
        id: 'rights',
        title: '7. Your rights',
        paragraphs: [
          'You may access, correct, obtain a copy of, restrict processing of, withdraw consent for, and request deletion of your personal data.',
          'Your customers wishing to exercise rights over data you manage should contact you as the controller; we will help you respond.',
        ],
      },
      {
        id: 'data-deletion',
        title: '8. Data deletion instructions',
        paragraphs: [
          'To delete your data: (1) disconnect WhatsApp in Settings → WhatsApp → Reset configuration, which deletes the access token; (2) delete any contacts and conversations you don\'t want kept; (3) email {email} from your account\'s email address with the subject "Delete account". We will delete the account and all its data within 30 days and confirm by email.',
          "If you connected WhatsApp with Facebook login and want to revoke the app's access, you can also remove it under Facebook Settings → Business Integrations.",
        ],
      },
      {
        id: 'cookies',
        title: '9. Cookies',
        paragraphs: [
          'We only use cookies required for session authentication and to remember display preferences in your browser. We use no advertising or tracking cookies.',
        ],
      },
      {
        id: 'children',
        title: '10. Children',
        paragraphs: [
          'The service is intended for businesses and not for anyone under 18.',
        ],
      },
      {
        id: 'changes',
        title: '11. Changes',
        paragraphs: [
          'We may update this policy. Material changes will be announced in the app or by email.',
        ],
      },
      {
        id: 'contact',
        title: '12. Contact',
        paragraphs: [
          'Privacy questions and personal-data requests: {email}. {company} · {address}',
        ],
      },
    ],
  },
};

export function legalVars(brand: string): Record<string, string> {
  const company = process.env.BILLING_COMPANY_NAME?.trim() || brand;
  const address =
    (process.env.BILLING_COMPANY_ADDRESS ?? '')
      .split(/\\n|\n|\|/)
      .map((l) => l.trim())
      .filter(Boolean)
      .join(', ') || '-';
  const email = process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim() || '-';
  return { brand, company, address, email };
}

export function fill(text: string, vars: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);
}

export function getLegalDoc(
  kind: 'terms' | 'privacy',
  locale: string
): LegalDoc {
  const lang: Lang = locale === 'id' ? 'id' : 'en';
  return (kind === 'terms' ? TERMS : PRIVACY)[lang];
}
