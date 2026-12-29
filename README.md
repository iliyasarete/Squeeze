# 📦 Squeeze — Shrink Images, Keep the Quality

<div align="center">
<img src="assets/demo.svg" alt="Squeeze — animated demo" width="100%"/>
</div>

> Batch-compress images entirely in your browser. Drop a folder of photos, pick WebP, JPEG or PNG, slide the quality, compare before/after, and download everything as one ZIP. Nothing ever leaves your device.

**▶ Live demo:** https://iliyasarete.github.io/Squeeze/

## 🗜️ What's inside

- **Batch processing** — drag & drop, click to browse, or paste from clipboard; dozens of images at once
- **Three output formats:** WebP (smallest), JPEG (universal), PNG (lossless)
- **Quality slider** with live re-encoding and per-image size savings badges
- **Max dimension limiter** — Original, 2560, 1920, 1280 or 800 px (aspect ratio preserved)
- **Before/after compare slider** — drag the divider to inspect quality on the actual compressed result
- **Download individually** or **all at once as a ZIP**
- **Hand-rolled ZIP writer** — CRC-32 checksums, STORE method, nested paths, valid archive. No JSZip, no CDN, zero dependencies
- **100% private** — processing uses the Canvas API locally; no uploads, no servers, works offline

## 🔬 Verified (tested in Node + real unzip before shipping)

- **56 automated checks** on the pure core
- `formatBytes` and savings maths verified (e.g. 12,400,000 bytes → "11.8 MB")
- Filename deduplication, extension rewriting and slugging verified
- **ZIP output verified end-to-end** by extracting a generated archive with Windows `Expand-Archive` — binary files, nested folders and empty files round-trip perfectly

## 🚀 Run

Open `index.html` — pure JavaScript + Canvas 2D, zero libraries, works offline. Drop a PNG and watch it shrink.

## ❤️ Author

Made by [@iliyasarete](https://github.com/iliyasarete) · MIT License · ⭐ Star it if your image folder just lost 90% of its weight.
