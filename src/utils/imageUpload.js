// ==========================================================================
// CLIENT HELPER: PERMANENT HD IMAGE UPLOAD & URL IMPORT -> IMGBB
// Automatically falls back to crisp HD WebP compression (stored per-photo in
// Firestore) if ImgBB is temporarily unavailable.
// ==========================================================================

const IMAGE_UPLOAD_ENDPOINT = "/.netlify/functions/upload-image";

export function normalizePhotoUrl(rawUrl) {
  return String(rawUrl || "").trim().replace(/^[<("']+|[>)"']+$/g, "");
}

export function isImgbbUrl(url) {
  return /^https:\/\/i\.ibb\.co(?:\.com)?\/[A-Za-z0-9/_.-]+(?:\?.*)?$/i.test(
    String(url || "").trim()
  );
}

export function isValidPhotoLinkInput(url) {
  const clean = normalizePhotoUrl(url);
  return /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(clean);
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

export async function importImageUrlToCloud(rawUrl) {
  const normalized = normalizePhotoUrl(rawUrl);
  if (!normalized) {
    return { ok: false, originalUrl: rawUrl, error: "URL gambar kosong." };
  }

  // Already permanently hosted on ImgBB -> keep directly
  if (isImgbbUrl(normalized)) {
    return {
      ok: true,
      url: normalized,
      originalUrl: rawUrl,
      provider: "imgbb",
      alreadyHosted: true,
    };
  }

  try {
    const resp = await fetch(IMAGE_UPLOAD_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: normalized }),
    });

    const contentType = String(resp.headers.get("content-type") || "").toLowerCase();

    // Automatic permanent HD fallback if ImgBB is temporarily unavailable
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
      provider: data.provider || "imgbb",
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

export async function importImageUrlsToCloud(urls, { concurrency = 1, onProgress } = {}) {
  const list = Array.isArray(urls) ? urls : [];
  const results = new Array(list.length);
  let nextIndex = 0;
  let completed = 0;

  async function worker() {
    while (nextIndex < list.length) {
      const idx = nextIndex++;
      results[idx] = await importImageUrlToCloud(list[idx]);
      completed++;
      if (typeof onProgress === "function") {
        onProgress(completed, list.length);
      }
      if (nextIndex < list.length && concurrency === 1) {
        await new Promise((r) => setTimeout(r, 200));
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
 * Upload a local File directly to ImgBB HD.
 * Files > 4.5 MB are lightly resized to Full HD WebP so they fit within Netlify's 6 MB payload limit.
 * Falls back cleanly to permanent HD WebP dataUrl (stored per-photo in Firestore) if ImgBB is unavailable.
 */
export async function uploadImageFileToCloud(file) {
  if (!file) {
    return { ok: false, error: "File gambar tidak ditemukan." };
  }

  let uploadBlob = file;
  let uploadName = file.name || "photo.webp";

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

    const resp = await fetch(IMAGE_UPLOAD_ENDPOINT, {
      method: "POST",
      body: form,
    });
    const data = await resp.json().catch(() => null);
    if (resp.ok && data?.ok && data?.url) {
      return {
        ok: true,
        url: data.url,
        provider: data.provider || "imgbb",
        usedCloud: true,
      };
    }
  } catch {
    // Fallback cleanly below
  }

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
