# KaryaFlow — Portal Karyawan Modern, HRIS & Asisten AI

**KaryaFlow** adalah aplikasi web *Employee Self-Service* (ESS) dan *Human Resource Information System* (HRIS) *full-stack* yang dibangun menggunakan **Next.js 16 (App Router)**, **React 19**, **TypeScript**, **Tailwind CSS v4**, **Prisma v7 (PostgreSQL)**, serta terintegrasi dengan **Gemini AI (`@google/genai`)**.

Aplikasi ini dirancang untuk menggantikan pencatatan absensi manual (seperti chat WhatsApp atau rekap spreadsheet terpisah) menjadi satu alur kerja yang terukur: mulai dari presensi GPS berbasis peta radar, pengajuan cuti transaksional, evaluasi KPI, penggajian deterministik hingga cetak slip gaji A4.

---

## Daftar Isi

1. [Peta Peran (RBAC) & Akun Demo](#1-peta-peran-rbac--akun-demo)
2. [Alur Kerja Aplikasi Lengkap (End-to-End Workflow)](#2-alur-kerja-aplikasi-lengkap-end-to-end-workflow)
   - [Diagram Alur Utama](#diagram-alur-utama)
   - [Tahap A — Login & Keamanan Sesi (`/login`)](#tahap-a--login--keamanan-sesi-login)
   - [Tahap B — Alur Harian Karyawan (`EMPLOYEE`)](#tahap-b--alur-harian-karyawan-employee)
   - [Tahap C — Alur Operasional HR (`HR_ADMIN`)](#tahap-c--alur-operasional-hr-hr_admin)
   - [Tahap D — Alur Pengawasan Manajemen (`EXECUTIVE`)](#tahap-d--alur-pengawasan-manajemen-executive)
3. [Fitur Gemini AI Terintegrasi](#3-fitur-gemini-ai-terintegrasi)
4. [Peta Rute Halaman](#4-peta-rute-halaman)
5. [Tech Stack](#5-tech-stack)
6. [Panduan Instalasi & Menjalankan Lokal](#6-panduan-instalasi--menjalankan-lokal)
7. [Pengujian (Unit Test & Playwright E2E)](#7-pengujian-unit-test--playwright-e2e)
8. [Checklist Deployment (Vercel + Neon PostgreSQL)](#8-checklist-deployment-vercel--neon-postgresql)

---

## 1. Peta Peran (RBAC) & Akun Demo

KaryaFlow memisahkan tabel akun autentikasi (`User`) dengan profil kepegawaian (`EmployeeProfile` yang bersifat opsional). Artinya, HR Admin maupun Executive tetap dapat melakukan pengawasan tanpa harus memiliki catatan absensi atau slip gaji pribadi.

Semua akun demo menggunakan kata sandi default **`password123`**:

| Email | Role | Profil Pegawai | Fungsi di Aplikasi |
| :--- | :--- | :--- | :--- |
| `budi@karyaflow.id` | `EMPLOYEE` | `KF-2026-001` (Budi Santoso) | Karyawan standar: presensi GPS, ajukan cuti, pantau KPI, & cek slip gaji |
| `siti@karyaflow.id` | `HR_ADMIN` | `KF-2026-002` (Siti Rahmawati) | HR Manager: kelola cuti/KPI/payroll/kantor sekaligus memiliki absensi & gaji pribadi (diawasi Executive) |
| `admin@karyaflow.id` | `HR_ADMIN` | `null` | Admin sistem non-pegawai: kelola seluruh operasional HR tanpa profil pegawai |
| `bos@karyaflow.id` | `EXECUTIVE` | `null` (Hendra Wijaya) | Pimpinan (**Read-Only**): memantau kedisiplinan HR, SLA cuti, status payroll, & performa tim |

---

## 2. Alur Kerja Aplikasi Lengkap (End-to-End Workflow)

### Diagram Alur Utama

```mermaid
flowchart TD
    A["1. Login (/login)<br/>Email + Password / Demo Login"] --> B{"Cek Role User"}

    B -->|EMPLOYEE| E1["2. Presensi GPS (/presensi)<br/>Haversine Check vs Radar Map"]
    E1 -->|"Dalam radius <= 100m"| E2["Status: WFO<br/>Cek jam masuk WIB (<= 09:00 PRESENT, >= 09:01 LATE)"]
    E1 -->|"Luar radius > 100m"| E3["Status: WFH<br/>Wajib isi catatan kerja >= 3 karakter"]
    E2 --> E4["Clock-Out di akhir jam kerja"]
    E3 --> E4

    E4 --> E5["3. Ajukan Cuti (/cuti)<br/>Hitung hari kerja Senin-Jumat & cek bentrok"]
    E5 --> H1["4. Review HR_ADMIN (/cuti)<br/>Proteksi Anti Self-Approval"]
    H1 -->|APPROVED| H2["Transaksi Atomik:<br/>Potong leaveQuota & catat ON_LEAVE"]
    H1 -->|REJECTED| H3["Wajib isi catatan penolakan"]

    H2 --> H4["5. Evaluasi Performa (/performa)<br/>Skor Objektif Presensi + Skor Tugas & AI Drafter"]
    E4 --> H4

    H4 --> P1["6. Proses Payroll (/payroll)<br/>Generate DRAFT -> Verifikasi PROCESSED -> Cair PAID"]
    P1 --> P2["7. Cetak Slip Gaji A4 (/print/payroll/[id])"]

    B -->|HR_ADMIN| H1
    B -->|EXECUTIVE| X1["Dashboard Pengawasan Read-Only (/)<br/>SLA Cuti, Disiplin HR, AI Executive Brief"]
```

---

### Tahap A — Login & Keamanan Sesi (`/login`)

1. Pengguna membuka `/login` (pengguna yang belum login otomatis diarahkan ke halaman ini).
2. Login menggunakan email & password (diverifikasi dengan `crypto.scryptSync`) atau klik tombol **Demo Login** jika `NEXT_PUBLIC_DEMO_MODE="true"`.
3. Server menerbitkan *HTTP-only session cookie* bertanda tangan HMAC-SHA256 (`SESSION_SECRET`) lalu mengarahkan pengguna ke halaman `/` sesuai perannya.

---

### Tahap B — Alur Harian Karyawan (`EMPLOYEE`)

#### 1. Memantau Ringkasan di Dashboard (`/`)
- Melihat status presensi hari ini, ringkasan jam kerja bulanan, sisa kuota cuti, dan skor KPI terakhir.
- Dapat membuka widget chat **KaryaFlow Copilot** di pojok kanan bawah untuk menanyakan data pribadinya (sisa cuti, jam hadir, rincian gaji terakhir).

#### 2. Melakukan Presensi GPS & Peta Radar (`/presensi`)
- Browser mendeteksi koordinat GPS pengguna (atau menggunakan tombol **Simulasi WFO / WFH** saat `NEXT_PUBLIC_DEMO_MODE="true"`).
- Koordinat ditampilkan di **Peta Radar OpenStreetMap (Leaflet)** dengan opsi ganti tampilan ke **Google Maps** *embed*.
- Saat menekan **Clock-In**, server menghitung jarak menggunakan rumus **Haversine** terhadap koordinat kantor aktif (default: `DumbWays Indonesia (Depok)`, radius `100m`, jam masuk `09:00` WIB `Asia/Jakarta`):
  - **Dalam Radius (`<= 100m`):** Tercatat sebagai **WFO**. Jika absen `<= 09:00:59` WIB berstatus `PRESENT`; jika `>= 09:01:00` WIB otomatis tercatat `LATE` beserta jumlah menit keterlambatan (`lateMinutes`).
  - **Di Luar Radius (`> 100m`):** Tercatat sebagai **WFH** dan pengguna **wajib mengisi catatan kerja minimal 3 karakter**.
- Pengguna tidak bisa melakukan Clock-In dua kali pada tanggal yang sama (`YYYY-MM-DD`) atau pada hari yang berstatus cuti (`ON_LEAVE`).
- Di akhir jam kerja, pengguna menekan **Clock-Out** untuk merekam waktu dan lokasi pulang.

#### 3. Mengajukan Cuti & Izin (`/cuti`)
- Pilih jenis cuti: **ANNUAL** (Cuti Tahunan — memotong kuota), **SICK** (Sakit), atau **SPECIAL** (Izin Khusus / *Unpaid Leave*).
- Pilih tanggal mulai & selesai: sistem otomatis hanya menghitung hari kerja **Senin–Jumat** dan menolak jika tanggal bertabrakan (*overlap*) dengan pengajuan `PENDING`/`APPROVED` lain atau jika saldo cuti `ANNUAL` tidak mencukupi.
- Status awal pengajuan adalah `PENDING` hingga ditinjau oleh `HR_ADMIN`.

#### 4. Melihat Scorecard Performa (`/performa`)
- Melihat dua metrik objektif yang dihitung otomatis dari data presensi bulan berjalan:
  - **Tingkat Kehadiran (`attendanceRate`):** `(Hadir + Terlambat + Cuti) / Hari Kerja Efektif × 100%`
  - **Tingkat Ketepatan Waktu (`punctualityRate`):** `Hadir Tepat Waktu / (Hadir Tepat Waktu + Terlambat) × 100%`
- Melihat nilai penyelesaian tugas (`taskCompletionRate`) dan catatan evaluasi dari manajer/HR.

#### 5. Mengecek & Mencetak Slip Gaji (`/payroll` & `/print/payroll/[id]`)
- Karyawan hanya dapat melihat slip gaji miliknya yang sudah berstatus **`PROCESSED`** atau **`PAID`** (`DRAFT` disembunyikan).
- Mengklik tombol cetak akan membuka tampilan slip gaji format **A4** siap cetak/simpan PDF di `/print/payroll/[id]`.

---

### Tahap C — Alur Operasional HR (`HR_ADMIN`)

#### 1. Mengatur Geofencing & Jam Kantor (`/pengaturan`)
- Menu eksklusif `HR_ADMIN` untuk memperbarui nama kantor, titik koordinat (`latitude` & `longitude`), batas radius radar (`maxRadiusMeters`), dan batas jam masuk (`workStartTime`).

#### 2. Meninjau & Memproses Cuti (`/cuti`)
- HR memantau daftar pengajuan cuti yang masuk dengan badge `PENDING`.
- **Proteksi Anti Self-Approval:** Jika `HR_ADMIN` memiliki profil pegawai (seperti `siti@karyaflow.id`), sistem memblokirnya agar tidak dapat menyetujui atau menolak pengajuan cutinya sendiri.
- **Setujui (`APPROVED`):** Dijalankan dalam transaksi atomik (`prisma.$transaction`) yang langsung memotong `leaveQuota` (khusus `ANNUAL`) dan menuliskan catatan kehadiran `ON_LEAVE` untuk setiap hari kerja di rentang cuti tersebut.
- **Tolak (`REJECTED`):** Wajib mengisi catatan alasan penolakan (`rejectionNote`) minimal 3 karakter agar karyawan mengetahui alasannya.

#### 3. Menilai KPI Karyawan (`/performa`)
- HR memilih karyawan pada periode bulan/tahun tertentu, mengisi nilai subjektif `taskCompletionRate` (`0–100`) dan catatan evaluasi manajer melalui modal evaluasi.
- Dapat menekan tombol **Susun dengan AI** untuk membuat draf catatan feedback profesional berdasarkan persentase kehadiran dan ketepatan waktu karyawan.

#### 4. Menjalankan Siklus Payroll Bulanan (`/payroll`)
- Perhitungan gaji berjalan secara **deterministik di server** (tanpa campur tangan AI):
  - **Denda Terlambat:** `Jumlah Terlambat (LATE) × Rp 25.000`
  - **Potongan Unpaid Leave (`SPECIAL` disetujui):** `Math.round(Jumlah Hari × (Gaji Pokok / 22))`
  - **Potongan Pajak & BPJS:** `Math.round(Gaji Pokok × 5%)`
  - **Gaji Bersih (`netSalary`):** `Gaji Pokok + Tunjangan Tetap - (Denda Terlambat + Potongan Unpaid Leave + Pajak/BPJS)`
- **Siklus Status (*Immutability*):**
  1. **Generate (`DRAFT`):** HR menghitung slip gaji seluruh pegawai `ACTIVE`/`PROBATION` pada bulan & tahun terpilih. Generate ulang hanya memperbarui status `DRAFT` dan tidak akan menimpa slip yang sudah `PROCESSED` atau `PAID`.
  2. **Verifikasi (`PROCESSED`):** Slip gaji dikunci dan mulai terlihat oleh karyawan.
  3. **Tandai Cair (`PAID`):** Status final dengan timestamp `paidAt`, siap dicetak melalui `/print/payroll/[id]`.

---

### Tahap D — Alur Pengawasan Manajemen (`EXECUTIVE`)

1. Saat `bos@karyaflow.id` masuk ke `/`, aplikasi menampilkan **Executive Oversight Dashboard** dalam mode **Read-Only**.
2. Memantau:
   - Kedisiplinan presensi staf HR sendiri (keterlambatan & kepatuhan waktu).
   - SLA pemrosesan cuti HR dan antrean persetujuan yang masih menggantung.
   - Progres status penggajian bulanan (`DRAFT` / `PROCESSED` / `PAID`).
   - Scorecard performa seluruh departemen.
3. Seluruh tombol mutasi (approve/reject cuti, generate payroll, edit KPI) disembunyikan/diblokir di server, dan akses langsung ke `/pengaturan` ditolak.

---

## 3. Fitur Gemini AI Terintegrasi

KaryaFlow menggunakan SDK resmi **`@google/genai`** dengan model default **`gemini-3.5-flash-lite`** (stateless `store: false`) pada sisi server (`src/services/ai.service.ts`):

1. **AI Executive & HR Brief (`AiBriefCard` di `/`):**
   - Tersedia khusus untuk role `EXECUTIVE` dan `HR_ADMIN`.
   - Menghasilkan ringkasan kondisi operasional bulan berjalan, sorotan utama (keterlambatan, antrean cuti, status payroll), dan rekomendasi tindakan.
2. **AI KPI Feedback Drafter (`Susun dengan AI` di `/performa`):**
   - Tersedia untuk `HR_ADMIN` di dalam modal evaluasi KPI.
   - Menyusun draf catatan manajer yang objektif dan konstruktif berdasarkan metrik kehadiran, ketepatan waktu, serta penyelesaian tugas karyawan terkait.
3. **RBAC-Aware KaryaFlow Copilot (`AiCopilotWidget`):**
   - Tombol chat AI mengambang yang tersedia di seluruh halaman dashboard.
   - **Konteks Terkunci Per Role:** `EMPLOYEE` hanya menerima konteks data dirinya sendiri; `HR_ADMIN` mendapat konteks operasional HR; `EXECUTIVE` mendapat ringkasan eksekutif lintas tim.
4. **Pengaman Biaya & Fallback Mode:**
   - Dilengkapi *in-memory rate limiter* (`15` permintaan per `5` menit per user).
   - Jika `GEMINI_API_KEY` belum diisi di `.env`, fitur AI tetap berjalan dalam **mode preview fallback** sehingga aplikasi tidak error.

---

## 4. Peta Rute Halaman

| Rute | Akses Role | Keterangan |
| :--- | :--- | :--- |
| `/login` | Publik | Halaman login & 1-klik Demo Login |
| `/` | Semua (sesuai role) | Dashboard ringkasan karyawan / operasional HR / pengawasan Executive + AI Brief |
| `/presensi` | Semua | Terminal presensi GPS, peta radar Leaflet/Google Maps, & riwayat absensi WIB |
| `/cuti` | Semua | Form pengajuan cuti karyawan & tabel review HR (dengan anti self-approval) |
| `/payroll` | Semua | Slip gaji pribadi, generator payroll `DRAFT -> PROCESSED -> PAID` |
| `/performa` | Semua | Scorecard KPI objektif/subjektif & modal evaluasi + AI Feedback Drafter |
| `/pengaturan` | Khusus `HR_ADMIN` | Konfigurasi koordinat kantor, radius geofence, & jam masuk |
| `/print/payroll/[id]` | Pemilik Slip / `HR_ADMIN` / `EXECUTIVE` | Tampilan slip gaji formal ukuran A4 siap cetak |

---

## 5. Tech Stack

- **Framework:** Next.js 16.4.6 (App Router), React 19.3.0, TypeScript 5
- **Styling & Animasi:** Tailwind CSS v4, font `Bricolage Grotesque` + `Onest` + `JetBrains Mono`, `motion` v14
- **Database & ORM:** PostgreSQL (Neon), Prisma v7 (`@prisma/adapter-pg`, `pg`)
- **AI SDK:** `@google/genai` v3.7.0 (`gemini-3.5-flash-lite`)
- **Peta & Ikon:** Leaflet (`leaflet`), OpenStreetMap, Google Maps embed, `lucide-react`
- **Validasi & Keamanan:** Zod v4, HTTP-only HMAC-SHA256 session cookie, `crypto.scryptSync`
- **Testing:** Jest 30 (`@testing-library/react`), Playwright (`@playwright/test`)

---

## 6. Panduan Instalasi & Menjalankan Lokal

### 1. Clone & Install Dependensi
```bash
npm install
```

### 2. Konfigurasi `.env`
Buat file `.env` di root proyek:
```env
# Koneksi PostgreSQL (wajib)
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/karyaflow"

# Kunci penanda session cookie minimal 32 karakter (wajib)
SESSION_SECRET="ganti-dengan-string-acak-minimal-32-karakter"

# Menampilkan tombol login demo & simulasi GPS WFO/WFH (opsional)
NEXT_PUBLIC_DEMO_MODE="true"

# Kunci API Gemini untuk fitur AI live (opsional; tanpa ini masuk mode preview fallback)
GEMINI_API_KEY=""
# Opsional: override model default (default: gemini-3.5-flash-lite)
# GEMINI_MODEL="gemini-3.5-flash-lite"
```

### 3. Push Schema & Seed Data Demo
```bash
npx prisma db push
npx prisma generate
npx prisma db seed
```

### 4. Jalankan Server Development
```bash
npm run dev
```
Buka `http://localhost:3000`.

---

## 7. Pengujian (Unit Test & Playwright E2E)

- **Unit Test (Jest):**
  ```bash
  npm test
  ```
- **End-to-End Test (Playwright — 13 Skenario Lengkap):**
  Pastikan database sudah ter-seed, build aplikasi (`npm run build`), lalu jalankan:
  ```bash
  npm run test:e2e
  ```
  Cakupan 13 skenario di [tests/e2e/karyaflow.spec.ts](tests/e2e/karyaflow.spec.ts) meliputi: auth guard, simulasi GPS WFO/WFH, alur cuti lintas role, proteksi anti self-approval, siklus penuh payroll & slip A4, evaluasi KPI, mode read-only Executive, responsivitas mobile (`390x844`), pengaturan radius kantor, presensi nyata Clock-In/Clock-Out, serta integrasi Gemini AI.

---

## 8. Checklist Deployment (Vercel + Neon PostgreSQL)

1. Buat database di **Neon PostgreSQL** dan salin connection string.
2. Di **Vercel → Project Settings → Environments**, tambahkan variabel berikut untuk **Production** & **Preview**:
   - `DATABASE_URL`
   - `DATABASE_URL_POOLED` (jika menggunakan connection pooler Neon)
   - `SESSION_SECRET`
   - `NEXT_PUBLIC_DEMO_MODE` (`"true"` untuk showcase/portfolio)
   - `GEMINI_API_KEY` (isi API key Gemini aktif)
3. Jalankan `npx prisma db push` & `npx prisma db seed` ke database cloud sebelum pertama kali dibuka.
4. Setelah menambah/mengubah environment variable di Vercel, lakukan **Redeploy** agar perubahan terbaca oleh *serverless functions*.
