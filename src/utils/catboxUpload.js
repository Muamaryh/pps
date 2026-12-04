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

export function isValidPhotoLinkInput(url) {
  const clean = String(url || "").trim().replace(/^[<("']+|[>)"']+$/g, "");
  return isCatboxProxyUrl(clean) || /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(clean);
}

function compressBlobToPermanentHdDataUrl(blob, maxDimension = 1080, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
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
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        // Prefer WebP for crisp HD at ~50-90KB; fallback to JPEG if unsupported
        let dataUrl = canvas.toDataURL("image/webp", quality);
        if (!dataUrl || !dataUrl.startsWith("data:image/webp")) {
          dataUrl = canvas.toDataURL("image/jpeg", quality);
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

  // Already hosted on Catbox -> keep permanent first-party proxy path directly
  if (isCatboxProxyUrl(normalized)) {
    return {
      ok: true,
      url: normalized,
      originalUrl: rawUrl,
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
