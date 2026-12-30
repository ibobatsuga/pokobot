# HANDOFF.md — Persiapan Migrasi Proyek Lokal ke Remote Agents

**Tanggal Audit:** 30 Desember 2026  
**Mesin Sumber:** macOS (`/Users/ibobatsuga`)  
**Total Repo Git Terdeteksi:** 53 repositori  
**Total Proyek Non-Git Terdeteksi:** 41 folder (termasuk 5 proyek aktif Desember 2026)

> [!IMPORTANT]
> Dokumen ini **tidak memuat nilai secret/credential** apa pun. Hanya nama key `.env` dan nama server MCP yang dicatat sebagai referensi konfigurasi di lingkungan Remote Agents.

---

## 1. Ringkasan Progres Terakhir Proyek Sedang Berjalan (Desember 2026)

| Proyek | Lokasi | Status Git | Remote GitHub | Progres Terakhir |
| :--- | :--- | :--- | :--- | :--- |
| **dashdimsum** | `~/.gemini/antigravity/scratch/dashdimsum` | CLEAN (sinkron `origin/main`) | Ada | **17 Des 2026** — Prioritas pengiriman WA via `/data/workspace/outbox/wa/` bersama PokoBot; fitur browserless Muse approval, file-chat, server approval card center, dan failover otomatis ke scraped leads sheet. |
| **pokobot-waha-backend** | `~/.gemini/antigravity/scratch/pokobot-waha-backend` | CLEAN (sinkron `origin/main`) | Ada | **16 Des 2026** — Migrasi dari per-session Docker WAHA ke Single-Process Multi-Session Baileys engine; cross-VPS peer phone conflict check; auto-reset revoked credentials; non-blocking auto-heal. |
| **ping-clone-poc (pokobot)** | `~/.gemini/antigravity/scratch/ping-clone-poc` | Sinkron `origin/main` *(belum set upstream lokal)* | `ibobatsuga/pokobot` | **16 Des 2026** — Routing cluster 2-VPS WAHA (`vps-almond` & `vps-frappe`); upgrade beberapa akun ke Enterprise Unlimited; hardening `/api/mcp` timeouts & `X-Api-Key`. |
| **muse2api** | `~/.gemini/antigravity/scratch/ivo-work/muse2api` | CLEAN (sinkron `origin/main`) | Ada | **08 Des 2026** — Update label 6 Perusahaan di dashboard gateway; tambah brand slot Instadeck & Fluxy; invalidasi cache tab browser saat update cookie; keepalive interval `14400` untuk idle suspend. |
| **orchestrator** | `~/.gemini/antigravity/scratch/orchestrator` | **DIRTY (1) + NO_REMOTE** (3 commit lokal) | **Belum ada** | **02 Des 2026** — Inisialisasi workspace Claude Orchestrator untuk `vps-dimsum` & IVO Gateway, LaunchAgent runner untuk `claude remote-control`, delay input consent awal. |
| **pokomail** | `~/.gemini/antigravity/scratch/pokomail` | **Non-Git** | **Belum ada** | **14 Des 2026** — Aplikasi Next.js + Docker (`Dockerfile`, `docker-compose.yml`, `setup-vps.sh`, `ARCHITECTURE.md`). |
| **pokoweb** | `~/.gemini/antigravity/scratch/pokoweb` | **Non-Git** | **Belum ada** | **14 Des 2026** — Aplikasi Next.js (`src/`, `tests/`, `public/`). |
| **hotel-absen-backup** | `~/.gemini/antigravity/scratch/hotel-absen-backup` | **Non-Git** | **Belum ada** | **14 Des 2026** — Backup proyek Next.js absensi hotel + bundle deploy cPanel (`cpanel-absen-bundle.zip`, `deploy-cpanel/`). |
| **rea-motion-graphics** | `~/.gemini/antigravity/scratch/rea-motion-graphics` | **Non-Git** | **Belum ada** | **14 Des 2026** — Proyek Remotion (`remotion.config.ts`, `src/`, `out/`). |

---

## 2. Status Git Semua Repo yang Butuh Perhatian

### A. Punya Perubahan Kode Belum Di-commit (`DIRTY`)

| Repo | Branch | Remote | File Berubah / Untracked |
| :--- | :--- | :--- | :--- |
| `~/.gemini/antigravity/scratch/estimate` | `main` | `ibobatsuga/estimate` | `M app.js`, `M index.html`, `M style.css`, `M sw.js` (4 file) |
| `~/.gemini/antigravity/scratch/haip-repo` | `main` | `TelivityAI/haip` | 3 modified (`payment-gateway.factory.ts`, `payment.module.ts`, `payment-gateway.interface.ts`) + 6 untracked (integrasi **Tripay gateway** & webhook + unit tests) |
| `~/.gemini/antigravity/scratch/lakonai` | `main` | `ibobatsuga/lakonai` | `?? src/` |
| `~/Documents/Codex/2026-07-28/cob` | `main` | `ibobatsuga/hospitalingo` | `M tests/rendered-html.test.mjs`, `?? tmp/` |

### B. Hanya File Minor Untracked (`.gitignore` / `.DS_Store` / lockfile)

| Repo | Remote | Untracked |
| :--- | :--- | :--- |
| `catatbelanja`, `pamongwarga`, `nalaniaga`, `sapaumat`, `nextq` | Ada (`ibobatsuga/*`) | `?? .gitignore` |
| `~/Documents/ChatGPT/DARYAPEDIA` | `ibobatsuga/darya` *(sinkron `origin/main`, belum set upstream lokal)* | `?? .DS_Store` |
| `scratch/whatsapp-serverless/kapso-skills` | `gokapso/agent-skills` | `?? skills/integrate-whatsapp/package-lock.json` |
| `~/whatsapp-mcp` | `lharries/whatsapp-mcp` | `?? .DS_Store` |

### C. Repo Git Belum Punya Remote GitHub (`NO_REMOTE`)

| Repo | Kondisi |
| :--- | :--- |
| `~/.gemini/antigravity/scratch/orchestrator` | 3 commit lokal, 1 `.DS_Store` — **prioritas tinggi jika dipakai bersama `vps-dimsum`** |
| `~/.gemini/antigravity/scratch/hospitalingo-admin` | 1 commit lokal (`initial commit`), belum ada remote |
| `~/Documents/ChatGPT/NALARASA` | `.git` terinisialisasi tapi belum ada commit (38 item untracked termasuk `.zip`) |
| `~/Documents/ChatGPT/KALASELA` | `.git` terinisialisasi tapi belum ada commit (9 item untracked) |
| `~/Documents/ChatGPT/WHATSAPP BOT` | `.git` terinisialisasi tapi belum ada commit (18 item untracked termasuk `omnireach/`) |
| `~/Documents/ChatGPT/CONTENT` | `.git` kosong tanpa commit & tanpa remote |

> [!NOTE]
> Sebanyak **34 repo Git lainnya** di `~/.gemini/antigravity/scratch/` dan `~/Documents/Instadeck` sudah dalam kondisi **CLEAN & sinkron ke GitHub** (`dashdimsum`, `pokobot-waha-backend`, `ivo-work/muse2api`, `ivo-work/muse-gateway`, `invitable-glass-landing`, `cashflow`, `reelmotion`, `stamppop`, `antigravity-app-catalog`, `pokoads`, `educheck`, `nataarta`, `dashdish`, `presensync`, `kaskampung`, `kasir-umkm`, `meowney`, `eventphoto-ai`, `dolan`, `legologic`, `proclima`, `wedding-smart-reception`, `hypewatch`, `rhapsody`, `iris-pms`, `nalarasa-os`, `creatorhub`, `hospitalingo`, `phantom-wave`, `xxlchicken-soundlab`, `Instadeck`, dll.).

---

## 3. Daftar File `.env` (Nama Key Saja — Tanpa Nilai)

Semua file berikut di-ignore oleh Git dan perlu dikonfigurasi ulang (atau dipindahkan secara aman via secret manager / Vercel / VPS) untuk Remote Agents:

1. **`scratch/ping-clone-poc/.env`** (12 keys):
   `WAHA_BASE_URL`, `WAHA_SESSION_NAME`, `WAHA_API_KEY`, `AI_API_BASE_URL`, `AI_API_KEY`, `AI_MODEL`, `AUTO_REPLY_ENABLED`, `AUTO_REPLY_WHITELIST`, `BOT_NAME`, `BUSINESS_NAME`, `BUSINESS_DESCRIPTION`, `BUSINESS_FAQ`
2. **`scratch/hotel-absen-backup/.env`** (7 keys):
   `DATABASE_URL`, `DATABASE_SSL`, `GCS_BUCKET_URI`, `GOOGLE_APPLICATION_CREDENTIALS`, `GCP_SERVICE_ACCOUNT_JSON`, `HR_ADMIN_PASSWORD`, `SESSION_SECRET`
3. **`scratch/lakonai/.env`** (8 keys):
   `LAKON_USERNAME`, `LAKON_PASSWORD`, `GOOGLE_API_KEY`, `GOOGLE_VIDEO_MODEL`, `GOOGLE_DIRECTOR_MODEL`, `GOOGLE_IMAGE_MODEL`, `PORT`, `HOST`
4. **`scratch/legologic/.env.local`** (12 keys):
   `SAKELAR_API_BASE`, `SAKELAR_API_KEY`, `SAKELAR_MODEL`, `NEXT_PUBLIC_APP_NAME`, `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`, `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID`, `NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID`, `VERCEL_OIDC_TOKEN`
5. **`scratch/nalarasa-os/.env` & `.env.production`** (40 / 39 keys):
   `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `NEON_AUTH_BASE_URL`, `NEON_PROJECT_ID`, `PG*`, `POSTGRES_*`, `VITE_NEON_AUTH_URL`, `BANK_TOKEN_SECRET`, `VERCEL*`, `TURBO_*`, `NX_DAEMON`
6. **`scratch/xxlchicken-soundlab/.env.local`** (3 keys):
   `PIAPI_KEY`, `GOAPI_KEY`, `UDIO_API_KEY`
7. **`Documents/ChatGPT/DARYAPEDIA/.env.local`** (2 keys):
   `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`
8. **`Documents/ChatGPT/NALARASA/.env` & `.env.production`** (2 / 1 keys):
   `VITE_GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_ID`
9. **`Documents/ChatGPT/WHATSAPP BOT/.env`** (29 keys):
   `HOST`, `PORT`, `PUBLIC_ORIGIN`, `OMNI_TRANSPORT`, `OMNI_ADMIN_PASSWORD`, `OMNI_OPERATOR_PASSWORD`, `OMNI_VIEWER_PASSWORD`, `OMNI_SUPERADMIN_USERNAME`, `OMNI_SUPERADMIN_PASSWORD`, `OMNI_AI_TOKEN`, `SHEET_ID_{INSTADECK,DJRENT,INDOVOICEOVER,BIKINJINGLE}`, `SHEET_CAMPAIGN_GID_*`, `MAILKETING_API_TOKEN`, `MAILKETING_SENDER_{EMAIL,NAME}_*`, `REPLIZ_ACCESS_KEY`, `REPLIZ_SECRET_KEY`
10. **`Documents/ChatGPT/WHATSAPP BOT/.tools/deploy/.env`** (34 keys):
    Sama seperti di atas + `OMNI_UNSUBSCRIBE_SECRET`, `UNSUBSCRIBE_BASE_URL`, `OMNI_WORKER_MODE`, `OMNI_DATA_DIR`, `WAHA_BASE_URL`, `WAHA_API_KEY`, `WAHA_SESSION_INSTADECK`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `OMNI_WA_LIVE_ENABLED`
11. **`Documents/ChatGPT/WHATSAPP BOT/waha-local/.env`** (5 keys):
    `WAHA_API_KEY`, `WAHA_DASHBOARD_USERNAME`, `WAHA_DASHBOARD_PASSWORD`, `WHATSAPP_SWAGGER_USERNAME`, `WHATSAPP_SWAGGER_PASSWORD`
12. **Vercel OIDC token only (`.env.local` — otomatis bisa di-pull ulang via `vercel env pull`)**:
    `dashdimsum`, `cashflow`, `creatorhub`, `dolan`, `pokoads`, `proclima` (`VERCEL_OIDC_TOKEN`).

---

## 4. Rules, Skills, Plugins & Konfigurasi Pribadi (`~/.gemini` & `~/.agents`)

| Lokasi | Isi | Catatan Migrasi |
| :--- | :--- | :--- |
| `~/.gemini/config/skills/` | **65 skills** (BigQuery, GCP, Dataform, dbt, Hallmark, Ponytail, IG suite, CLI-Anything, Instabox, dll.) | Salin folder atau sinkronkan ke repo dotfiles/skills pribadi. |
| `~/.gemini/antigravity/skills/` | **13 skills** (`audit-hosting`, `audit-vps`, `connect-domain`, `deploy-to-hosting`, `deploy-to-vps`, `hostinger-headless`, `maintain-wordpress`, `make-website-agent-ready`, `migrate-to-hosting`, `provision-vps`, `secure-vps`, `troubleshoot-vps`, `troubleshoot-website`) | Wajib ikut jika Remote Agent mengelola VPS/Hostinger. |
| `~/.agents/skills/` | **65 skills** (44 dari `.skill-lock.json` + **21 custom/untracked**, termasuk **`vps-dimsum-takeover`**, `instabox*`, `understand*`, `huashu-motion`, `video-explainer`, `reverse-engineer-anything`, `impeccable`, `taste-skill`, `ui-ux-pro-max`, `kubai-icons`) | Sangat penting — terutama `vps-dimsum-takeover` untuk operasional `vps-dimsum` & `dashdimsum`. |
| `~/.gemini/config/plugins/` | **5 plugins**: `figma`, `gdrive`, `gsheets`, `vercel-plugin`, `googlecloudtools.datacloud_telemetry` | Re-install & re-auth di Remote Agents. |
| `~/.gemini/config/mcp_config.json` | **22 MCP server**: `context7`, `data-agent-kit`, `github-mcp-server`, `google-compute-engine`, `google-developer-knowledge`, `instabox`, `instadeck`, `netlify`, `notebooks`, `prisma-mcp-server`, `rea`, `supabase`, `visualization`, `wordpress`, `hostinger-*` (8 server) | Migrasikan struktur server & masukkan ulang token/OAuth secara aman (jangan commit raw file jika berisi token). |
| `~/.gemini/antigravity/mcp_config.json` | **8 Hostinger MCP server** | Sudah tercakup di config utama. |

---

## 5. File & Folder Non-Git yang Perlu Ikut Dipindah

### Folder Proyek Non-Git (Aktif Nov–Des 2026)
- **Des 2026:** `scratch/pokomail`, `scratch/pokoweb`, `scratch/hotel-absen-backup`, `scratch/rea-motion-graphics`, `scratch/emeraldgate`
- **Nov 2026:** `scratch/fluxy-website`, `scratch/fluxy-brand-guidelines`, `scratch/fluxy-dashboard`, `~/proyek-ui`, `scratch/starline-erp`, `scratch/erp-furniture-demo`, `scratch/fluentify-ai`, `scratch/risetika-web`, `scratch/horison-dashboard`, `scratch/Fluxy_Pitch_Deck_Master_23_Slide`

### Dokumen & Script Lepas di `~/.gemini/antigravity/scratch/`
- `VPS_DIMSUM_TAKEOVER_A_TO_Z.md` (11.9 KB, 8 Des 2026) — dokumentasi takeover `vps-dimsum`
- `instadeck-brand-strategy.md` (28 KB, 30 Nov 2026)
- Script utilitas: `capture_new_apps.mjs`, `capture_nalarasa.mjs`, `capture_cdp.mjs`, `build_catalog_data.py`
- Aset presentasi & katalog: `Fluxy_Pitch_Deck_Master_23_Slide.pptx` / `.zip`, `katalog.zip`, `katalog_assets_update.zip`

---

## 6. Rencana Aksi (Menunggu Konfirmasi Anda)

Belum ada `git commit`, `git push`, atau pembuatan repo GitHub yang dijalankan. Mohon konfirmasi item mana saja yang ingin dieksekusi sekarang:

1. **Commit & push perubahan kode lokal** pada repo yang sudah punya remote GitHub (`estimate`, `haip-repo`, `lakonai`, `cob`).
2. **Commit & push `.gitignore`** pada 5 repo (`catatbelanja`, `pamongwarga`, `nalaniaga`, `sapaumat`, `nextq`) dan set upstream tracking untuk `ping-clone-poc` & `DARYAPEDIA`.
3. **Buat repo GitHub baru (private) & push** untuk repo tanpa remote (`orchestrator`, `hospitalingo-admin`, `NALARASA`, `KALASELA`, `WHATSAPP BOT`) dan/atau proyek non-Git aktif (`pokomail`, `pokoweb`, `hotel-absen-backup`, `rea-motion-graphics`).
4. **Salin `HANDOFF.md`** ini ke folder proyek tertentu (misalnya `dashdimsum`, `ping-clone-poc`, `orchestrator`) agar langsung terbaca oleh Remote Agents saat clone.
