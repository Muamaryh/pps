// ==========================================================================
// CLIENT HELPER: PERMANENT HD IMAGE UPLOAD & URL IMPORT -> IMGBB
// Automatically falls back to crisp HD WebP compression (stored per-photo in
// Firestore) if ImgBB is temporarily unavailable.
// ==========================================================================

const IMAGE_UPLOAD_ENDPOINT = "/.netlify/functions/upload-image";

export function normalizePhotoUrl(rawUrl) {
  const clean = String(rawUrl || "").trim().replace(/^[<("']+|[>)"']+$/g, "");
  if (!clean) return "";

  const proxiedRel = clean.match(/^\/cdn-ibb\/([A-Za-z0-9/._-]+)(?:\?.*)?$/i);
  if (proxiedRel) return `https://i.ibb.co/${proxiedRel[1]}`;

  const proxiedAbs = clean.match(/^https?:\/\/[^/]+\/cdn-ibb\/([A-Za-z0-9/._-]+)(?:\?.*)?$/i);
  if (proxiedAbs) return `https://i.ibb.co/${proxiedAbs[1]}`;

  return clean;
}

export function isImgbbUrl(url) {
  return /^https?:\/\/i\.ibb\.co(?:\.com)?\/[A-Za-z0-9/_.-]+(?:\?.*)?$/i.test(
    String(url || "").trim()
  );
}

export function isCloudinaryUrl(url) {
  return /^https:\/\/res\.cloudinary\.com\/[A-Za-z0-9_-]+\/image\/upload\/.+$/i.test(
    String(url || "").trim()
  );
}

/**
 * Rewrite ImgBB URLs to our same-origin `/cdn-ibb/` proxy path when rendered in the browser.
 * Bypasses ISP DNS/TrustPositif blocks and adblocker rules while keeping canonical URLs in Firestore.
 */
export function toDisplayPhotoUrl(rawUrl) {
  const clean = String(rawUrl || "").trim();
  if (!clean) return "";
  if (clean.startsWith("/cdn-ibb/")) return clean;
  const match = clean.match(/^https?:\/\/i\.ibb\.co\/(.+)$/i);
  if (match) return `/cdn-ibb/${match[1]}`;
  return clean;
}

/**
 * Resolves direct fallback URL for an ImgBB asset if `/cdn-ibb/` proxy ever fails
 * (e.g. local `vite preview` without Netlify edge redirects).
 */
export function getDirectFallbackPhotoUrl(rawUrl) {
  const normalized = normalizePhotoUrl(rawUrl);
  return isImgbbUrl(normalized) ? normalized : "";
}

/**
 * Handles `<img>` load errors cleanly: retries once via direct `i.ibb.co` with no-referrer
 * if first-party proxy `/cdn-ibb/` failed, otherwise invokes `onPermanentError`.
 */
export function handlePhotoImgError(event, rawUrl, onPermanentError) {
  const img = event?.currentTarget;
  if (img) {
    const directUrl = getDirectFallbackPhotoUrl(rawUrl);
    const currentSrc = img.getAttribute("src") || "";
    if (
      directUrl &&
      currentSrc.startsWith("/cdn-ibb/") &&
      img.dataset.ibbFallbackTried !== "1"
    ) {
      img.dataset.ibbFallbackTried = "1";
      img.referrerPolicy = "no-referrer";
      img.src = directUrl;
      return;
    }
  }
  if (typeof onPermanentError === "function") {
    onPermanentError();
  }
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

  // Already permanently hosted on Cloudinary CDN -> keep directly
  if (isCloudinaryUrl(normalized)) {
    return {
      ok: true,
      url: normalized,
      originalUrl: rawUrl,
      provider: "cloudinary",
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
 * Non-GIF files > 800 KB are converted smoothly to crisp Full HD WebP (~150-350 KB instead of 3+ MB PNG)
 * so both upload and visitor loading stay fast on all networks.
 * Falls back cleanly to permanent HD WebP dataUrl (stored per-photo in Firestore) if ImgBB is unavailable.
 */
export async function uploadImageFileToCloud(file) {
  if (!file) {
    return { ok: false, error: "File gambar tidak ditemukan." };
  }

  let uploadBlob = file;
  let uploadName = file.name || "photo.webp";
  const isGif = String(file.type || "").toLowerCase() === "image/gif";

  if (!isGif && file.size > 800 * 1024) {
    try {
      uploadBlob = await compressFileToUploadBlob(file, 1920, 0.88);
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
