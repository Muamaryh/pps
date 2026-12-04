// ==========================================================================
// CLIENT HELPER: AUTO-IMPORT EXTERNAL PHOTO URLS -> CATBOX (/cdn-catbox/)
// Automatically falls back to crisp HD WebP/JPEG compression when Catbox
// rejects serverless IPs ("Invalid uploader"), so bulk paste always succeeds.
// ==========================================================================

const CATBOX_IMPORT_ENDPOINT = "/.netlify/functions/import-to-catbox";

export function normalizeCatboxProxyUrl(rawUrl) {
  const clean = String(rawUrl || "").trim().replace(/^[<("']+|[>)"']+$/g, "");
  if (!clean) return "";

  const proxyMatch = clean.match(/^\/cdn-catbox\/([A-Za-z0-9._-]+)$/);
  if (proxyMatch) return `/cdn-catbox/${proxyMatch[1]}`;

  const ownDomainProxy = clean.match(
    /^https?:\/\/[^/]+\/cdn-catbox\/([A-Za-z0-9._-]+)(?:[?#].*)?$/i
  );
  if (ownDomainProxy) return `/cdn-catbox/${ownDomainProxy[1]}`;

  const directMatch = clean.match(
    /^https?:\/\/files\.catbox\.moe\/([A-Za-z0-9._-]+)(?:[?#].*)?$/i
  );
  if (directMatch) return `/cdn-catbox/${directMatch[1]}`;

  return clean;
}

export function isCatboxProxyUrl(url) {
  return /^\/cdn-catbox\/[A-Za-z0-9._-]+$/.test(String(url || "").trim());
}

export function isImgbbUrl(url) {
  return /^https:\/\/i\.ibb\.co(?:\.com)?\/[A-Za-z0-9/_.-]+(?:\?.*)?$/i.test(
    String(url || "").trim()
  );
}

export function isValidPhotoLinkInput(url) {
  const clean = String(url || "").trim().replace(/^[<("']+|[>)"']+$/g, "");
  return isCatboxProxyUrl(clean) || /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(clean);
}

function compressBlobToPermanentHdDataUrl(
  blob,
  maxDimension = 1080,
  quality = 0.78,
  maxDataUrlBytes = 420000
) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const origW = img.naturalWidth || img.width;
        const origH = img.naturalHeight || img.height;

        const encodeAt = (dim, q) => {
          let width = origW;
          let height = origH;
          if (width > dim || height > dim) {
            if (width >= height) {
              height = Math.round((height * dim) / width);
              width = dim;
            } else {
              width = Math.round((width * dim) / height);
              height = dim;
            }
          }
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, width);
          canvas.height = Math.max(1, height);
          const ctx = canvas.getContext("2d");
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

          let out = canvas.toDataURL("image/webp", q);
          if (!out || !out.startsWith("data:image/webp")) {
            out = canvas.toDataURL("image/jpeg", q);
          }
          return out;
        };

        // Prefer crisp HD WebP; step down cleanly if a very detailed poster exceeds safe Firestore blob cap
        const attempts = [
          [maxDimension, quality],
          [maxDimension, Math.max(0.62, quality - 0.12)],
          [Math.min(960, maxDimension), 0.62],
          [820, 0.54],
        ];
        let dataUrl = "";
        for (const [dim, q] of attempts) {
          dataUrl = encodeAt(dim, q);
          if (dataUrl.length <= maxDataUrlBytes) break;
        }
        resolve(dataUrl);
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Gagal memproses gambar hasil unduhan."));
    };
    img.src = objectUrl;
  });
}

export async function importImageUrlToCatbox(rawUrl) {
  const normalized = normalizeCatboxProxyUrl(rawUrl);
  if (!normalized) {
    return { ok: false, originalUrl: rawUrl, error: "URL gambar kosong." };
  }

  // Already hosted permanently on Catbox or ImgBB -> keep directly
  if (isCatboxProxyUrl(normalized) || isImgbbUrl(normalized)) {
    return {
      ok: true,
      url: normalized,
      originalUrl: rawUrl,
      provider: isImgbbUrl(normalized) ? "imgbb" : "catbox",
      alreadyHosted: true,
    };
  }

  try {
    const resp = await fetch(CATBOX_IMPORT_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: normalized }),
    });

    const contentType = String(resp.headers.get("content-type") || "").toLowerCase();

    // Automatic permanent HD fallback when Catbox rejects serverless IP ("Invalid uploader")
    if (resp.ok && contentType.startsWith("image/")) {
      const blob = await resp.blob();
      const permanentDataUrl = await compressBlobToPermanentHdDataUrl(blob, 1080, 0.78);
      return {
        ok: true,
        url: permanentDataUrl,
        originalUrl: rawUrl,
        usedFallback: true,
      };
    }

    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data?.ok || !data?.url) {
      return {
        ok: false,
        originalUrl: rawUrl,
        error: data?.error || `Gagal menyimpan gambar permanen (HTTP ${resp.status}).`,
      };
    }
    return {
      ok: true,
      url: data.url,
      catboxUrl: data.catboxUrl || "",
      provider: data.provider || "catbox",
      originalUrl: rawUrl,
      alreadyHosted: Boolean(data.alreadyHosted),
    };
  } catch (err) {
    return {
      ok: false,
      originalUrl: rawUrl,
      error: `Koneksi gagal saat menyimpan gambar (${err?.message || "network error"}).`,
    };
  }
}

export async function importImageUrlsToCatbox(urls, { concurrency = 1, onProgress } = {}) {
  const list = Array.isArray(urls) ? urls : [];
  const results = new Array(list.length);
  let nextIndex = 0;
  let completed = 0;

  async function worker() {
    while (nextIndex < list.length) {
      const idx = nextIndex++;
      results[idx] = await importImageUrlToCatbox(list[idx]);
      completed++;
      if (typeof onProgress === "function") {
        onProgress(completed, list.length);
      }
      // Small spacing between sequential imports to avoid triggering upstream rate limits
      if (nextIndex < list.length && concurrency === 1) {
        await new Promise((r) => setTimeout(r, 250));
      }
    }
  }

  const workerCount = Math.min(Math.max(1, concurrency), Math.max(1, list.length));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

function compressFileToUploadBlob(file, maxDimension = 1920, quality = 0.86) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;
        if (width > maxDimension || height > maxDimension) {
          if (width >= height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        const ctx = canvas.getContext("2d");
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(objectUrl);
            if (blob) resolve(blob);
            else reject(new Error("Gagal mengonversi gambar untuk unggahan."));
          },
          "image/webp",
          quality
        );
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("File tidak dapat dibaca sebagai gambar."));
    };
    img.src = objectUrl;
  });
}

/**
 * Upload a local File directly to Catbox (/cdn-catbox/<filename>).
 * Files > 4.5 MB are lightly resized to Full HD WebP so they fit within Netlify's 6 MB payload limit.
 * If Catbox rejects the serverless IP ("Invalid uploader"), automatically falls back to permanent HD WebP dataUrl.
 */
export async function uploadImageFileToCatbox(file) {
  if (!file) {
    return { ok: false, error: "File gambar tidak ditemukan." };
  }

  let uploadBlob = file;
  let uploadName = file.name || "photo.webp";

  // Keep payload cleanly under Netlify's 6 MB function request body limit
  if (file.size > 4.5 * 1024 * 1024) {
    try {
      uploadBlob = await compressFileToUploadBlob(file, 1920, 0.86);
      uploadName = `${(file.name || "photo").replace(/\.[^.]+$/, "")}.webp`;
    } catch {
      // Fall through to local fallback below if compression fails
    }
  }

  try {
    const form = new FormData();
    form.append("file", uploadBlob, uploadName);

    const resp = await fetch(CATBOX_IMPORT_ENDPOINT, {
      method: "POST",
      body: form,
    });
    const data = await resp.json().catch(() => null);
    if (resp.ok && data?.ok && data?.url) {
      return {
        ok: true,
        url: data.url,
        catboxUrl: data.catboxUrl || "",
        provider: data.provider || "catbox",
        usedCatbox: true,
      };
    }
  } catch {
    // Fallback cleanly below
  }

  // Automatic permanent HD fallback (<= 2 MB) if Catbox is unavailable or blocks serverless IP
  try {
    const fallbackDataUrl = await compressBlobToPermanentHdDataUrl(file, 1080, 0.78);
    return {
      ok: true,
      url: fallbackDataUrl,
      usedFallback: true,
    };
  } catch (err) {
    return {
      ok: false,
      error: err?.message || `Gagal memproses foto "${file.name}".`,
    };
  }
}
