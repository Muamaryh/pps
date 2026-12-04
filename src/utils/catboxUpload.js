// ==========================================================================
// CLIENT HELPER: AUTO-IMPORT EXTERNAL PHOTO URLS -> CATBOX (/cdn-catbox/)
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
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data?.ok || !data?.url) {
      return {
        ok: false,
        originalUrl: rawUrl,
        error: data?.error || `Gagal menyimpan gambar ke Catbox (HTTP ${resp.status}).`,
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
      error: `Koneksi gagal saat menyimpan ke Catbox (${err?.message || "network error"}).`,
    };
  }
}

export async function importImageUrlsToCatbox(urls, { concurrency = 3, onProgress } = {}) {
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
    }
  }

  const workerCount = Math.min(Math.max(1, concurrency), Math.max(1, list.length));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}
