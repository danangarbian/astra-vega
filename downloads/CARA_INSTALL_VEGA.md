# Cara Pasang VEGA Extension v3.0.0 (Untuk Dosen & LP2M)

**VEGA** (*Verification & Extraction for Google-Scholar & Academic-data*) menghubungkan profil Google Scholar langsung ke **LYRA Live Knowledge Base** (`77.838+` jurnal Scopus/SINTA/DOAJ/Discontinued) dan mengekspor data siap impor ke **ASTRA**.

---

## 1. Google Chrome & Microsoft Edge (Paling Mudah)

1. Ekstrak file **`VEGA_Extension_v3.0.0.zip`** ke folder permanen (misal `D:\VEGA-Extension\`), **atau** langsung gunakan folder **`vega-extension-unpacked/`**.
2. Buka tab baru dan ketik di address bar:
   - Chrome: `chrome://extensions/`
   - Microsoft Edge: `edge://extensions/`
3. Nyalakan sakelar **Developer mode** di pojok kanan atas.
4. Klik tombol **Load unpacked** (Muat yang belum dikemas).
5. Pilih folder yang di dalamnya terdapat file **`manifest.json`** (yaitu folder `vega-extension-unpacked/`).
6. Klik ikon **Extensions (puzzle)** di toolbar browser lalu **Pin** ikon **VEGA**.

---

## 2. Mozilla Firefox (Mode Uji / Sementara)

1. Buka tab baru dan ketik **`about:debugging#/runtime/this-firefox`**.
2. Klik **Load Temporary Add-on...**.
3. Pilih file **`manifest.json`** di dalam folder `vega-extension-unpacked/`.

---

## 3. Penggunaan Pertama Kali

1. Buka popup ikon **VEGA** di toolbar -> klik **`🔄 Sync Cache LYRA Sekarang`** (unduh awal `~20,59 MB` ke IndexedDB lokal, berikutnya otomatis cek versi `4,7 KB` setiap 24 jam).
2. Buka profil Google Scholar dosen (`https://scholar.google.com/citations?user=...`).
3. Widget **VEGA** akan muncul otomatis di atas daftar publikasi lengkap dengan badge **`Q1–Q4`**, **`No-Q`**, **`⚠️ Discontinued`** (peringatan merah), **`S1–S6`**, **`🔓 DOAJ`**, dan **`💎 Diamond OA`**.
4. Jika ada jurnal yang namanya terpotong `...` di Scholar, klik **`🔍 Verifikasi ISSN (OpenAlex)`** agar VEGA mengambil DOI/ISSN lalu mencocokkannya ke LYRA.
5. Gunakan **`📊 Export XLS`** (18 kolom siap impor ASTRA) atau **`🚀 Export JSON ASTRA`**.
