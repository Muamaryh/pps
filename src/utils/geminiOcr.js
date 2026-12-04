/**
 * Google Gemini Vision AI OCR for GTA V / FiveM KTPs & HUD Status
 * High-accuracy multi-modal recognition with step-by-step spatial verification.
 */

import { loadCloudOcrConfig, saveCloudOcrConfig } from "../services/firebase.js";

const DEFAULT_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.5-flash",
  "gemini-3-flash-preview",
  "gemini-flash-lite-latest",
  "gemini-flash-latest",
];

const FAST_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.5-flash",
  "gemini-flash-lite-latest",
  "gemini-3-flash-preview",
];

function supportsMinimalThinking(model) {
  return (
    model === "gemini-3.5-flash-lite" ||
    model === "gemini-3.5-flash" ||
    model === "gemini-3-flash-preview" ||
    model === "gemini-flash-lite-latest" ||
    model.startsWith("gemini-3.1-flash-lite")
  );
}

/**
 * Calls Gemini generateContent with timeout and 1 automatic retry on transient 503/429 errors
 * so temporary high-demand spikes do not immediately degrade to weaker lite models.
 */
async function callGeminiGenerateContent(model, apiKey, requestBody, { maxRetries = 0, timeoutMs = 16000 } = {}) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  let lastData = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        signal: controller ? controller.signal : undefined,
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(requestBody),
      });
      const data = await response.json();
      lastData = data;

      const errCode = data?.error?.code || response.status;
      const isTransient = errCode === 503 || errCode === 429;
      if (data?.error && isTransient && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 850));
        continue;
      }
      return data;
    } catch (err) {
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 850));
        continue;
      }
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  return lastData;
}

let cachedCloudGeminiKey = null;
let cloudKeyPromise = null;

/**
 * Retrieves synchronous Gemini API key from localStorage, memory cache, or Vite env
 */
export function getGeminiApiKey() {
  if (typeof window !== "undefined") {
    const local = localStorage.getItem("pps_gemini_api_key");
    if (local && local.trim()) return local.trim();
  }
  if (cachedCloudGeminiKey && cachedCloudGeminiKey.trim()) {
    return cachedCloudGeminiKey.trim();
  }
  const envKey = import.meta.env?.VITE_GEMINI_API_KEY;
  if (envKey && envKey.trim()) return envKey.trim();
  return "";
}

/**
 * Asynchronously resolves the active Gemini API key (localStorage -> env -> Firestore Cloud Config)
 * Ensures live deployed builds always have AI Vision enabled even without local .env files.
 */
export async function resolveGeminiApiKey(customKey = null) {
  if (customKey && customKey.trim()) return customKey.trim();

  const syncKey = getGeminiApiKey();
  if (syncKey) return syncKey;

  try {
    if (!cloudKeyPromise) {
      cloudKeyPromise = loadCloudOcrConfig().finally(() => {
        cloudKeyPromise = null;
      });
    }
    const cfg = await cloudKeyPromise;
    if (cfg && typeof cfg.geminiApiKey === "string" && cfg.geminiApiKey.trim()) {
      cachedCloudGeminiKey = cfg.geminiApiKey.trim();
      return cachedCloudGeminiKey;
    }
  } catch (err) {
    console.warn("[Gemini OCR] Cloud key lookup skipped:", err);
  }

  return "";
}

/**
 * Stores custom Gemini API key into localStorage and optionally syncs to Firestore Cloud Config
 */
export async function setGeminiApiKey(key, options = { syncCloud: false }) {
  const cleanKey = (key || "").trim();
  cachedCloudGeminiKey = cleanKey || cachedCloudGeminiKey;
  if (typeof window !== "undefined") {
    if (!cleanKey) {
      localStorage.removeItem("pps_gemini_api_key");
    } else {
      localStorage.setItem("pps_gemini_api_key", cleanKey);
    }
  }
  if (options?.syncCloud) {
    cachedCloudGeminiKey = cleanKey;
    await saveCloudOcrConfig(cleanKey);
  }
}

/**
 * Downscales large raw Blob/File screenshots in-browser before sending to Gemini Vision.
 * Cuts 2-5 MB PNG uploads down to ~50-90 KB JPEG (1000px max) while keeping KTP text razor-sharp.
 */
async function shrinkBlobForVisionOcr(blob, maxDimension = 1000, quality = 0.84) {
  if (
    typeof window === "undefined" ||
    typeof document === "undefined" ||
    typeof Image === "undefined" ||
    !blob ||
    blob.size <= 160 * 1024
  ) {
    return null;
  }

  return new Promise((resolve) => {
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
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        const m = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
        resolve(m ? { mimeType: m[1], data: m[2] } : null);
      } catch {
        resolve(null);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(null);
    };
    img.src = objectUrl;
  });
}

/**
 * Converts File, Blob, Data URL, or Remote URL to raw base64 string + mimeType
 */
async function imageToBase64Payload(imageFileOrUrl, { maxDimension = 1280 } = {}) {
  if (typeof imageFileOrUrl === "string") {
    if (imageFileOrUrl.startsWith("data:")) {
      const match = imageFileOrUrl.match(/^data:([^;]+);base64,(.+)$/);
      if (match) {
        return { mimeType: match[1], data: match[2] };
      }
    }
    try {
      const resp = await fetch(imageFileOrUrl);
      const blob = await resp.blob();
      const shrunk = await shrinkBlobForVisionOcr(blob, maxDimension);
      if (shrunk) return shrunk;
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const res = reader.result;
          const m = res.match(/^data:([^;]+);base64,(.+)$/);
          if (m) resolve({ mimeType: m[1], data: m[2] });
          else reject(new Error("Gagal membaca gambar dari URL"));
        };
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    } catch (e) {
      throw new Error("Gagal mengunduh gambar remote: " + e.message);
    }
  }

  if (imageFileOrUrl instanceof Blob || (typeof File !== "undefined" && imageFileOrUrl instanceof File)) {
    const shrunk = await shrinkBlobForVisionOcr(imageFileOrUrl, maxDimension);
    if (shrunk) return shrunk;
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = reader.result;
        const m = typeof res === "string" ? res.match(/^data:([^;]+);base64,(.+)$/) : null;
        if (m) resolve({ mimeType: m[1], data: m[2] });
        else reject(new Error("Gagal membaca file gambar"));
      };
      reader.onerror = reject;
      reader.readAsDataURL(imageFileOrUrl);
    });
  }

  throw new Error("Format gambar tidak didukung");
}

/**
 * Scans GTA V / FiveM ID Card (KTP) using Google Gemini Vision AI
 */
export async function scanKtpWithGemini(imageFileOrUrl, customKey = null, options = {}) {
  const apiKey = await resolveGeminiApiKey(customKey);
  if (!apiKey) {
    return { success: false, error: "NO_API_KEY", message: "Gemini API key tidak ditemukan." };
  }

  const isFast = Boolean(options?.fast);
  const isMinimal = Boolean(options?.minimal);

  let payload;
  try {
    payload = await imageToBase64Payload(imageFileOrUrl, {
      maxDimension: isFast ? 960 : 1280,
    });
  } catch (err) {
    return { success: false, error: "IMAGE_CONVERT_FAILED", message: err.message };
  }

  const prompt = isFast
    ? `OCR KTP IC GTA V / FiveM (Los Santos / San Andreas Identity Card).
Jika gambar BUKAN KTP IC yang memiliki teks terbaca, WAJIB kembalikan {"isValidKtp":false,"firstName":"","lastName":"","fullName":"","citizenId":"","sex":""}. Dilarang mengarang data.
Jika KTP IC valid, baca nilai sejajar di sebelah kanan label:
- LAST NAME -> lastName
- FIRST NAME -> firstName
- fullName = firstName + " " + lastName (persis ejaan gambar, tanpa label)
- CITIZEN ID -> citizenId (kode 6-10 karakter huruf kapital & angka; bedakan cermat 0 vs O, 1 vs I/L, 5 vs S, 8 vs B, 9 vs g; abaikan tanda tangan kursif)
- SEX -> "Male" atau "Female" (atau "" jika tidak terlihat)
Kembalikan JSON murni saja:
{"isValidKtp":true,"firstName":"","lastName":"","fullName":"","citizenId":"","sex":""}`
    : isMinimal
    ? `Anda adalah mesin OCR Vision AI berpresisi tinggi untuk membaca KTP IC game GTA V / FiveM Roleplay (Los Santos Identity / San Andreas Identity Card).
FOKUS HANYA PADA 3 DATA PENTING: FIRST NAME, LAST NAME, dan CITIZEN ID (abaikan DOB, SEX, NATIONALITY, tanda tangan, dan watermark peta).

VERIFIKASI PERTAMA & LARANGAN KERAS HALUSINASI (WAJIB):
- Periksa apakah gambar ini BENAR-BENAR menampilkan kartu identitas / KTP IC GTA V / FiveM yang memiliki teks terbaca.
- Jika gambar BUKAN KTP IC (misalnya foto random, meme, pemandangan, screenshot chat, gambar kosong, atau tidak ada teks KTP sama sekali), WAJIB set "isValidKtp": false dan isi SEMUA field teks dengan string kosong ""!
- DILARANG KERAS mengarang, menebak, atau menyalin placeholder/format dari instruksi ini jika tidak benar-benar terlihat pada piksel gambar!

CARA BERPIKIR SEBELUM AUTO-FILL (HANYA JIKA isValidKtp = true):
Pada kartu identitas Los Santos Identity, label berada di kolom kiri dan nilainya SEJAJAR LURUS DI SEBELAH KANAN pada baris horizontal yang sama:
1. Cari label "LAST NAME" -> baca teks yang sejajar lurus di sebelah kanannya pada baris yang sama. Itu adalah "lastName". Jangan pernah tertukar dengan FIRST NAME!
2. Cari label "FIRST NAME" -> baca teks yang sejajar lurus di sebelah kanannya pada baris yang sama. Itu adalah "firstName".
3. "fullName" adalah gabungan "firstName" diikuti spasi lalu "lastName". Pastikan ejaan tiap huruf nama 100% persis seperti di gambar tanpa typo!
4. Cari label "CITIZEN ID" -> baca kode alfanumerik yang SEJAJAR LURUS DI SEBELAH KANANNYA pada baris yang sama.

ATURAN ANTI-TYPO CITIZEN ID (PERIKSA HURUF DEMI HURUF):
- Citizen ID umumnya 6 s/d 10 karakter huruf kapital & angka.
- Amati bentuk setiap karakter dengan cermat:
  * Angka 0 (oval ramping/lonjong) vs Huruf O (bulat lebar).
  * Angka 9 vs Huruf S / P / g.
  * Angka 1 vs Huruf I / L.
  * Angka 8 vs Huruf B, Angka 5 vs Huruf S, Angka 2 vs Huruf Z, Angka 6 vs Huruf G, Huruf D vs 0/O.
- DILARANG KERAS mengambil tulisan tanda tangan sambung/kursif di kiri bawah kartu atau gambar latar belakang peta/watermark sebagai nama maupun Citizen ID!
- Jangan masukkan kata label ("FIRST NAME", "LAST NAME", "CITIZEN ID", "LOS SANTOS") ke dalam isi data.

Tuliskan verifikasi Anda pada field "reasoning", lalu isi JSON murni:
{
  "isValidKtp": true,
  "reasoning": "",
  "firstName": "",
  "lastName": "",
  "fullName": "",
  "citizenId": ""
}`
    : `Anda adalah mesin OCR Vision AI berspesialisasi tinggi untuk membaca KTP IC game GTA V / FiveM Roleplay (Los Santos Identity / San Andreas Identity Card).

VERIFIKASI PERTAMA & LARANGAN KERAS HALUSINASI (WAJIB):
- Periksa apakah gambar ini BENAR-BENAR menampilkan kartu identitas / KTP IC GTA V / FiveM yang memiliki teks terbaca.
- Jika gambar BUKAN KTP IC (misalnya foto random, meme, pemandangan, screenshot chat, gambar kosong, atau tidak ada teks KTP sama sekali), WAJIB set "isValidKtp": false dan isi SEMUA field teks dengan string kosong ""!
- DILARANG KERAS mengarang, menebak, atau menyalin placeholder/format dari instruksi ini jika tidak benar-benar terlihat pada piksel gambar!

CARA BERPIKIR SEBELUM AUTO-FILL (HANYA JIKA isValidKtp = true):
Pada kartu identitas Los Santos Identity, label berada di kolom kiri dan nilainya berada SEJAJAR LURUS DI SEBELAH KANAN pada baris horizontal yang sama:
1. Cari label "LAST NAME" -> baca teks yang sejajar lurus di sebelah kanannya pada baris yang sama ("lastName").
2. Cari label "FIRST NAME" -> baca teks yang sejajar lurus di sebelah kanannya pada baris yang sama ("firstName").
3. "fullName" adalah gabungan "firstName" diikuti spasi lalu "lastName".
4. Cari label "DOB" -> baca tanggal lahir yang sejajar lurus di sebelah kanannya ("dob").
5. Cari label "SEX" -> baca jenis kelamin yang sejajar lurus di sebelah kanannya ("Male" atau "Female", atau "" jika tidak tampak).
6. Cari label "NATIONALITY" -> baca kewarganegaraan yang sejajar lurus di sebelah kanannya ("nationality").
7. Cari label "CITIZEN ID" -> baca kode alfanumerik yang SEJAJAR LURUS DI SEBELAH KANANNYA pada baris yang sama ("citizenId").

ATURAN ANTI-TYPO CITIZEN ID (PERIKSA HURUF DEMI HURUF):
- Citizen ID umumnya 6 s/d 10 karakter huruf kapital & angka.
- Amati bentuk setiap karakter dengan cermat:
  * Angka 0 (oval ramping) vs Huruf O (bulat lebar).
  * Angka 9 vs Huruf S / P / g.
  * Angka 1 vs Huruf I / L.
  * Angka 8 vs Huruf B, Angka 5 vs Huruf S, Angka 2 vs Huruf Z.
- DILARANG KERAS mengambil tulisan tanda tangan sambung/kursif di kiri bawah kartu atau gambar latar belakang peta/watermark sebagai Citizen ID!
- Jangan masukkan kata label ("FIRST NAME", "LAST NAME", "CITIZEN ID", "LOS SANTOS") ke dalam isi data.

Tuliskan analisis singkat pada field "reasoning", lalu isi JSON murni:
{
  "isValidKtp": true,
  "reasoning": "",
  "firstName": "",
  "lastName": "",
  "fullName": "",
  "dob": "",
  "sex": "",
  "nationality": "",
  "citizenId": ""
}`;

  let lastError = null;
  const modelsToTry = isFast ? FAST_MODELS : DEFAULT_MODELS;

  for (const model of modelsToTry) {
    try {
      const generationConfig = {
        response_mime_type: "application/json",
        temperature: 0.0,
        top_p: 0.1,
      };
      if (isFast) {
        generationConfig.maxOutputTokens = 160;
      }
      if (supportsMinimalThinking(model)) {
        generationConfig.thinkingConfig = {
          thinkingLevel: isFast ? "minimal" : "low",
        };
      }

      const requestBody = {
        contents: [
          {
            parts: [
              { text: prompt },
              {
                inline_data: {
                  mime_type: payload.mimeType || "image/jpeg",
                  data: payload.data,
                },
              },
            ],
          },
        ],
        generationConfig,
      };

      const data = await callGeminiGenerateContent(model, apiKey, requestBody, {
        maxRetries: 0,
        timeoutMs: isFast ? 6000 : 9000,
      });

      if (data?.error) {
        lastError = data.error.message || JSON.stringify(data.error);
        console.warn(`[Gemini OCR] Model ${model} returned error:`, data.error);
        continue;
      }

      const rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawJson) {
        lastError = "AI tidak mengembalikan teks jawaban";
        continue;
      }

      let parsed = {};
      try {
        parsed = JSON.parse(rawJson.replace(/^```json/i, "").replace(/```$/, "").trim());
      } catch (parseErr) {
        const jsonMatch = rawJson.match(/\{[\s\S]*\}/);
        if (jsonMatch) parsed = JSON.parse(jsonMatch[0]);
        else throw parseErr;
      }

      if (parsed.isValidKtp === false) {
        return {
          success: false,
          notKtp: true,
          source: "gemini-ai",
          modelUsed: model,
          error: "NOT_KTP_IMAGE",
          message: "Gambar yang diunggah tidak terdeteksi sebagai KTP IC FiveM.",
        };
      }

      const cleanField = (str) => {
        if (!str || typeof str !== "string") return "";
        return str
          .replace(/^(?:FIRST\s*NAME|LAST\s*NAME|FULL\s*NAME|NAME|CITIZEN\s*ID|NIK)[:\s-]*/i, "")
          .replace(/^(?:LOS\s*SANTOS|SAN\s*ANDREAS)[:\s-]*/i, "")
          .trim();
      };

      let firstName = cleanField(parsed.firstName).toUpperCase();
      let lastName = cleanField(parsed.lastName).toUpperCase();
      let fullName = cleanField(parsed.fullName).toUpperCase();

      fullName = fullName
        .replace(/\b(?:FIRST\s*NAME|LAST\s*NAME|NAME)\b/gi, "")
        .replace(/\s+/g, " ")
        .trim();

      if (firstName && lastName) {
        fullName = `${firstName} ${lastName}`.replace(/\s+/g, " ").trim();
      } else if (!fullName) {
        fullName = [firstName, lastName].filter(Boolean).join(" ").trim().toUpperCase();
      }

      if (!firstName && fullName.includes(" ")) {
        const parts = fullName.split(" ");
        firstName = parts[0];
        lastName = parts.slice(1).join(" ");
      }

      let citizenId = (parsed.citizenId || "").toString().trim().toUpperCase();
      citizenId = citizenId
        .replace(/^(?:#|CITIZEN\s*ID|ID|NIK)[:\s-]*/i, "")
        .replace(/[^A-Z0-9]/g, "");

      let sex = (parsed.sex || "").toString().trim();
      if (/^m(?:ale)?$/i.test(sex)) sex = "Male";
      else if (/^f(?:emale)?$/i.test(sex)) sex = "Female";

      if (!fullName && !citizenId && !parsed.dob) {
        return {
          success: false,
          notKtp: true,
          source: "gemini-ai",
          modelUsed: model,
          error: "NOT_KTP_IMAGE",
          message: "Tidak ditemukan data KTP IC yang terbaca pada gambar.",
        };
      }

      return {
        success: true,
        source: "gemini-ai",
        modelUsed: model,
        fields: {
          firstName,
          lastName,
          fullName,
          dob: parsed.dob || "",
          sex,
          nationality: (parsed.nationality || "").trim().toUpperCase(),
          citizenId,
          citizenIdCandidates: citizenId ? [citizenId] : [],
        },
      };
    } catch (err) {
      lastError = err.message;
      console.warn(`[Gemini OCR] Error calling model ${model}:`, err);
    }
  }

  return {
    success: false,
    error: "ALL_MODELS_FAILED",
    message: lastError || "Semua model Gemini gagal merespon.",
  };
}

/**
 * Scans GTA V / FiveM HUD Status screenshot using Google Gemini Vision AI
 */
export async function scanStatusWithGemini(imageFileOrUrl, customKey = null) {
  const apiKey = await resolveGeminiApiKey(customKey);
  if (!apiKey) {
    return { success: false, error: "NO_API_KEY", message: "Gemini API key tidak ditemukan." };
  }

  let payload;
  try {
    payload = await imageToBase64Payload(imageFileOrUrl);
  } catch (err) {
    return { success: false, error: "IMAGE_CONVERT_FAILED", message: err.message };
  }

  const prompt = `Anda adalah mesin OCR Vision AI berspesialisasi tinggi untuk membaca HUD Status Karakter game GTA V / FiveM Roleplay.

VERIFIKASI PERTAMA & LARANGAN KERAS HALUSINASI (WAJIB DIPATUHI):
- Periksa dengan sangat teliti apakah gambar ini BENAR-BENAR menampilkan overlay HUD Status Karakter GTA V / FiveM yang memiliki teks terbaca (jam HUD HH:MM di dekat icon jam, status pekerjaan di dekat icon koper/tas, atau status afiliasi/gang di dekat icon perisai/shield).
- Jika gambar ini BUKAN screenshot HUD Status FiveM (misalnya foto random, meme, foto orang, pemandangan, KTP, gambar polos, atau tidak ada teks HUD yang benar-benar terlihat di gambar), WAJIB set "isValidHud": false dan isi SEMUA field teks dengan string kosong ""!
- DILARANG KERAS mengarang, menebak, mengisi nilai default, atau menyalin kata contoh apa pun jika teks tersebut TIDAK BENAR-BENAR TERTULIS di piksel gambar!
- Jika hanya sebagian field yang tampak di gambar, isi HANYA field yang benar-benar terbaca dan biarkan field lainnya string kosong "".

PANDUAN TATA LETAK HUD FIVEM (HANYA JIKA isValidHud = true):
HUD FiveM umumnya memiliki 2 tata letak:
- Horizontal (2 baris, icon di sisi KANAN teks): baris atas berisi ID pemain, waktu HH:MM, ping/online, nominal dompet & bank; baris bawah berisi "<Pekerjaan> - <Jabatan>" [icon koper] lalu "<Afiliasi/Gang> - <Pangkat>" [icon perisai].
- Vertikal (3 baris, icon di sisi KIRI teks): baris 1 berisi [icon jam] HH:MM; baris 2 berisi [icon koper] "<Pekerjaan> - <Jabatan>"; baris 3 berisi [icon perisai] "<Afiliasi/Gang> - <Pangkat>".

ATURAN EKSTRAKSI KETAT:
1. "time":
   - Ambil HANYA waktu jam:menit format 24-jam HH:MM yang benar-benar terlihat berdampingan dengan icon jam (kosongkan "" jika tidak ada jam HUD).
   - Jangan tertukar dengan nomor ID pemain (#angka) maupun angka ping/uang.
2. "jobStatus":
   - Baca persis teks pekerjaan & jabatan yang tertulis di samping icon koper/tas dalam format "<Pekerjaan> - <Jabatan>".
   - Berhenti tepat pada batas icon koper! Jangan sambungkan teks afiliasi/gang ke dalam "jobStatus". Kosongkan "" jika tidak tertulis di gambar.
3. "gangAffiliation":
   - Baca persis teks afiliasi/gang & pangkat yang tertulis di samping icon perisai/shield dalam format "<Afiliasi/Gang> - <Pangkat>".
   - Berhenti tepat pada batas icon perisai dan jangan masukkan karakter noise dari icon. Kosongkan "" jika tidak tertulis di gambar.

Tuliskan pengamatan faktual Anda pada field "reasoning", lalu kembalikan JSON murni:
{
  "isValidHud": true,
  "reasoning": "",
  "time": "",
  "jobStatus": "",
  "gangAffiliation": "",
  "playerId": "",
  "cash": "",
  "bank": ""
}`;

  let lastError = null;

  for (const model of DEFAULT_MODELS) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                {
                  inline_data: {
                    mime_type: payload.mimeType || "image/png",
                    data: payload.data,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            response_mime_type: "application/json",
            temperature: 0.0,
            top_p: 0.1,
          },
        }),
      });

      const data = await response.json();
      if (data.error) {
        lastError = data.error.message || JSON.stringify(data.error);
        console.warn(`[Gemini Status OCR] Model ${model} returned error:`, data.error);
        continue;
      }

      const rawJson = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawJson) {
        lastError = "AI tidak mengembalikan teks jawaban";
        continue;
      }

      let parsed = {};
      try {
        parsed = JSON.parse(rawJson.replace(/^```json/i, "").replace(/```$/, "").trim());
      } catch (parseErr) {
        const jsonMatch = rawJson.match(/\{[\s\S]*\}/);
        if (jsonMatch) parsed = JSON.parse(jsonMatch[0]);
        else throw parseErr;
      }

      if (parsed.isValidHud === false) {
        return {
          success: false,
          notHud: true,
          source: "gemini-ai",
          modelUsed: model,
          error: "NOT_HUD_IMAGE",
          message: "Gambar yang diunggah tidak mengandung tampilan Status HUD FiveM.",
        };
      }

      let time = String(parsed.time || "").trim();
      const timeMatch = time.match(/([01]?[0-9]|2[0-3]):([0-5][0-9])/);
      time = timeMatch ? `${timeMatch[1].padStart(2, "0")}:${timeMatch[2]}` : "";

      let jobStatus = String(parsed.jobStatus || "").trim();
      let gangAffiliation = String(parsed.gangAffiliation || "").trim();

      if (!time && !jobStatus && !gangAffiliation) {
        return {
          success: false,
          notHud: true,
          source: "gemini-ai",
          modelUsed: model,
          error: "NOT_HUD_IMAGE",
          message: "Tidak ditemukan teks Status HUD (Jam, Pekerjaan, atau Gang) pada gambar.",
        };
      }

      return {
        success: true,
        source: "gemini-ai",
        modelUsed: model,
        fields: {
          time,
          jobStatus,
          gangAffiliation,
          playerId: String(parsed.playerId || "").trim(),
          cash: String(parsed.cash || "").trim(),
          bank: String(parsed.bank || "").trim(),
        },
      };
    } catch (err) {
      lastError = err.message;
      console.warn(`[Gemini Status OCR] Error calling model ${model}:`, err);
    }
  }

  return {
    success: false,
    error: "ALL_MODELS_FAILED",
    message: lastError || "Semua model Gemini gagal merespon.",
  };
}

/**
 * Scans combined Event / Tournament screenshot (KTP IC + HUD Status) using Google Gemini Vision AI
 */
export async function scanCombinedEventWithGemini(imageFileOrUrl, customKey = null) {
  const apiKey = await resolveGeminiApiKey(customKey);
  if (!apiKey) {
    return { success: false, error: "NO_API_KEY", message: "Gemini API key tidak ditemukan." };
  }

  let payload;
  try {
    payload = await imageToBase64Payload(imageFileOrUrl);
  } catch (err) {
    return { success: false, error: "IMAGE_CONVERT_FAILED", message: err.message };
  }

  const prompt = `Anda adalah mesin OCR Vision AI berspesialisasi tinggi untuk memverifikasi screenshot pendaftaran Event GTA V / FiveM Roleplay (memuat KTP Los Santos Identity dan HUD Status Karakter).

LARANGAN KERAS HALUSINASI:
- Periksa apakah gambar ini BENAR-BENAR menampilkan KTP IC dan/atau HUD Status Karakter GTA V / FiveM. Jika gambar ini foto random/meme/bukan screenshot FiveM, WAJIB set "isValidScreenshot": false dan kosongkan semua field dengan "".
- Baca HANYA teks yang benar-benar terlihat jelas pada gambar. Jika suatu data tidak terlihat di gambar, isi dengan string kosong "". JANGAN PERNAH mengarang atau menyalin contoh format!

CARA BERPIKIR SEBELUM AUTO-FILL (WAJIB DIIKUTI):
1. KTP IC (BACA BARIS YANG SEJAJAR LURUS KIRI KE KANAN):
   - "LAST NAME" di kiri -> baca kata yang sejajar di kanannya ("lastName").
   - "FIRST NAME" di kiri -> baca kata yang sejajar di kanannya ("firstName").
   - "fullName" = gabungan "firstName" + spasi + "lastName".
   - "CITIZEN ID" di kiri -> baca kode alfanumerik yang sejajar di kanannya ("citizenId"). Bedakan angka 0 vs huruf O, angka 9 vs S/P, angka 1 vs I. Abaikan tanda tangan sambung di bawah kartu!
   - Ambil juga "dob", "sex" ("MALE" / "FEMALE"), dan "nationality" jika tampak.
2. HUD STATUS KARAKTER:
   - "dateTime": Tanggal dan/atau jam HH:MM pada HUD di dekat icon jam jika tampak.
   - "jobStatus": HANYA "<Nama Pekerjaan> - <Jabatan>" pada icon koper. Berhenti tepat pada batas icon koper, jangan sambungkan dengan teks afiliasi/gang!
   - "gangStatus": HANYA "<Afiliasi/Gang> - <Pangkat>" pada icon perisai.

Tuliskan penalaran singkat pada field "reasoning" terlebih dahulu, lalu keluarkan JSON murni:
{
  "isValidScreenshot": true,
  "reasoning": "",
  "firstName": "",
  "lastName": "",
  "fullName": "",
  "dob": "",
  "sex": "",
  "nationality": "",
  "citizenId": "",
  "dateTime": "",
  "jobStatus": "",
  "gangStatus": ""
}`;

  let lastError = null;

  for (const model of DEFAULT_MODELS) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                {
                  inline_data: {
                    mime_type: payload.mimeType || "image/jpeg",
                    data: payload.data,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            response_mime_type: "application/json",
            temperature: 0.0,
            top_p: 0.1,
          },
        }),
      });

      const data = await response.json();
      if (data.error) {
        lastError = data.error.message || JSON.stringify(data.error);
        continue;
      }

      const rawJson = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawJson) continue;

      let parsed = {};
      try {
        parsed = JSON.parse(rawJson.replace(/^```json/i, "").replace(/```$/, "").trim());
      } catch (parseErr) {
        const jsonMatch = rawJson.match(/\{[\s\S]*\}/);
        if (jsonMatch) parsed = JSON.parse(jsonMatch[0]);
        else throw parseErr;
      }

      if (parsed.isValidScreenshot === false) {
        return {
          success: false,
          notEventScreenshot: true,
          source: "gemini-ai",
          modelUsed: model,
          error: "NOT_EVENT_SCREENSHOT",
          message: "Gambar tidak terdeteksi sebagai screenshot KTP / HUD Status FiveM.",
        };
      }

      const firstName = String(parsed.firstName || "").trim().toUpperCase();
      const lastName = String(parsed.lastName || "").trim().toUpperCase();
      const fullName = (firstName && lastName ? `${firstName} ${lastName}` : String(parsed.fullName || "")).trim().toUpperCase();
      const citizenId = String(parsed.citizenId || "")
        .trim()
        .toUpperCase()
        .replace(/^(?:#|CITIZEN\s*ID|ID|NIK)[:\s-]*/i, "")
        .replace(/[^A-Z0-9]/g, "");
      const dateTime = String(parsed.dateTime || "").trim();
      const jobStatus = String(parsed.jobStatus || "").trim();
      const gangStatus = String(parsed.gangStatus || "").trim();

      if (!fullName && !citizenId && !dateTime && !jobStatus && !gangStatus) {
        return {
          success: false,
          notEventScreenshot: true,
          source: "gemini-ai",
          modelUsed: model,
          error: "NOT_EVENT_SCREENSHOT",
          message: "Tidak ditemukan data KTP maupun HUD Status pada gambar.",
        };
      }

      return {
        success: true,
        source: "gemini-ai",
        modelUsed: model,
        fields: {
          firstName,
          lastName,
          fullName,
          dob: String(parsed.dob || "").trim(),
          sex: String(parsed.sex || "").trim().toUpperCase(),
          nationality: String(parsed.nationality || "").trim().toUpperCase(),
          citizenId,
          dateTime,
          jobStatus,
          gangStatus,
        },
      };
    } catch (err) {
      lastError = err.message;
    }
  }

  return {
    success: false,
    error: "ALL_MODELS_FAILED",
    message: lastError || "Semua model Gemini gagal merespon.",
  };
}
