// ==========================================================================
// AUTOMATED DAILY BIRTHDAY GREETING BOT -> DISCORD WEBHOOK (00:00 WIB)
// Runs via GitHub Actions every day at 17:00 UTC (00:00 WIB).
// Zero external dependencies (Node 20+ native fetch). Public-safe (no /admin links).
// ==========================================================================

import { fileURLToPath } from "node:url";
import { parseMemberDob } from "../src/utils/memberBirthday.js";

const MEMBERS_PROJECT_ID = "pendaftaran-paps";
const CONFIG_PROJECT_ID = "branda-pps";
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DISCORD_WEBHOOK_AVATAR_URL = "https://lsmpps.my.id/webhook-avatar.jpg";

const INDO_MONTHS = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

function getWibToday(overrideDateStr = "") {
  const cleanOverride = String(overrideDateStr || "").trim();
  const match = cleanOverride.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return {
        year,
        month,
        day,
        dateKey: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
        dateLabel: `${day} ${INDO_MONTHS[month - 1]} ${year}`,
      };
    }
  }

  const wibDate = new Date(Date.now() + WIB_OFFSET_MS);
  const year = wibDate.getUTCFullYear();
  const month = wibDate.getUTCMonth() + 1;
  const day = wibDate.getUTCDate();
  return {
    year,
    month,
    day,
    dateKey: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    dateLabel: `${day} ${INDO_MONTHS[month - 1]} ${year}`,
  };
}

function getFieldValue(field) {
  if (!field) return null;
  if ("stringValue" in field) return field.stringValue;
  if ("integerValue" in field) return Number(field.integerValue);
  if ("doubleValue" in field) return Number(field.doubleValue);
  if ("booleanValue" in field) return field.booleanValue;
  return null;
}

function isValidWebhookUrl(url) {
  if (!url || typeof url !== "string") return false;
  return /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+/i.test(url.trim());
}

const MEMBER_MASK_QUERY = ["fullName", "icNumber", "dob", "discordTag", "status"]
  .map((f) => `mask.fieldPaths=${encodeURIComponent(f)}`)
  .join("&");

async function fetchWithRetry(url, options = {}, { retries = 4, baseDelayMs = 1500, label = "Request" } = {}) {
  let lastRes = null;
  let lastErr = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        ...options,
        signal: options.signal || AbortSignal.timeout(15000),
      });
      lastRes = res;

      const isRetryable = res.status === 429 || res.status >= 500;
      if (res.ok || !isRetryable || attempt === retries) {
        return res;
      }

      const retryAfterSec = Number(res.headers.get("retry-after"));
      const delayMs =
        Number.isFinite(retryAfterSec) && retryAfterSec > 0
          ? Math.min(retryAfterSec * 1000, 30000)
          : Math.round(baseDelayMs * Math.pow(2, attempt) + Math.random() * 400);

      console.warn(
        `[Birthday Bot] ${label} mendapat HTTP ${res.status} (percobaan ${attempt + 1}/${retries + 1}), mencoba ulang dalam ${delayMs}ms...`
      );
      await new Promise((r) => setTimeout(r, delayMs));
    } catch (err) {
      lastErr = err;
      if (attempt === retries) throw err;
      const delayMs = Math.round(baseDelayMs * Math.pow(2, attempt) + Math.random() * 400);
      console.warn(
        `[Birthday Bot] ${label} gagal jaringan (${err?.message || "error"}), mencoba ulang dalam ${delayMs}ms...`
      );
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }

  if (lastRes) return lastRes;
  throw lastErr || new Error(`${label} gagal setelah ${retries + 1} percobaan`);
}

async function fetchWebhookConfig() {
  const url = `https://firestore.googleapis.com/v1/projects/${CONFIG_PROJECT_ID}/databases/(default)/documents/pps_website/discord_webhook_config`;
  const res = await fetchWithRetry(url, {}, { label: "Konfigurasi webhook" });
  if (!res.ok) throw new Error(`Gagal membaca konfigurasi webhook (HTTP ${res.status})`);
  const data = await res.json();
  const f = data.fields || {};
  return {
    webhookUrl: getFieldValue(f.webhookUrl) || "",
    birthdayWebhookUrl: getFieldValue(f.birthdayWebhookUrl) || "",
    enabled: getFieldValue(f.enabled) !== false,
    notifyBirthday: getFieldValue(f.notifyBirthday) !== false,
    lastAutoBirthdaySentDate: getFieldValue(f.lastAutoBirthdaySentDate) || "",
  };
}

async function saveLastBirthdaySentDate(dateKey) {
  const url = `https://firestore.googleapis.com/v1/projects/${CONFIG_PROJECT_ID}/databases/(default)/documents/pps_website/discord_webhook_config?updateMask.fieldPaths=lastAutoBirthdaySentDate&updateMask.fieldPaths=lastAutoBirthdaySentAt`;
  const res = await fetchWithRetry(
    url,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fields: {
          lastAutoBirthdaySentDate: { stringValue: dateKey },
          lastAutoBirthdaySentAt: { stringValue: new Date().toISOString() },
        },
      }),
    },
    { retries: 2, label: "Simpan guard tanggal" }
  );
  if (!res.ok) {
    console.warn(`[Birthday Bot] Warning: gagal menyimpan guard lastAutoBirthdaySentDate (HTTP ${res.status})`);
  }
}

async function fetchAllMembers() {
  let pageToken = "";
  let allDocs = [];
  let guard = 0;

  do {
    guard++;
    // Use mask.fieldPaths to fetch ONLY lightweight text fields (~50 KB instead of 20+ MB base64 photos)
    const url =
      `https://firestore.googleapis.com/v1/projects/${MEMBERS_PROJECT_ID}/databases/(default)/documents/artifacts/portal-anggota-app/public/data/members?pageSize=200&${MEMBER_MASK_QUERY}` +
      (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "");
    const res = await fetchWithRetry(url, {}, { label: `Database anggota (hal ${guard})` });
    if (!res.ok) throw new Error(`Gagal memuat database anggota (HTTP ${res.status})`);
    const data = await res.json();
    allDocs = allDocs.concat(data.documents || []);
    pageToken = data.nextPageToken || "";
  } while (pageToken && guard < 30);

  return allDocs.map((d) => {
    const f = d.fields || {};
    return {
      id: d.name.split("/").pop(),
      fullName: String(getFieldValue(f.fullName) || "").trim(),
      icNumber: String(getFieldValue(f.icNumber) || "").trim(),
      dob: String(getFieldValue(f.dob) || "").trim(),
      discordTag: String(getFieldValue(f.discordTag) || "").trim(),
      status: String(getFieldValue(f.status) || "").trim(),
    };
  });
}

function buildBirthdayEmbed(matches, todayInfo) {
  const isSingle = matches.length === 1;
  const heading = isSingle
    ? `## Selamat Ulang Tahun, ${matches[0].member.fullName}!`
    : `## Selamat Ulang Tahun Warga LSM PPS!`;
  const subtext = isSingle
    ? `-# ${todayInfo.dateLabel} • Keluarga Besar LSM Paguyuban Pizza Sandy Shores`
    : `-# ${todayInfo.dateLabel} • ${matches.length} Anggota Berulang Tahun Hari Ini`;

  const quoteLines = matches.map(({ member, turningAge }) => {
    const ageBadge = turningAge && turningAge > 0 ? ` \`ke-${turningAge}\`` : "";
    const prefix = isSingle ? "> " : "> • ";
    return `${prefix}**${member.fullName || "Warga PPS"}**${ageBadge}`;
  });

  const description = [
    heading,
    subtext,
    "",
    ...quoteLines,
    "",
    "*Di hari spesial ini, seluruh warga LSM Paguyuban Pizza Sandy Shores mendoakan yang terbaik. Semoga selalu diberi kesehatan, keberkahan, dan terus solid menjaga kebersamaan di Sandy Shores.*",
  ].join("\n");

  return {
    description,
    color: 0xfacc15,
    footer: {
      text: "LSM Paguyuban Pizza Sandy Shores",
      icon_url: DISCORD_WEBHOOK_AVATAR_URL,
    },
    timestamp: new Date().toISOString(),
  };
}

async function postEmbedToDiscord(webhookUrl, embed) {
  const baseBody = {
    username: "Portal LSM PPS",
    avatar_url: DISCORD_WEBHOOK_AVATAR_URL,
    embeds: [embed],
  };

  let res = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(baseBody),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    if (res.status === 400 && (errText.includes("220001") || errText.includes("thread_name"))) {
      const headingMatch = String(embed.description || "").match(/^##\s+(.+)$/m);
      const forumTitle = String(
        embed.title || (headingMatch ? headingMatch[1] : "Selamat Ulang Tahun Warga LSM PPS")
      ).slice(0, 100);
      res = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...baseBody,
          thread_name: forumTitle,
        }),
      });
    } else {
      throw new Error(`Discord HTTP ${res.status}: ${errText.slice(0, 200)}`);
    }
  }

  if (!res.ok) {
    const retryErr = await res.text().catch(() => "");
    throw new Error(`Discord retry HTTP ${res.status}: ${retryErr.slice(0, 200)}`);
  }
}

export async function runDailyBirthdayAlerts(options = {}) {
  const forceRun =
    typeof options.forceRun === "boolean"
      ? options.forceRun
      : String(process.env.FORCE_RUN || "").toLowerCase() === "true";
  const dryRun =
    typeof options.dryRun === "boolean"
      ? options.dryRun
      : String(process.env.DRY_RUN || "").toLowerCase() === "true";
  const targetDateEnv =
    typeof options.targetDate === "string"
      ? options.targetDate.trim()
      : String(process.env.TARGET_DATE || "").trim();
  const todayInfo = getWibToday(targetDateEnv);

  console.log(
    `[Birthday Bot] WIB date: ${todayInfo.dateLabel} (${todayInfo.dateKey}) | forceRun=${forceRun} | dryRun=${dryRun}`
  );

  const cfg = await fetchWebhookConfig();
  if (!cfg.enabled && !forceRun) {
    console.log("[Birthday Bot] Notifikasi Discord dinonaktifkan di Tab Keamanan. Skip.");
    return;
  }
  if (!cfg.notifyBirthday && !forceRun) {
    console.log("[Birthday Bot] Toggle Ucapan Ulang Tahun dinonaktifkan di Tab Keamanan. Skip.");
    return;
  }

  if (!forceRun && !dryRun && cfg.lastAutoBirthdaySentDate === todayInfo.dateKey) {
    console.log(`[Birthday Bot] Ucapan ulang tahun untuk ${todayInfo.dateKey} sudah terkirim sebelumnya. Skip duplikat.`);
    return;
  }

  const targetUrl = (
    process.env.DISCORD_BIRTHDAY_WEBHOOK_URL ||
    cfg.birthdayWebhookUrl ||
    cfg.webhookUrl ||
    ""
  ).trim();

  if (!isValidWebhookUrl(targetUrl)) {
    console.log("[Birthday Bot] URL Webhook Discord belum diatur atau tidak valid. Skip.");
    return;
  }

  const members = await fetchAllMembers();
  const eligibleMembers = members.filter(
    (m) => m.status !== "REJECTED"
  );

  const matches = [];
  for (const member of eligibleMembers) {
    if (!member.dob) continue;
    const parsed = parseMemberDob(member.dob);
    if (!parsed) continue;
    if (parsed.month === todayInfo.month && parsed.day === todayInfo.day) {
      const turningAge =
        parsed.year >= 1920 && parsed.year <= todayInfo.year
          ? todayInfo.year - parsed.year
          : null;
      matches.push({ member, turningAge });
    }
  }

  matches.sort((a, b) => a.member.fullName.localeCompare(b.member.fullName));
  console.log(
    `[Birthday Bot] Total anggota (resmi & menunggu verifikasi): ${eligibleMembers.length} | Ulang tahun hari ini (${todayInfo.dateKey}): ${matches.length}`
  );

  if (matches.length === 0) {
    console.log("[Birthday Bot] Tidak ada anggota yang berulang tahun pada tanggal ini. Selesai.");
    return;
  }

  const embed = buildBirthdayEmbed(matches, todayInfo);

  if (dryRun) {
    console.log("[Birthday Bot] DRY_RUN aktif — embed yang akan dikirim:");
    console.log(JSON.stringify(embed, null, 2));
    return;
  }

  await postEmbedToDiscord(targetUrl, embed);
  console.log(`[Birthday Bot] Berhasil mengirim ucapan ulang tahun untuk ${matches.length} anggota ke Discord!`);

  if (!targetDateEnv) {
    await saveLastBirthdaySentDate(todayInfo.dateKey);
  }
  return { sent: true, count: matches.length, dateKey: todayInfo.dateKey };
}

const isDirectExecution =
  process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];

if (isDirectExecution) {
  runDailyBirthdayAlerts().catch((err) => {
    console.error("[Birthday Bot] Fatal error:", err);
    process.exit(1);
  });
}
