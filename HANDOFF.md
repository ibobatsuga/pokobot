# Handoff Pengembangan — PokoBot

Dokumen ini hanya mencakup setup aplikasi WhatsApp CRM dan AI Assistant di repositori ini.

## Setup lokal
1. Siapkan Node.js dan npm, kemudian jalankan `npm ci` dari root repositori.
2. Gunakan [.env.example](.env.example) dan [README.md](README.md) sebagai referensi. Simpan nilai rahasia di lingkungan lokal atau secret store, dan gunakan konfigurasi pengujian terisolasi.
3. Jalankan `npm run dev` untuk pengembangan antarmuka Next.js. Skrip `npm run build` tersedia untuk memeriksa build.
4. Jika perlu menguji integrasi backend PHP atau gateway WhatsApp, tinjau dokumentasi repo dan `docker-compose.yml` terlebih dahulu. Gunakan layanan dan akun khusus pengujian; jangan mengirim pesan ke kontak asli atau menghubungkan sesi produksi untuk uji setup.

## Struktur repositori
- `app/`, `components/`, `lib/`: aplikasi Next.js, komponen, dan utilitas.
- `src/`: komponen backend PHP.
- `docs/` dan `README.md`: dokumentasi proyek.
- `docker-compose.yml`: konfigurasi layanan lokal yang tersedia.

## Catatan migrasi
Inventaris mesin, akses layanan, detail deployment internal, dan kredensial tidak termasuk dalam dokumen publik ini. Simpan catatan lintas proyek secara privat. Jangan commit file konfigurasi berisi nilai rahasia, sesi WhatsApp, atau data operasional.
