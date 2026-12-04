// ==========================================================================
// NETLIFY FUNCTION: AUTO-IMPORT EXTERNAL IMAGE URL -> CATBOX.MOE (/cdn-catbox/)
// Solves Discord CDN 24-hour link expiration & keeps Firestore lightweight.
// Zero external dependencies (Node 20+ native fetch/FormData/Blob).
// ==========================================================================

const MAX_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB
const CATBOX_API_URL = "https://catbox.moe/user/api.php";

const MIME_TO_EXT = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

const EXT_TO_MIME = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
};

function isBlockedHost(hostname) {
  const host = String(hostname || "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host === "::1" ||
    host === "0.0.0.0" ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  return false;
}

export function extractExistingCatboxFile(rawUrl) {
  const clean = String(rawUrl || "").trim();
  const proxyMatch = clean.match(/^\/cdn-catbox\/([A-Za-z0-9._-]+)$/);
  if (proxyMatch) return proxyMatch[1];

  const ownDomainProxy = clean.match(/^https?:\/\/[^/]+\/cdn-catbox\/([A-Za-z0-9._-]+)(?:[?#].*)?$/i);
  if (ownDomainProxy) return ownDomainProxy[1];

  const directMatch = clean.match(/^https?:\/\/files\.catbox\.moe\/([A-Za-z0-9._-]+)(?:[?#].*)?$/i);
  if (directMatch) return directMatch[1];

  return null;
}

export async function importUrlToCatbox(rawUrl) {
  const cleanUrl = String(rawUrl || "").trim().replace(/^[<("']+|[>)"']+$/g, "");
  if (!cleanUrl) {
    return { ok: false, status: 400, error: "URL gambar wajib diisi." };
  }

  const existingFile = extractExistingCatboxFile(cleanUrl);
  if (existingFile) {
    return {
      ok: true,
      url: `/cdn-catbox/${existingFile}`,
      catboxUrl: `https://files.catbox.moe/${existingFile}`,
      alreadyHosted: true,
    };
  }

  let parsed;
  try {
    parsed = new URL(cleanUrl);
  } catch {
    return { ok: false, status: 400, error: "Format URL tidak valid." };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, status: 400, error: "URL harus diawali http:// atau https://." };
  }

  if (isBlockedHost(parsed.hostname)) {
    return { ok: false, status: 400, error: "Host URL tidak diizinkan." };
  }

  // Upgrade media.discordapp.net proxy URLs to full-resolution cdn.discordapp.com
  // (avoids DNS issues on media.discordapp.net and fetches original HD file)
  if (
    parsed.hostname.toLowerCase() === "media.discordapp.net" &&
    parsed.pathname.startsWith("/attachments/")
  ) {
    parsed.hostname = "cdn.discordapp.com";
    parsed.searchParams.delete("format");
    parsed.searchParams.delete("quality");
    parsed.searchParams.delete("width");
    parsed.searchParams.delete("height");
  }

  // 1. Download source image server-side (bypasses Discord CORS & avoids Catbox urlupload IP blocks)
  let sourceResp;
  try {
    sourceResp = await fetch(parsed.toString(), {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(15000),
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; LSMPPSPortal/1.0)",
        Accept: "image/avif,image/webp,image/png,image/jpeg,image/gif,image/*;q=0.8,*/*;q=0.5",
      },
    });
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: `Gagal mengunduh gambar sumber (${err?.message || "timeout"}).`,
    };
  }

  if (!sourceResp.ok) {
    const isDiscord = /discordapp\.(com|net)$/i.test(parsed.hostname);
    if (sourceResp.status === 404 && isDiscord) {
      return {
        ok: false,
        status: 404,
        error: "Link Discord sudah kadaluarsa (HTTP 404). Salin ulang link terbaru dari Discord.",
      };
    }
    return {
      ok: false,
      status: 502,
      error: `Gambar sumber tidak dapat diakses (HTTP ${sourceResp.status}).`,
    };
  }

  const contentTypeHeader = String(sourceResp.headers.get("content-type") || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  const pathExtMatch = parsed.pathname.toLowerCase().match(/\.([a-z0-9]{2,5})$/);
  const pathExt = pathExtMatch ? pathExtMatch[1] : "";

  let mimeType = contentTypeHeader;
  let ext = MIME_TO_EXT[mimeType] || "";

  if (!ext && EXT_TO_MIME[pathExt]) {
    ext = pathExt === "jpeg" ? "jpg" : pathExt;
    mimeType = EXT_TO_MIME[pathExt];
  }

  if (!mimeType.startsWith("image/") || !ext) {
    return {
      ok: false,
      status: 400,
      error: `URL tidak mengarah ke file gambar valid (${contentTypeHeader || "tipe tidak dikenal"}).`,
    };
  }

  const contentLength = Number(sourceResp.headers.get("content-length") || 0);
  if (contentLength > MAX_IMAGE_BYTES) {
    return {
      ok: false,
      status: 413,
      error: "Ukuran gambar terlalu besar (maksimal 15 MB).",
    };
  }

  const arrayBuffer = await sourceResp.arrayBuffer();
  if (!arrayBuffer || arrayBuffer.byteLength === 0) {
    return { ok: false, status: 502, error: "File gambar sumber kosong." };
  }
  if (arrayBuffer.byteLength > MAX_IMAGE_BYTES) {
    return { ok: false, status: 413, error: "Ukuran gambar terlalu besar (maksimal 15 MB)." };
  }

  // 2. Upload permanently to Catbox.moe
  const form = new FormData();
  form.append("reqtype", "fileupload");
  form.append("fileToUpload", new Blob([arrayBuffer], { type: mimeType }), `pps-photo.${ext}`);

  let catboxResp;
  try {
    catboxResp = await fetch(CATBOX_API_URL, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(25000),
    });
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: `Gagal menghubungi server Catbox (${err?.message || "timeout"}).`,
    };
  }

  const catboxText = (await catboxResp.text().catch(() => "")).trim();
  const catboxMatch = catboxText.match(/^https:\/\/files\.catbox\.moe\/([A-Za-z0-9._-]+)$/);
  if (!catboxResp.ok || !catboxMatch) {
    return {
      ok: false,
      status: 502,
      error: `Catbox menolak unggahan (${catboxText.slice(0, 120) || `HTTP ${catboxResp.status}`}).`,
    };
  }

  const fileName = catboxMatch[1];
  return {
    ok: true,
    url: `/cdn-catbox/${fileName}`,
    catboxUrl: `https://files.catbox.moe/${fileName}`,
    alreadyHosted: false,
  };
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export default async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204 });
  }
  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method not allowed." }, 405);
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ ok: false, error: "Payload JSON tidak valid." }, 400);
  }

  const result = await importUrlToCatbox(body?.url);
  if (!result.ok) {
    return jsonResponse(
      { ok: false, error: result.error || "Gagal menyimpan gambar ke Catbox." },
      result.status || 500
    );
  }

  return jsonResponse({
    ok: true,
    url: result.url,
    catboxUrl: result.catboxUrl,
    alreadyHosted: Boolean(result.alreadyHosted),
  });
};
