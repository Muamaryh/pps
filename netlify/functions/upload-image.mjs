// ==========================================================================
// NETLIFY FUNCTION: PERMANENT HD IMAGE UPLOADER -> CLOUDINARY (PRIMARY)
// Supports both direct multipart file uploads ("Unggah File") and remote URL
// imports ("+ Tambah Link HD", including Discord attachments), with automatic
// ImgBB / binary fallback if Cloudinary is not yet configured.
// Zero external dependencies (Node 20+ native crypto/fetch/FormData/Blob).
// ==========================================================================

import { createHash } from "node:crypto";

const MAX_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB download cap
const MAX_FALLBACK_BINARY_BYTES = 5.5 * 1024 * 1024; // Netlify 6 MB payload cap
const IMGBB_API_URL = "https://api.imgbb.com/1/upload";
const CLOUDINARY_FOLDER = "pps-dokumentasi";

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

function readServerEnv(name) {
  try {
    if (typeof globalThis !== "undefined" && globalThis.Netlify?.env?.get) {
      const val = globalThis.Netlify.env.get(name);
      if (val && String(val).trim()) return String(val).trim();
    }
  } catch {
    // Fallback to process.env below
  }
  const envVal = typeof process !== "undefined" ? process.env?.[name] : "";
  return String(envVal || "").trim();
}

function getCloudinaryConfig() {
  const rawUrl = readServerEnv("CLOUDINARY_URL").replace(/^CLOUDINARY_URL=/i, "").trim();
  if (rawUrl) {
    const m = rawUrl.match(/^cloudinary:\/\/([^:]+):([^@]+)@([A-Za-z0-9_-]+)$/i);
    if (m) {
      return {
        apiKey: decodeURIComponent(m[1]),
        apiSecret: decodeURIComponent(m[2]),
        cloudName: m[3],
      };
    }
  }
  const cloudName = readServerEnv("CLOUDINARY_CLOUD_NAME");
  const apiKey = readServerEnv("CLOUDINARY_API_KEY");
  const apiSecret = readServerEnv("CLOUDINARY_API_SECRET");
  if (cloudName && apiKey && apiSecret) {
    return { cloudName, apiKey, apiSecret };
  }
  return null;
}

function getImgbbApiKey() {
  return readServerEnv("IMGBB_API_KEY");
}

function optimizeCloudinaryDeliveryUrl(secureUrl) {
  const clean = String(secureUrl || "").trim();
  if (!clean) return "";
  // Inject automatic format + high visual quality delivery (f_auto,q_auto) for fast global CDN loading
  return clean.replace(
    /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(?!f_auto)/i,
    "$1f_auto,q_auto/"
  );
}

export function isExistingCloudinaryUrl(rawUrl) {
  const clean = String(rawUrl || "").trim();
  return /^https:\/\/res\.cloudinary\.com\/[A-Za-z0-9_-]+\/image\/upload\/.+$/i.test(clean);
}

async function tryUploadToCloudinary({ arrayBuffer, mimeType = "image/webp" }) {
  const cfg = getCloudinaryConfig();
  if (!cfg) {
    return { ok: false, skipped: true, error: "CLOUDINARY_URL belum dikonfigurasi di server." };
  }
  try {
    const timestamp = Math.floor(Date.now() / 1000);
    const paramsToSign = `folder=${CLOUDINARY_FOLDER}&timestamp=${timestamp}`;
    const signature = createHash("sha1")
      .update(`${paramsToSign}${cfg.apiSecret}`)
      .digest("hex");

    const base64DataUri = `data:${mimeType};base64,${Buffer.from(arrayBuffer).toString("base64")}`;
    const form = new FormData();
    form.append("file", base64DataUri);
    form.append("api_key", cfg.apiKey);
    form.append("timestamp", String(timestamp));
    form.append("folder", CLOUDINARY_FOLDER);
    form.append("signature", signature);

    const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/image/upload`;
    const resp = await fetch(endpoint, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(20000),
    });
    const data = await resp.json().catch(() => null);
    const rawSecureUrl = data?.secure_url || "";
    if (resp.ok && /^https:\/\/res\.cloudinary\.com\//i.test(rawSecureUrl)) {
      return {
        ok: true,
        url: optimizeCloudinaryDeliveryUrl(rawSecureUrl),
        provider: "cloudinary",
      };
    }
    const errMsg = data?.error?.message || `HTTP ${resp.status}`;
    return { ok: false, error: `Cloudinary menolak unggahan (${errMsg})` };
  } catch (err) {
    return { ok: false, error: `Cloudinary error (${err?.message || "timeout"})` };
  }
}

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

export function isExistingImgbbUrl(rawUrl) {
  const clean = String(rawUrl || "").trim();
  return /^https:\/\/i\.ibb\.co(?:\.com)?\/[A-Za-z0-9/_.-]+(?:\?.*)?$/i.test(clean);
}

async function tryUploadToImgbb({ arrayBuffer, fileName = "pps-photo" }) {
  const apiKey = getImgbbApiKey();
  if (!apiKey) {
    return { ok: false, error: "IMGBB_API_KEY belum dikonfigurasi di server." };
  }
  try {
    const base64Image = Buffer.from(arrayBuffer).toString("base64");
    const safeName =
      String(fileName || "pps-photo")
        .replace(/\.[^.]+$/, "")
        .replace(/[^A-Za-z0-9_-]+/g, "-")
        .slice(0, 64) || "pps-photo";

    const body = new URLSearchParams();
    body.set("image", base64Image);
    body.set("name", safeName);

    const resp = await fetch(`${IMGBB_API_URL}?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: AbortSignal.timeout(18000),
    });
    const data = await resp.json().catch(() => null);
    const directUrl = data?.data?.url || data?.data?.display_url || "";
    if (resp.ok && data?.success && /^https?:\/\//i.test(directUrl)) {
      return { ok: true, url: directUrl, provider: "imgbb" };
    }
    const errMsg = data?.error?.message || data?.status_txt || `HTTP ${resp.status}`;
    return { ok: false, error: `ImgBB menolak unggahan (${errMsg})` };
  } catch (err) {
    return { ok: false, error: `ImgBB error (${err?.message || "timeout"})` };
  }
}

export async function importUrlToImgbb(rawUrl) {
  const cleanUrl = String(rawUrl || "").trim().replace(/^[<("']+|[>)"']+$/g, "");
  if (!cleanUrl) {
    return { ok: false, status: 400, error: "URL gambar wajib diisi." };
  }

  if (isExistingCloudinaryUrl(cleanUrl)) {
    return {
      ok: true,
      url: optimizeCloudinaryDeliveryUrl(cleanUrl),
      provider: "cloudinary",
      alreadyHosted: true,
    };
  }

  if (!getCloudinaryConfig() && isExistingImgbbUrl(cleanUrl)) {
    return {
      ok: true,
      url: cleanUrl,
      provider: "imgbb",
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

  const normalizedSourceUrl = parsed.toString();

  // 1. Download source image server-side (bypasses Discord CORS)
  let sourceResp;
  try {
    sourceResp = await fetch(normalizedSourceUrl, {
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

  // 2. Priority 1: Upload permanently to Cloudinary global CDN
  const cloudinaryAttempt = await tryUploadToCloudinary({
    arrayBuffer,
    mimeType,
  });

  if (cloudinaryAttempt.ok && cloudinaryAttempt.url) {
    return {
      ok: true,
      url: cloudinaryAttempt.url,
      provider: "cloudinary",
      alreadyHosted: false,
    };
  }

  // 3. Priority 2: Fallback to ImgBB if Cloudinary is not configured or temporarily unavailable
  const imgbbAttempt = await tryUploadToImgbb({
    arrayBuffer,
    fileName: parsed.pathname.split("/").pop() || `pps-photo.${ext}`,
  });

  if (imgbbAttempt.ok && imgbbAttempt.url) {
    return {
      ok: true,
      url: imgbbAttempt.url,
      provider: "imgbb",
      alreadyHosted: false,
    };
  }

  // 4. Automatic binary fallback if external hosts are temporarily unreachable
  const primaryErr = (!cloudinaryAttempt.skipped && cloudinaryAttempt.error) || imgbbAttempt.error;
  if (arrayBuffer.byteLength <= MAX_FALLBACK_BINARY_BYTES) {
    return {
      ok: true,
      fallbackBinary: true,
      binaryData: arrayBuffer,
      mimeType,
      uploadError: primaryErr || "Upload host unavailable",
    };
  }

  return {
    ok: false,
    status: 502,
    error: `${String(primaryErr || "Gagal mengunggah gambar").slice(0, 120)} dan gambar melebihi batas fallback 5,5 MB.`,
  };
}

export async function uploadBufferToImgbb({ arrayBuffer, mimeType, fileName = "" }) {
  const cleanMime = String(mimeType || "").split(";")[0].trim().toLowerCase();
  const extFromName = String(fileName || "").toLowerCase().match(/\.([a-z0-9]{2,5})$/)?.[1] || "";
  const resolvedMime = cleanMime.startsWith("image/") ? cleanMime : EXT_TO_MIME[extFromName] || "";
  const ext =
    MIME_TO_EXT[resolvedMime] ||
    (EXT_TO_MIME[extFromName] ? (extFromName === "jpeg" ? "jpg" : extFromName) : "");

  if (!resolvedMime || !ext) {
    return { ok: false, status: 400, error: "File bukan gambar yang valid." };
  }
  if (!arrayBuffer || arrayBuffer.byteLength === 0) {
    return { ok: false, status: 400, error: "File gambar kosong." };
  }
  if (arrayBuffer.byteLength > MAX_FALLBACK_BINARY_BYTES) {
    return { ok: false, status: 413, error: "Ukuran file melebihi batas unggahan fungsi (5,5 MB)." };
  }

  // Priority 1: Cloudinary global CDN
  const cloudinaryAttempt = await tryUploadToCloudinary({
    arrayBuffer,
    mimeType: resolvedMime,
  });

  if (cloudinaryAttempt.ok && cloudinaryAttempt.url) {
    return {
      ok: true,
      url: cloudinaryAttempt.url,
      provider: "cloudinary",
      alreadyHosted: false,
    };
  }

  // Priority 2: ImgBB fallback
  const imgbbAttempt = await tryUploadToImgbb({
    arrayBuffer,
    fileName: fileName || `pps-photo.${ext}`,
  });

  if (imgbbAttempt.ok && imgbbAttempt.url) {
    return {
      ok: true,
      url: imgbbAttempt.url,
      provider: "imgbb",
      alreadyHosted: false,
    };
  }

  const primaryErr = (!cloudinaryAttempt.skipped && cloudinaryAttempt.error) || imgbbAttempt.error;
  return {
    ok: false,
    status: 502,
    error: String(primaryErr || "Gagal mengunggah gambar ke server.").slice(0, 140),
    canFallback: true,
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

  const contentType = String(req.headers.get("content-type") || "").toLowerCase();

  // Direct image file upload (multipart/form-data -> field "file")
  if (contentType.includes("multipart/form-data")) {
    let formData;
    try {
      formData = await req.formData();
    } catch {
      return jsonResponse({ ok: false, error: "FormData unggahan tidak valid." }, 400);
    }
    const file = formData.get("file");
    if (!file || typeof file.arrayBuffer !== "function") {
      return jsonResponse({ ok: false, error: "File gambar tidak ditemukan." }, 400);
    }
    const arrayBuffer = await file.arrayBuffer();
    const uploadRes = await uploadBufferToImgbb({
      arrayBuffer,
      mimeType: file.type,
      fileName: file.name,
    });
    if (!uploadRes.ok) {
      return jsonResponse(
        {
          ok: false,
          error: uploadRes.error || "Gagal mengunggah gambar ke ImgBB.",
          canFallback: Boolean(uploadRes.canFallback),
        },
        uploadRes.status || 502
      );
    }
    return jsonResponse({
      ok: true,
      url: uploadRes.url,
      provider: uploadRes.provider || "cloudinary",
      alreadyHosted: false,
    });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ ok: false, error: "Payload JSON tidak valid." }, 400);
  }

  const result = await importUrlToImgbb(body?.url);
  if (!result.ok) {
    return jsonResponse(
      { ok: false, error: result.error || "Gagal mengimpor gambar." },
      result.status || 500
    );
  }

  if (result.fallbackBinary && result.binaryData) {
    return new Response(result.binaryData, {
      status: 200,
      headers: {
        "Content-Type": result.mimeType || "image/png",
        "Cache-Control": "no-store",
        "X-PPS-Import-Mode": "fallback-binary",
      },
    });
  }

  return jsonResponse({
    ok: true,
    url: result.url,
    provider: result.provider || "cloudinary",
    alreadyHosted: Boolean(result.alreadyHosted),
  });
};
