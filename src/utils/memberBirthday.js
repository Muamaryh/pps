const MONTH_NAMES_ID = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Ags",
  "Sep",
  "Okt",
  "Nov",
  "Des",
];

const MONTH_NAME_MAP = {
  jan: 1, januari: 1, january: 1,
  feb: 2, februari: 2, february: 2,
  mar: 3, maret: 3, march: 3,
  apr: 4, april: 4,
  mei: 5, may: 5,
  jun: 6, juni: 6, june: 6,
  jul: 7, juli: 7, july: 7,
  ags: 8, agt: 8, aug: 8, agustus: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  okt: 10, oct: 10, oktober: 10, october: 10,
  nov: 11, november: 11,
  des: 12, dec: 12, desember: 12, december: 12,
};

export function getTodayDateKey(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Parse FiveM KTP / manual DOB strings into { year, month (1-12), day (1-31) }.
 * Supports: YYYY-MM-DD, YYYY/MM/DD, DD-MM-YYYY, DD/MM/YYYY, MM/DD/YYYY (unambiguous), DD Mon YYYY.
 */
export function parseMemberDob(dobStr) {
  const raw = String(dobStr || "").trim();
  if (!raw) return null;

  // 1. YYYY-MM-DD or YYYY/MM/DD or YYYY.MM.DD
  const isoMatch = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { year, month, day };
    }
  }

  // 2. DD-MM-YYYY / DD/MM/YYYY (or MM/DD/YYYY when second segment > 12)
  const dmyMatch = raw.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (dmyMatch) {
    let first = Number(dmyMatch[1]);
    let second = Number(dmyMatch[2]);
    let year = Number(dmyMatch[3]);
    if (year < 100) {
      year = year >= 30 ? 1900 + year : 2000 + year;
    }

    let day = first;
    let month = second;
    if (first <= 12 && second > 12) {
      month = first;
      day = second;
    }
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { year, month, day };
    }
  }

  // 3. DD Mon YYYY (e.g. "30 Nov 1998" or "17 Agustus 1999")
  const textMatch = raw.match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
  if (textMatch) {
    const day = Number(textMatch[1]);
    const month = MONTH_NAME_MAP[textMatch[2].toLowerCase()];
    const year = Number(textMatch[3]);
    if (month && day >= 1 && day <= 31) {
      return { year, month, day };
    }
  }

  return null;
}

export function getMemberAge(dobStr, now = new Date()) {
  const parsed = parseMemberDob(dobStr);
  if (!parsed) return null;

  let age = now.getFullYear() - parsed.year;
  const month = now.getMonth() + 1;
  if (month < parsed.month || (month === parsed.month && now.getDate() < parsed.day)) {
    age -= 1;
  }
  return age >= 0 ? age : null;
}

function compareDobNumber(value, operator, target) {
  if (operator === "<=") return value <= target;
  if (operator === ">=") return value >= target;
  if (operator === "<") return value < target;
  if (operator === ">") return value > target;
  return value === target;
}

/**
 * Filter cepat di kolom cari: "usia>=21", "usia<=20", "lahir<=2005", "lahir=2005", "<=2005".
 * Mengembalikan null kalau query bukan filter usia/tahun lahir (lanjut ke pencarian teks biasa).
 */
export function matchDobFilterQuery(dobStr, rawQuery, now = new Date()) {
  const q = String(rawQuery || "").trim().toLowerCase();
  if (!q) return null;

  const ageMatch = q.match(
    /^(?:usia|umur|age)\s*(<=|>=|<|>|=)?\s*(\d{1,3})(?:\s*(?:th|thn|tahun))?$/
  );
  if (ageMatch) {
    const age = getMemberAge(dobStr, now);
    if (age === null) return false;
    return compareDobNumber(age, ageMatch[1] || "=", Number(ageMatch[2]));
  }

  const yearMatch = q.match(
    /^(?:tahun\s+lahir|thn\s+lahir|tahun|lahir|yob)?\s*(<=|>=|<|>|=)?\s*(19\d{2}|20\d{2})$/
  );
  if (yearMatch) {
    const parsed = parseMemberDob(dobStr);
    if (!parsed) return false;
    return compareDobNumber(parsed.year, yearMatch[1] || "=", Number(yearMatch[2]));
  }

  return null;
}

export function formatMemberDobWithAge(dobStr, now = new Date()) {
  const dob = String(dobStr || "").trim();
  if (!dob) return "-";
  const age = getMemberAge(dob, now);
  return age === null ? dob : `${dob} (usia ${age} tahun)`;
}

export function getMemberBirthdayStatus(dobStr, now = new Date()) {
  const parsed = parseMemberDob(dobStr);
  if (!parsed) return null;

  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let nextBday = new Date(now.getFullYear(), parsed.month - 1, parsed.day);
  if (nextBday < todayStart) {
    nextBday = new Date(now.getFullYear() + 1, parsed.month - 1, parsed.day);
  }

  const diffMs = nextBday.getTime() - todayStart.getTime();
  const daysUntil = Math.round(diffMs / (24 * 60 * 60 * 1000));
  const isToday = daysUntil === 0;
  const targetYear = nextBday.getFullYear();
  const turningAge =
    parsed.year >= 1920 && parsed.year <= targetYear
      ? targetYear - parsed.year
      : null;

  const birthdayDateLabel = `${parsed.day} ${MONTH_NAMES_ID[parsed.month - 1] || ""}`.trim();

  return {
    isToday,
    daysUntil,
    turningAge,
    birthdayDateLabel,
    dobParsed: parsed,
  };
}

export function getBirthdayBuckets(members = [], upcomingDays = 7, now = new Date()) {
  const today = [];
  const upcoming = [];

  (members || []).forEach((member) => {
    if (!member || !member.dob) return;
    const info = getMemberBirthdayStatus(member.dob, now);
    if (!info) return;

    if (info.isToday) {
      today.push({ member, info });
    } else if (info.daysUntil > 0 && info.daysUntil <= upcomingDays) {
      upcoming.push({ member, info });
    }
  });

  today.sort((a, b) =>
    String(a.member.fullName || "").localeCompare(String(b.member.fullName || ""))
  );
  upcoming.sort((a, b) => {
    if (a.info.daysUntil !== b.info.daysUntil) {
      return a.info.daysUntil - b.info.daysUntil;
    }
    return String(a.member.fullName || "").localeCompare(
      String(b.member.fullName || "")
    );
  });

  return { today, upcoming };
}

export function buildBirthdayDiscordMessage(member, info) {
  const name = (member?.fullName || "Warga PPS").trim();
  const ageBadge =
    info?.turningAge && info.turningAge > 0 ? ` \`ke-${info.turningAge}\`` : "";
  const datePart = info?.birthdayDateLabel
    ? `${info.birthdayDateLabel} • Keluarga Besar LSM Paguyuban Pizza Sandy Shores`
    : "Keluarga Besar LSM Paguyuban Pizza Sandy Shores";

  return [
    `## Selamat Ulang Tahun, ${name}!`,
    `-# ${datePart}`,
    "",
    `> **${name}**${ageBadge}`,
    "",
    `*Semoga selalu sehat, panjang umur, rezeki lancar, dan makin solid bersama seluruh warga Sandy Shores.*`,
  ].join("\n");
}
