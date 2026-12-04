/**
 * Discord Webhook Notification Service for LSM Paguyuban Pizza Sandy Shores (PPS)
 * Sends clean, non-blocking embed notifications to the admin Discord channel
 * whenever new registrations, service requests, or Bansos claims arrive.
 */

import { loadDiscordWebhookConfig, saveDiscordWebhookConfig } from "./firebase";

export const DISCORD_WEBHOOK_AVATAR_URL = "https://lsmpps.my.id/webhook-avatar.jpg";

export const DEFAULT_DISCORD_WEBHOOK_CONFIG = {
  webhookUrl: "",
  kasWebhookUrl: "",
  birthdayWebhookUrl: "",
  enabled: true,
  notifyMemberReg: true,
  notifyMemberDecision: true,
  notifyServiceUmkm: true,
  notifyServiceMeeting: true,
  notifyBansos: true,
  notifyKas: true,
  notifyBirthday: true,
};

let cachedWebhookConfig = null;
let loadConfigPromise = null;

export function isValidDiscordWebhookUrl(url) {
  if (!url || typeof url !== "string") return false;
  return /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+/i.test(url.trim());
}

export async function getDiscordWebhookConfig(forceRefresh = false) {
  if (!forceRefresh && cachedWebhookConfig) return cachedWebhookConfig;

  try {
    if (!loadConfigPromise || forceRefresh) {
      loadConfigPromise = loadDiscordWebhookConfig().finally(() => {
        loadConfigPromise = null;
      });
    }
    const cloudCfg = await loadConfigPromise;
    cachedWebhookConfig = {
      ...DEFAULT_DISCORD_WEBHOOK_CONFIG,
      ...(cloudCfg || {}),
    };
    return cachedWebhookConfig;
  } catch (err) {
    console.warn("[Discord Webhook] Failed to load config:", err);
    return { ...DEFAULT_DISCORD_WEBHOOK_CONFIG };
  }
}

export async function updateDiscordWebhookConfig(nextConfig) {
  const saved = await saveDiscordWebhookConfig(nextConfig);
  cachedWebhookConfig = {
    ...DEFAULT_DISCORD_WEBHOOK_CONFIG,
    ...saved,
  };
  return cachedWebhookConfig;
}

function getAdminPortalUrl(tab = "") {
  const base =
    typeof window !== "undefined" && window.location?.origin
      ? `${window.location.origin}/admin`
      : "https://lsmpps.my.id/admin";
  return tab ? `${base}?tab=${encodeURIComponent(tab)}` : base;
}

function formatKasAmount(amount) {
  const num = Math.abs(Number(amount) || 0);
  return `$${num.toLocaleString("id-ID")}`;
}

function formatKasDateTime(timestampOrDate, fallbackDate) {
  const d = timestampOrDate ? new Date(timestampOrDate) : new Date();
  if (isNaN(d.getTime())) return String(fallbackDate || "-");
  const datePart = d.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const timePart = d.toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return `${datePart}, ${timePart} WIB`;
}

function formatSignedKasCurrency(amount) {
  const num = Number(amount) || 0;
  if (num < 0) return `-$${Math.abs(num).toLocaleString("id-ID")}`;
  return `$${num.toLocaleString("id-ID")}`;
}

function buildQuoteLines(rows) {
  return rows
    .filter((row) => row && row.value !== undefined && row.value !== null && String(row.value).trim() !== "")
    .map((row) => `> **${row.label}:** ${row.value}`);
}

function buildEditorialDescription({ heading, subtext, rows = [], footerLines = [] }) {
  const parts = [`## ${heading}`];
  if (subtext) parts.push(`-# ${subtext}`);
  const quoteLines = buildQuoteLines(rows);
  if (quoteLines.length > 0) {
    parts.push("", ...quoteLines);
  }
  const cleanFooterLines = footerLines.filter(Boolean);
  if (cleanFooterLines.length > 0) {
    parts.push("", ...cleanFooterLines);
  }
  return parts.join("\n");
}

function buildEmbed(eventType, data = {}) {
  const adminUrl = getAdminPortalUrl();
  const timestamp = new Date().toISOString();
  const footer = {
    text: "LSM Paguyuban Pizza Sandy Shores",
    icon_url: DISCORD_WEBHOOK_AVATAR_URL,
  };

  if (eventType === "MEMBER_REGISTRATION") {
    const verifyUrl = getAdminPortalUrl("member_registrations");
    return {
      description: buildEditorialDescription({
        heading: "Pendaftaran Anggota Baru",
        subtext: "Menunggu Verifikasi Pengurus • KTP IC & Status HUD",
        rows: [
          { label: "Nama Lengkap (IC)", value: String(data.fullName || "-") },
          { label: "Citizen ID / No KTP", value: `\`${data.icNumber || "-"}\`` },
          data.dob ? { label: "Tanggal Lahir (DOB)", value: `\`${String(data.dob)}\`` } : null,
          { label: "No. HP / WA IC", value: String(data.phone || "-") },
          { label: "Discord", value: `\`${String(data.discordTag || "-")}\`` },
          { label: "Pekerjaan (Job)", value: String(data.statusJob || "-") },
          { label: "Afiliasi / Gang", value: String(data.statusGang || "-") },
          { label: "Waktu HUD IC", value: `\`${String(data.statusTime || "-")}\`` },
        ],
        footerLines: [`Tinjau berkas di [Portal Admin (Verifikasi Anggota)](${verifyUrl})`],
      }),
      color: 0xfacc15,
      footer,
      timestamp,
    };
  }

  if (eventType === "MEMBER_APPROVED") {
    const membersUrl = getAdminPortalUrl("members_db");
    return {
      description: buildEditorialDescription({
        heading: "Anggota Resmi Disetujui",
        subtext: "Status: ANGGOTA RESMI • Terverifikasi Pengurus",
        rows: [
          { label: "Nama Lengkap (IC)", value: String(data.fullName || "-") },
          { label: "Citizen ID / No KTP", value: `\`${data.icNumber || "-"}\`` },
          { label: "Discord", value: `\`${String(data.discordTag || "-")}\`` },
          { label: "Diverifikasi Oleh", value: String(data.verifiedBy || "Admin LSM PPS") },
        ],
        footerLines: [`Lihat profil di [Database Anggota LSM PPS](${membersUrl})`],
      }),
      color: 0x10b981,
      footer,
      timestamp,
    };
  }

  if (eventType === "MEMBER_REJECTED") {
    const verifyUrl = getAdminPortalUrl("member_registrations");
    return {
      description: buildEditorialDescription({
        heading: "Pendaftaran Anggota Ditolak",
        subtext: "Status: DITOLAK • Tahap Verifikasi Berkas",
        rows: [
          { label: "Nama Lengkap (IC)", value: String(data.fullName || "-") },
          { label: "Citizen ID / No KTP", value: `\`${data.icNumber || "-"}\`` },
          { label: "Discord", value: `\`${String(data.discordTag || "-")}\`` },
          { label: "Diproses Oleh", value: String(data.rejectedBy || "Admin LSM PPS") },
          {
            label: "Alasan Penolakan",
            value: String(data.reason || "Berkas tidak memenuhi syarat verifikasi.").slice(0, 500),
          },
        ],
        footerLines: [`Arsip penolakan di [Portal Admin (Verifikasi Anggota)](${verifyUrl})`],
      }),
      color: 0xef4444,
      footer,
      timestamp,
    };
  }

  if (eventType === "SERVICE_UMKM") {
    const submissionsUrl = getAdminPortalUrl("submissions");
    return {
      description: buildEditorialDescription({
        heading: "Pengajuan Stan Lapak UMKM",
        subtext: `Tiket #${data.id || "-"} • VISITOR`,
        rows: [
          { label: "Nama Lengkap IC", value: String(data.characterName || data.namaKtp || "-") },
          { label: "Nomor KTP IC", value: `\`${data.citizenId || "-"}\`` },
          { label: "Kewarganegaraan", value: String(data.nationality || "INDONESIA") },
          { label: "Nomor HP IC", value: String(data.phoneNumber || "-") },
          { label: "Discord (OOC)", value: `\`${String(data.discordTag || "-")}\`` },
          { label: "Nama Usaha / Stan", value: String(data.businessName || "-") },
          { label: "Jenis Usaha", value: String(data.businessCategory || data.businessType || "-") },
          {
            label: "Lokasi Lapak",
            value: String(data.preferredLocation || data.locationPreference || "Area Pizza Sandy Shores"),
          },
          { label: "Kebutuhan Fasilitas", value: String(data.facilityNeeds || data.standNeeds || "-") },
        ],
        footerLines: [`Tinjau tiket di [Portal Admin (Kotak Masuk Layanan)](${submissionsUrl})`],
      }),
      color: 0x10b981,
      footer,
      timestamp,
    };
  }

  if (eventType === "SERVICE_MEETING") {
    const submissionsUrl = getAdminPortalUrl("submissions");
    return {
      description: buildEditorialDescription({
        heading: "Permintaan Jadwal Meeting",
        subtext: `Tiket #${data.id || "-"} • VISITOR`,
        rows: [
          { label: "Nama Lengkap IC", value: String(data.characterName || data.namaKtp || "-") },
          { label: "Nomor KTP IC", value: `\`${data.citizenId || "-"}\`` },
          { label: "Kewarganegaraan", value: String(data.nationality || "INDONESIA") },
          { label: "Nomor HP IC", value: String(data.phoneNumber || "-") },
          { label: "Discord (OOC)", value: `\`${String(data.discordTag || "-")}\`` },
          { label: "Asal Instansi / Kelompok", value: String(data.organization || data.agencyName || "-") },
          { label: "Topik Pertemuan", value: String(data.meetingTopic || "-") },
          {
            label: "Rincian Agenda",
            value: String(data.agendaDetail || data.description || "-").slice(0, 1000),
          },
        ],
        footerLines: [`Tinjau tiket di [Portal Admin (Kotak Masuk Layanan)](${submissionsUrl})`],
      }),
      color: 0x3b82f6,
      footer,
      timestamp,
    };
  }

  if (eventType === "BANSOS_CLAIM") {
    const bansosUrl = getAdminPortalUrl("bansos_db");
    return {
      description: buildEditorialDescription({
        heading: "Klaim Bantuan Sosial Masuk",
        subtext: `Program: ${String(data.programTitle || "-")}`,
        rows: [
          { label: "Nama Lengkap IC", value: String(data.fullName || "-") },
          { label: "Citizen ID", value: `\`${data.citizenId || "-"}\`` },
          {
            label: "Kode Kupon",
            value: `\`${data.couponCode || data.claimCode || data.kodeKupon || "-"}\``,
          },
        ],
        footerLines: [`Verifikasi klaim di [Portal Admin (Bansos Warga)](${bansosUrl})`],
      }),
      color: 0xdc2626,
      footer,
      timestamp,
    };
  }

  if (eventType === "KAS_INCOME") {
    const isDarren = data.wallet === "Darren";
    const isGeneralIncome =
      data.allocationMode === "GENERAL_INCOME" ||
      data.allocationMode === "MANUAL_INCOME";
    const isMemberKas =
      !isGeneralIncome &&
      Boolean(
        data.memberId ||
        data.memberCid ||
        data.allocationMode === "STANDARD_PRESET" ||
        data.allocationMode === "CONVERT_DURATION" ||
        data.allocationMode === "CUSTOM_MONTHLY"
      );
    const posKasLabel = isDarren ? "Kas Darren" : "Kas Oita";
    const dateLabel = formatKasDateTime(data.timestamp, data.date);
    const categoryLabel = data.category || (isMemberKas ? "Iuran Kas Anggota" : "Pemasukan Kas");
    const netBalanceText =
      typeof data.netBalance === "number"
        ? `\`${formatSignedKasCurrency(data.netBalance)}\``
        : "`-`";

    const rawTitle = String(data.title || "-").trim();
    const displayTitle =
      !isMemberKas && data.memberName
        ? rawTitle.replace(/\s*\(\s*Dari\s*:\s*[^)]+\)\s*$/i, "").trim() || rawTitle
        : rawTitle;

    return {
      description: buildEditorialDescription({
        heading: isMemberKas ? "Kas Anggota Masuk" : "Pemasukan Kas Baru",
        subtext: `${dateLabel} • ${posKasLabel} • ${categoryLabel}`,
        rows: [
          { label: "Nominal", value: `\`+${formatKasAmount(data.amount)}\`` },
          data.memberName
            ? {
                label: isMemberKas ? "Anggota" : "Sumber / Donatur",
                value: String(data.memberName),
              }
            : null,
          isMemberKas && data.memberCid
            ? { label: "Citizen ID", value: `\`${String(data.memberCid)}\`` }
            : null,
          { label: "Keterangan", value: displayTitle },
          data.notes ? { label: "Catatan", value: String(data.notes).slice(0, 350) } : null,
          {
            label: "Pencatat",
            value: String(data.responsible || data.recordedBy || (isDarren ? "Darren" : "Oita")),
          },
        ],
        footerLines: [`Saldo Bersih LSM: ${netBalanceText}`],
      }),
      color: 0x10b981,
      footer,
      timestamp,
    };
  }

  if (eventType === "KAS_EXPENSE") {
    const isDarren = data.wallet === "Darren";
    const posKasLabel = isDarren ? "Kas Darren" : "Kas Oita";
    const dateLabel = formatKasDateTime(data.timestamp, data.date);
    const categoryLabel = data.category || "Operasional & Logistik";
    const netBalanceText =
      typeof data.netBalance === "number"
        ? `\`${formatSignedKasCurrency(data.netBalance)}\``
        : "`-`";

    return {
      description: buildEditorialDescription({
        heading: "Pengeluaran Kas",
        subtext: `${dateLabel} • ${posKasLabel} • ${categoryLabel}`,
        rows: [
          { label: "Nominal", value: `\`-${formatKasAmount(data.amount)}\`` },
          { label: "Keterangan", value: String(data.title || "-") },
          data.notes ? { label: "Catatan", value: String(data.notes).slice(0, 350) } : null,
          {
            label: "Pencatat",
            value: String(data.responsible || data.recordedBy || "Pengurus LSM"),
          },
        ],
        footerLines: [`Saldo Bersih LSM: ${netBalanceText}`],
      }),
      color: 0xdc2626,
      footer,
      timestamp,
    };
  }

  if (eventType === "KAS_TRANSFER") {
    const fromW = data.fromWallet === "Darren" ? "Darren" : "Oita";
    const toW = data.toWallet === "Darren" ? "Darren" : "Oita";
    const dateLabel = formatKasDateTime(data.timestamp, data.date);
    const oitaText =
      typeof data.oitaBalance === "number"
        ? `\`${formatSignedKasCurrency(data.oitaBalance)}\``
        : "`-`";
    const darrenText =
      typeof data.darrenBalance === "number"
        ? `\`${formatSignedKasCurrency(data.darrenBalance)}\``
        : "`-`";
    const netBalanceText =
      typeof data.netBalance === "number"
        ? `\`${formatSignedKasCurrency(data.netBalance)}\``
        : "`-`";

    return {
      description: buildEditorialDescription({
        heading: "Pindah Kas Antar Bendahara",
        subtext: `${dateLabel} • Kas ${fromW} -> Kas ${toW} • Transfer Internal`,
        rows: [
          { label: "Nominal", value: `\`${formatKasAmount(data.amount)}\`` },
          { label: "Keterangan", value: String(data.title || "-") },
          data.notes ? { label: "Catatan", value: String(data.notes).slice(0, 350) } : null,
          { label: "Pencatat", value: String(data.responsible || `${fromW} -> ${toW}`) },
        ],
        footerLines: [
          `Saldo Bersih LSM: ${netBalanceText} *(tetap)*`,
          `-# Kas Oita: ${oitaText} • Kas Darren: ${darrenText}`,
        ],
      }),
      color: 0x6366f1,
      footer,
      timestamp,
    };
  }

  if (eventType === "KAS_REPORT") {
    const modeLabel = data.mode === "SUMMARY" ? "Ringkasan Saldo Kas" : "Laporan Lengkap & Mutasi Kas";
    const walletLabel =
      data.walletFilter === "OITA"
        ? "Pos Kas Oita"
        : data.walletFilter === "DARREN"
        ? "Pos Kas Darren"
        : "Semua Pos Kas (Oita + Darren)";
    const rawReport = String(data.reportText || "").trim();
    const safeReport =
      rawReport.length > 3750
        ? `${rawReport.slice(0, 3720)}\n... (terpotong, hubungi Bendahara untuk arsip lengkap)`
        : rawReport;

    return {
      description: [
        `## Laporan Keuangan LSM PPS`,
        `-# ${modeLabel} • ${walletLabel}`,
        "",
        `\`\`\`text\n${safeReport}\n\`\`\``,
      ].join("\n"),
      color: 0xfacc15,
      footer,
      timestamp,
    };
  }

  // TEST notification
  if (data?.isKasTest) {
    return {
      description: buildEditorialDescription({
        heading: "Tes Koneksi Webhook Keuangan Berhasil",
        subtext: "Buku Kas LSM Paguyuban Pizza Sandy Shores",
        rows: [
          { label: "Status", value: "Aktif & Siap Menerima Laporan Kas" },
          { label: "Pengirim", value: "Sistem Buku Kas LSM PPS" },
        ],
      }),
      color: 0x10b981,
      footer,
      timestamp,
    };
  }

  if (data?.isBirthdayTest) {
    return {
      description: buildEditorialDescription({
        heading: "Tes Koneksi Webhook Ulang Tahun Berhasil",
        subtext: "Ucapan Ulang Tahun Otomatis Anggota Resmi LSM PPS",
        rows: [
          { label: "Jadwal Otomatis", value: "Setiap Hari • 00:00 WIB" },
          { label: "Pengirim", value: "Portal LSM PPS" },
        ],
      }),
      color: 0xfacc15,
      footer,
      timestamp,
    };
  }

  return {
    description: buildEditorialDescription({
      heading: "Tes Koneksi Webhook LSM PPS Berhasil",
      subtext: "Portal Admin LSM Paguyuban Pizza Sandy Shores",
      rows: [
        { label: "Status", value: "Aktif & Siap Menerima Notifikasi" },
        { label: "Pengirim", value: "Sistem Portal Admin LSM PPS" },
      ],
      footerLines: [`Buka [Portal Admin LSM PPS](${adminUrl})`],
    }),
    color: 0xfacc15,
    footer,
    timestamp,
  };
}

function splitReportTextIntoChunks(rawText, maxLen = 3600) {
  const clean = String(rawText || "").trim();
  if (!clean || clean.length <= maxLen) return [clean];

  const lines = clean.split("\n");
  const chunks = [];
  let current = "";

  for (const line of lines) {
    const addition = current ? `\n${line}` : line;
    if (current && current.length + addition.length > maxLen) {
      chunks.push(current);
      current = line;
    } else {
      current += addition;
    }
  }
  if (current) chunks.push(current);
  return chunks.length > 0 ? chunks : [clean.slice(0, maxLen)];
}

async function postSingleEmbed(targetUrl, embed, data = {}) {
  const baseBody = {
    username: "Portal LSM PPS",
    avatar_url: DISCORD_WEBHOOK_AVATAR_URL,
    embeds: [embed],
  };

  let resp = await fetch(targetUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(baseBody),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    // Auto-handle Discord Forum Channels (code 220001 requires thread_name or ?thread_id=...)
    if (resp.status === 400 && (errText.includes("220001") || errText.includes("thread_name"))) {
      const headingMatch = String(embed.description || "").match(/^##\s+(.+)$/m);
      const baseTitle = embed.title || headingMatch?.[1] || "Notifikasi LSM PPS";
      const suffix = data?.title
        ? ` - ${String(data.title).slice(0, 50)}`
        : data?.fullName
        ? ` - ${String(data.fullName).slice(0, 50)}`
        : "";
      const threadName = `${baseTitle}${suffix}`.slice(0, 100);
      resp = await fetch(targetUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...baseBody,
          thread_name: threadName,
        }),
      });
      if (resp.ok) {
        return { ok: true, forumThreadCreated: true };
      }
      const retryErr = await resp.text().catch(() => "");
      return {
        ok: false,
        error: `Discord merespons HTTP ${resp.status}${retryErr ? `: ${retryErr.slice(0, 120)}` : ""}`,
      };
    }
    return { ok: false, error: `Discord merespons HTTP ${resp.status}${errText ? `: ${errText.slice(0, 120)}` : ""}` };
  }

  return { ok: true };
}

/**
 * Send Discord webhook notification (non-blocking by default for user flows)
 */
export async function sendDiscordNotification(eventType, data = {}, customUrl = null) {
  try {
    const cfg = await getDiscordWebhookConfig(eventType === "TEST" || eventType === "KAS_REPORT");
    const isKasEvent =
      eventType === "KAS_INCOME" ||
      eventType === "KAS_EXPENSE" ||
      eventType === "KAS_TRANSFER" ||
      eventType === "KAS_REPORT";
    const targetUrl = (
      customUrl ||
      (isKasEvent && isValidDiscordWebhookUrl(cfg.kasWebhookUrl) ? cfg.kasWebhookUrl : cfg.webhookUrl) ||
      ""
    ).trim();

    if (!isValidDiscordWebhookUrl(targetUrl)) {
      return { ok: false, skipped: true, reason: "URL Webhook Discord belum diisi atau tidak valid." };
    }

    if (eventType !== "TEST" && eventType !== "KAS_REPORT") {
      if (!cfg.enabled) return { ok: false, skipped: true, reason: "Notifikasi Discord sedang dinonaktifkan." };
      if (eventType === "MEMBER_REGISTRATION" && !cfg.notifyMemberReg) return { ok: false, skipped: true };
      if ((eventType === "MEMBER_APPROVED" || eventType === "MEMBER_REJECTED") && !cfg.notifyMemberDecision) return { ok: false, skipped: true };
      if (eventType === "SERVICE_UMKM" && !cfg.notifyServiceUmkm) return { ok: false, skipped: true };
      if (eventType === "SERVICE_MEETING" && !cfg.notifyServiceMeeting) return { ok: false, skipped: true };
      if (eventType === "BANSOS_CLAIM" && !cfg.notifyBansos) return { ok: false, skipped: true };
      if (isKasEvent && !cfg.notifyKas) return { ok: false, skipped: true };
    }

    // Auto-split long KAS_REPORT into sequential parts so no transactions are truncated
    if (eventType === "KAS_REPORT") {
      const chunks = splitReportTextIntoChunks(data.reportText || "", 3600);
      const totalParts = chunks.length;
      const modeLabel = data.mode === "SUMMARY" ? "Ringkasan Saldo Kas" : "Laporan Lengkap & Mutasi Kas";
      const walletLabel =
        data.walletFilter === "OITA"
          ? "Pos Kas Oita"
          : data.walletFilter === "DARREN"
          ? "Pos Kas Darren"
          : "Semua Pos Kas (Oita + Darren)";
      const timestamp = new Date().toISOString();

      for (let i = 0; i < totalParts; i++) {
        const partSuffix = totalParts > 1 ? ` (Bagian ${i + 1}/${totalParts})` : "";
        const embed = {
          description:
            i === 0
              ? [
                  `## Laporan Keuangan LSM PPS${partSuffix}`,
                  `-# ${modeLabel} • ${walletLabel}`,
                  "",
                  `\`\`\`text\n${chunks[i]}\n\`\`\``,
                ].join("\n")
              : [
                  `## Lanjutan Laporan Keuangan${partSuffix}`,
                  `-# ${modeLabel} • ${walletLabel}`,
                  "",
                  `\`\`\`text\n${chunks[i]}\n\`\`\``,
                ].join("\n"),
          color: 0xfacc15,
          footer: {
            text: `LSM Paguyuban Pizza Sandy Shores${partSuffix}`,
            icon_url: DISCORD_WEBHOOK_AVATAR_URL,
          },
          timestamp,
        };
        const res = await postSingleEmbed(targetUrl, embed, data);
        if (!res.ok) return res;
        if (i < totalParts - 1) {
          await new Promise((r) => setTimeout(r, 500));
        }
      }
      return { ok: true, partsSent: totalParts };
    }

    const embed = buildEmbed(eventType, data);
    return await postSingleEmbed(targetUrl, embed, data);
  } catch (err) {
    console.warn("[Discord Webhook] Send failed:", err);
    return { ok: false, error: err?.message || "Gagal menghubungi server Discord." };
  }
}
