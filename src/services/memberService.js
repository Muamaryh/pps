// ==========================================================================
// MEMBER REGISTRATION & DATABASE SERVICE (INTEGRATED FOR LSM PPS)
// Connects to the official PPS Member Database (pendaftaran-paps)
// ==========================================================================

import { initializeApp, getApps } from "firebase/app";
import {
  getFirestore,
  collection,
  doc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
} from "firebase/firestore";

const memberFirebaseConfig = {
  apiKey: "AIzaSyDB7TFVRDRvgMI4q_XtwnxSqOhCKZ2xAe8",
  authDomain: "pendaftaran-paps.firebaseapp.com",
  projectId: "pendaftaran-paps",
  storageBucket: "pendaftaran-paps.firebasestorage.app",
  messagingSenderId: "263750919370",
  appId: "1:263750919370:web:ed32312897807281498033",
  measurementId: "G-RBTWG5K8W1",
};

let _memberApp = null;
let _memberDb = null;

function getMemberApp() {
  if (!_memberApp) {
    _memberApp =
      getApps().find((a) => a.name === "paps-members") ||
      initializeApp(memberFirebaseConfig, "paps-members");
  }
  return _memberApp;
}

function getMemberDb() {
  if (!_memberDb) {
    _memberDb = getFirestore(getMemberApp());
  }
  return _memberDb;
}

const APP_ID = "portal-anggota-app";
const MEMBERS_COL_PATH = ["artifacts", APP_ID, "public", "data", "members"];
const EXTERNAL_JASRA_COL_PATH = ["artifacts", APP_ID, "public", "data", "external_jasra"];
const JASRA_DISTRIBUTIONS_COL_PATH = ["artifacts", APP_ID, "public", "data", "jasra_distributions"];
const DISMISSED_MEMBERS_COL_PATH = ["artifacts", APP_ID, "public", "data", "dismissed_members"];
const MEMBER_ACTIVITY_LOGS_COL_PATH = ["artifacts", APP_ID, "public", "data", "member_activity_logs"];
const EXTERNAL_JASRA_STORAGE_KEY = "pps_external_jasra_cache";
const DISMISSED_MEMBERS_STORAGE_KEY = "pps_dismissed_members_cache";

export const ACTIVITY_TARGET_NONGKRONG = 7;
export const ACTIVITY_TARGET_AGENDA = 4;

/**
 * Fetch all external Jasra recipients (non-members) from cloud database
 */
export async function loadExternalJasraCloud() {
  try {
    const colRef = collection(getMemberDb(), ...EXTERNAL_JASRA_COL_PATH);
    const snap = await getDocs(colRef);
    const list = [];
    snap.forEach((d) => {
      if (d.id !== "_meta") {
        list.push({ id: d.id, ...d.data() });
      }
    });
    list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    try {
      localStorage.setItem(EXTERNAL_JASRA_STORAGE_KEY, JSON.stringify(list));
    } catch {}
    return list;
  } catch (err) {
    console.warn("Gagal memuat penerima Jasra luar dari cloud, membaca cache:", err);
    try {
      const cached = localStorage.getItem(EXTERNAL_JASRA_STORAGE_KEY);
      if (cached) return JSON.parse(cached);
    } catch {}
    return [];
  }
}

/**
 * Real-time listener for external Jasra recipients (non-members)
 */
export function subscribeExternalJasraCloud(onUpdate, onError) {
  try {
    const colRef = collection(getMemberDb(), ...EXTERNAL_JASRA_COL_PATH);
    return onSnapshot(
      colRef,
      (snap) => {
        const list = [];
        snap.forEach((d) => {
          if (d.id !== "_meta") {
            list.push({ id: d.id, ...d.data() });
          }
        });
        list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        try {
          localStorage.setItem(EXTERNAL_JASRA_STORAGE_KEY, JSON.stringify(list));
        } catch {}
        if (typeof onUpdate === "function") onUpdate(list);
      },
      (err) => {
        console.warn("Subscription external Jasra notice:", err);
        try {
          const cached = localStorage.getItem(EXTERNAL_JASRA_STORAGE_KEY);
          if (cached && typeof onUpdate === "function") {
            onUpdate(JSON.parse(cached));
          }
        } catch {}
        if (typeof onError === "function") onError(err);
      }
    );
  } catch (err) {
    console.error("Gagal inisialisasi listener external Jasra:", err);
    return () => {};
  }
}

/**
 * Save or update an external Jasra recipient (Admin)
 */
export async function saveExternalJasraCloud(data) {
  const docId = data.id || "EXT_JASRA_" + Date.now() + "_" + Math.random().toString(36).substring(2, 6);
  const now = new Date();
  const dateStr = data.dateGiven || now.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  const payload = {
    ...data,
    id: docId,
    fullName: String(data.fullName || "").trim().toUpperCase(),
    citizenId: String(data.citizenId || "").trim().toUpperCase(),
    phone: String(data.phone || "").trim(),
    ktpPhoto: data.ktpPhoto || "",
    voucherDetail: data.voucherDetail || { treatment: 10, pingsan: 10 },
    packageLabel: data.packageLabel || "10 Tritmen • 10 Pingsan",
    dateGiven: dateStr,
    notes: String(data.notes || "").trim(),
    status: data.status || "ACTIVE",
    createdAt: data.createdAt || Date.now(),
    updatedAt: Date.now(),
  };

  const docRef = doc(getMemberDb(), ...EXTERNAL_JASRA_COL_PATH, docId);
  await setDoc(docRef, payload, { merge: true });

  try {
    const cached = JSON.parse(localStorage.getItem(EXTERNAL_JASRA_STORAGE_KEY) || "[]");
    const updated = cached.some((item) => item.id === docId)
      ? cached.map((item) => (item.id === docId ? { ...item, ...payload } : item))
      : [payload, ...cached];
    localStorage.setItem(EXTERNAL_JASRA_STORAGE_KEY, JSON.stringify(updated));
  } catch {}

  return payload;
}

/**
 * Delete an external Jasra recipient
 */
export async function deleteExternalJasraCloud(id) {
  const docRef = doc(getMemberDb(), ...EXTERNAL_JASRA_COL_PATH, id);
  await deleteDoc(docRef);

  // Also delete corresponding distribution in jasra_distributions if present
  try {
    const distDirectRef = doc(getMemberDb(), ...JASRA_DISTRIBUTIONS_COL_PATH, "DIST_" + id);
    await deleteDoc(distDirectRef);

    const distSnap = await getDocs(collection(getMemberDb(), ...JASRA_DISTRIBUTIONS_COL_PATH));
    for (const d of distSnap.docs) {
      if (d.id === "_meta") continue;
      if (d.id === id || d.id === "DIST_" + id) {
        await deleteDoc(doc(getMemberDb(), ...JASRA_DISTRIBUTIONS_COL_PATH, d.id));
      }
    }
  } catch (distErr) {
    console.warn("Notice: Gagal sync delete distribusi dari jasra_distributions:", distErr);
  }

  try {
    const cached = JSON.parse(localStorage.getItem(EXTERNAL_JASRA_STORAGE_KEY) || "[]");
    const updated = cached.filter((item) => item.id !== id);
    localStorage.setItem(EXTERNAL_JASRA_STORAGE_KEY, JSON.stringify(updated));
  } catch {}

  return true;
}

/**
 * Export external Jasra recipients to Excel
 */
export async function exportExternalJasraToExcel(list = []) {
  if (!Array.isArray(list) || list.length === 0) return false;
  const XLSX = await import("xlsx");

  const rows = list.map((item, index) => ({
    No: index + 1,
    "ID Penerima": item.id,
    "NAMA LENGKAP (IC)": item.fullName || "-",
    "CITIZEN ID / NO KTP": item.citizenId || "-",
    "NO TLP / WA": item.phone || "-",
    "TANGGAL DIBERIKAN": item.dateGiven || "-",
    "PAKET MANFAAT": item.packageLabel || "10 Tritmen • 10 Pingsan",
    "STATUS": item.status === "ACTIVE" ? "AKTIF" : "SELESAI",
    "CATATAN / KETERANGAN": item.notes || "-",
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows);
  worksheet["!cols"] = [
    { wch: 6 },
    { wch: 20 },
    { wch: 25 },
    { wch: 20 },
    { wch: 18 },
    { wch: 18 },
    { wch: 25 },
    { wch: 12 },
    { wch: 30 },
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Penerima Jasra Luar Anggota");
  const today = new Date().toISOString().split("T")[0];
  XLSX.writeFile(workbook, `Penerima_Jasra_Luar_Anggota_PPS_${today}.xlsx`);
  return true;
}

/**
 * Deduplicate members list by Citizen ID (icNumber) or Full Name.
 * If multiple documents exist with the same cleaned CID or name,
 * keeps the one with the earliest createdAt or most complete data,
 * preventing UI duplication across all components.
 */
export function deduplicateMembersList(list = []) {
  if (!Array.isArray(list) || list.length <= 1) return list || [];

  const seenCids = new Map();
  const seenNames = new Map();
  const deduplicated = [];

  for (const m of list) {
    if (!m) continue;
    const cleanCid = String(m.icNumber || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
    const cleanName = String(m.fullName || "").trim().toUpperCase().replace(/\s+/g, " ");

    let isDuplicate = false;

    // 1. Check by Citizen ID first (primary unique key)
    if (cleanCid && cleanCid.length >= 3) {
      if (seenCids.has(cleanCid)) {
        isDuplicate = true;
      } else {
        seenCids.set(cleanCid, m);
      }
    }

    // 2. Check by Full Name if not already flagged as duplicate
    if (!isDuplicate && cleanName && cleanName.length >= 3) {
      if (seenNames.has(cleanName)) {
        isDuplicate = true;
      } else {
        seenNames.set(cleanName, m);
      }
    }

    if (!isDuplicate) {
      deduplicated.push(m);
    }
  }

  return deduplicated;
}

/**
 * Fetch all members from cloud database (deduplicated)
 */
export async function loadMembersCloud() {
  try {
    const colRef = collection(getMemberDb(), ...MEMBERS_COL_PATH);
    const snap = await getDocs(colRef);
    const list = [];
    snap.forEach((d) => {
      if (d.id !== "_meta") {
        list.push({ id: d.id, ...d.data() });
      }
    });
    list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return deduplicateMembersList(list);
  } catch (err) {
    console.error("Error loading members:", err);
    return [];
  }
}

/**
 * Real-time listener for member database (deduplicated)
 */
export function subscribeMembersCloud(onUpdate, onError) {
  const colRef = collection(getMemberDb(), ...MEMBERS_COL_PATH);
  return onSnapshot(
    colRef,
    (snap) => {
      const list = [];
      snap.forEach((d) => {
        if (d.id !== "_meta") {
          list.push({ id: d.id, ...d.data() });
        }
      });
      list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      onUpdate(deduplicateMembersList(list));
    },
    (err) => {
      console.warn("Firestore member sync notice:", err);
      if (onError) onError(err);
    }
  );
}

/**
 * Submit new member registration to cloud with duplicate prevention
 * Rejects registration if citizen ID, phone, or full name is already registered,
 * or if citizen was previously dismissed.
 */
export async function submitMemberCloud(data) {
  if (!data) throw new Error("Data pendaftaran tidak boleh kosong.");

  const cleanCid = String(data.icNumber || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
  const cleanName = String(data.fullName || "").trim().toUpperCase().replace(/\s+/g, " ");
  const cleanPhone = String(data.phone || "").trim().replace(/[^0-9]/g, "");

  if (!cleanCid) {
    throw new Error("Citizen ID (No KTP IC) wajib diisi.");
  }
  if (!cleanName) {
    throw new Error("Nama Lengkap IC wajib diisi.");
  }

  // 1. Check dismissed members first (cannot re-register if dismissed)
  try {
    const dismissedCol = collection(getMemberDb(), ...DISMISSED_MEMBERS_COL_PATH);
    const dismissedSnap = await getDocs(dismissedCol);
    for (const d of dismissedSnap.docs) {
      if (d.id === "_meta") continue;
      const item = d.data();
      const disCid = String(item.icNumber || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
      const disName = String(item.fullName || "").trim().toUpperCase().replace(/\s+/g, " ");
      if ((cleanCid && disCid === cleanCid) || (cleanName && disName === cleanName)) {
        const err = new Error(
          `Pendaftaran Ditolak: Warga ini tercatat dalam Riwayat Anggota Dikeluarkan (${item.dismissedAtFormatted || item.regDate || "-"}). Silakan hubungi pengurus LSM PPS untuk proses pemulihan keanggotaan.`
        );
        err.code = "ALREADY_DISMISSED";
        err.dismissedItem = item;
        throw err;
      }
    }
  } catch (checkErr) {
    if (checkErr.code === "ALREADY_DISMISSED") throw checkErr;
    console.warn("Notice checking dismissed members:", checkErr);
  }

  // 2. Check existing members directly from raw cloud collection to prevent race conditions
  const colRef = collection(getMemberDb(), ...MEMBERS_COL_PATH);
  const snap = await getDocs(colRef);
  let matchedMember = null;
  let matchReason = "";

  snap.forEach((d) => {
    if (d.id === "_meta" || matchedMember) return;
    const m = d.data();
    const existingCid = String(m.icNumber || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
    const existingName = String(m.fullName || "").trim().toUpperCase().replace(/\s+/g, " ");
    const existingPhone = String(m.phone || "").trim().replace(/[^0-9]/g, "");

    if (cleanCid && existingCid === cleanCid) {
      matchedMember = { id: d.id, ...m };
      matchReason = `Citizen ID (${cleanCid}) sudah terdaftar atas nama "${m.fullName || "Warga"}"`;
    } else if (cleanName && existingName === cleanName) {
      matchedMember = { id: d.id, ...m };
      matchReason = `Nama warga "${cleanName}" sudah terdaftar sebagai Anggota Resmi (CID: ${m.icNumber || "-"})`;
    } else if (cleanPhone && cleanPhone.length >= 6 && existingPhone && existingPhone === cleanPhone) {
      matchedMember = { id: d.id, ...m };
      matchReason = `Nomor telepon/WA (${cleanPhone}) sudah digunakan oleh anggota "${m.fullName || "Warga"}"`;
    }
  });

  if (matchedMember) {
    const err = new Error(`Pendaftaran Ditolak: ${matchReason}. Setiap warga hanya diperbolehkan mendaftar 1 kali.`);
    err.code = "ALREADY_REGISTERED";
    err.existingMember = matchedMember;
    throw err;
  }

  const newDocId = "MEMBER_" + Date.now() + "_" + Math.random().toString(36).substring(2, 6);
  const now = new Date();
  const payload = {
    fullName: (data.fullName || "").trim().toUpperCase(),
    icNumber: (data.icNumber || "").trim().toUpperCase(),
    dob: (data.dob || "").trim(),
    phone: (data.phone || "").trim(),
    discordTag: (data.discordTag || "").trim(),
    profilePhoto: data.profilePhoto || "",
    icPhoto: data.icPhoto || "",
    statusPhoto: data.statusPhoto || "",
    statusTime: (data.statusTime || "").trim(),
    statusJob: (data.statusJob || "").trim(),
    statusGang: (data.statusGang || "").trim(),
    status: "PENDING_VERIFIKASI",
    verifiedAt: null,
    verifiedBy: null,
    rejectedAt: null,
    rejectedReason: null,
    createdAt: Date.now(),
    regDate: now.toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }),
    submittedAt: now.toISOString(),
  };

  const docRef = doc(getMemberDb(), ...MEMBERS_COL_PATH, newDocId);
  await setDoc(docRef, payload);
  return { id: newDocId, ...payload };
}

/**
 * Approve a pending member registration (Official Member)
 */
export async function approveMemberCloud(memberId, adminName = "Admin") {
  if (!memberId) throw new Error("ID anggota wajib disertakan.");
  const docRef = doc(getMemberDb(), ...MEMBERS_COL_PATH, memberId);
  const updatePayload = {
    status: "APPROVED",
    verifiedAt: Date.now(),
    verifiedBy: adminName,
    rejectedAt: null,
    rejectedReason: null,
  };
  await updateDoc(docRef, updatePayload);
  return { id: memberId, ...updatePayload };
}

/**
 * Reject a member registration
 */
export async function rejectMemberCloud(memberId, reason = "", adminName = "Admin") {
  if (!memberId) throw new Error("ID anggota wajib disertakan.");
  const docRef = doc(getMemberDb(), ...MEMBERS_COL_PATH, memberId);
  const updatePayload = {
    status: "REJECTED",
    rejectedAt: Date.now(),
    rejectedReason: reason.trim() || "Berkas pendaftaran belum memenuhi syarat",
    rejectedBy: adminName,
  };
  await updateDoc(docRef, updatePayload);
  return { id: memberId, ...updatePayload };
}

/**
 * Revert a member back to pending verification
 */
export async function revertMemberToPendingCloud(memberId, _adminName = "Admin") {
  if (!memberId) throw new Error("ID anggota wajib disertakan.");
  const docRef = doc(getMemberDb(), ...MEMBERS_COL_PATH, memberId);
  const updatePayload = {
    status: "PENDING_VERIFIKASI",
    verifiedAt: null,
    verifiedBy: null,
    rejectedAt: null,
    rejectedReason: null,
  };
  await updateDoc(docRef, updatePayload);
  return { id: memberId, ...updatePayload };
}

/**
 * Status helper checks for member records
 */
export function isMemberPendingVerification(member) {
  return member?.status === "PENDING_VERIFIKASI";
}

export function isMemberApproved(member) {
  if (!member) return false;
  return !member.status || member.status === "APPROVED" || member.status === "RESMI";
}

export function isMemberRejected(member) {
  return member?.status === "REJECTED";
}

/**
 * Detect duplicates across raw Firestore member documents
 */
export async function findDuplicateMembersInDb() {
  try {
    const colRef = collection(getMemberDb(), ...MEMBERS_COL_PATH);
    const snap = await getDocs(colRef);
    const rawList = [];
    snap.forEach((d) => {
      if (d.id !== "_meta") rawList.push({ id: d.id, ...d.data() });
    });

    const groupsByCid = new Map();
    for (const m of rawList) {
      const cleanCid = String(m.icNumber || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
      if (!cleanCid) continue;
      if (!groupsByCid.has(cleanCid)) groupsByCid.set(cleanCid, []);
      groupsByCid.get(cleanCid).push(m);
    }

    const duplicates = [];
    for (const [cid, members] of groupsByCid.entries()) {
      if (members.length > 1) {
        duplicates.push({ cid, members });
      }
    }
    return duplicates;
  } catch (err) {
    console.error("Gagal memeriksa duplikat di database:", err);
    return [];
  }
}

/**
 * Clean up redundant duplicate member documents in Firestore
 * Keeps the oldest/primary record and removes the redundant duplicates.
 */
export async function cleanupDuplicateMembersCloud() {
  const duplicates = await findDuplicateMembersInDb();
  let deletedCount = 0;

  for (const group of duplicates) {
    // Sort by createdAt ascending (keep oldest original record)
    const sorted = [...group.members].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    for (let i = 1; i < sorted.length; i++) {
      const docToDelete = sorted[i];
      await deleteDoc(doc(getMemberDb(), ...MEMBERS_COL_PATH, docToDelete.id));
      deletedCount++;
    }
  }

  return { duplicatesFound: duplicates.length, deletedCount };
}

/**
 * Delete a member record from cloud
 */
export async function deleteMemberCloud(id) {
  const db = getMemberDb();
  const docRef = doc(db, ...MEMBERS_COL_PATH, id);
  await deleteDoc(docRef);

  // Bersihkan dokumen log keaktifan SC yang terkait agar tidak menjadi data yatim (orphan)
  try {
    const logsColRef = collection(db, ...MEMBER_ACTIVITY_LOGS_COL_PATH);
    const logsQuery = query(logsColRef, where("memberId", "==", id));
    const logsSnap = await getDocs(logsQuery);
    if (!logsSnap.empty) {
      await Promise.allSettled(logsSnap.docs.map((logDoc) => deleteDoc(logDoc.ref)));
    }
  } catch (err) {
    console.warn("Gagal membersihkan log aktivitas SC anggota yang dihapus:", err);
  }

  return true;
}

/**
 * Format helper tanggal & jam Indonesia (contoh: 14 Nov 2026 • 10:15 WIB)
 */
export function formatDismissedDateTime(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (isNaN(d.getTime())) return "-";

  const datePart = d.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  const hours = String(d.getHours()).padStart(2, "0");
  const minutes = String(d.getMinutes()).padStart(2, "0");

  return `${datePart} • ${hours}:${minutes} WIB`;
}

/**
 * Fetch all dismissed members from cloud database
 */
export async function loadDismissedMembersCloud() {
  try {
    const colRef = collection(getMemberDb(), ...DISMISSED_MEMBERS_COL_PATH);
    const snap = await getDocs(colRef);
    const list = [];
    snap.forEach((d) => {
      if (d.id !== "_meta") {
        list.push({ id: d.id, ...d.data() });
      }
    });
    list.sort((a, b) => (b.dismissedAt || b.createdAt || 0) - (a.dismissedAt || a.createdAt || 0));
    try {
      localStorage.setItem(DISMISSED_MEMBERS_STORAGE_KEY, JSON.stringify(list));
    } catch {}
    return list;
  } catch (err) {
    console.warn("Gagal memuat arsip anggota dikeluarkan:", err);
    try {
      const cached = localStorage.getItem(DISMISSED_MEMBERS_STORAGE_KEY);
      if (cached) return JSON.parse(cached);
    } catch {}
    return [];
  }
}

/**
 * Real-time listener for dismissed members database
 */
export function subscribeDismissedMembersCloud(onUpdate, onError) {
  try {
    const colRef = collection(getMemberDb(), ...DISMISSED_MEMBERS_COL_PATH);
    return onSnapshot(
      colRef,
      (snap) => {
        const list = [];
        snap.forEach((d) => {
          if (d.id !== "_meta") {
            list.push({ id: d.id, ...d.data() });
          }
        });
        list.sort((a, b) => (b.dismissedAt || b.createdAt || 0) - (a.dismissedAt || a.createdAt || 0));
        try {
          localStorage.setItem(DISMISSED_MEMBERS_STORAGE_KEY, JSON.stringify(list));
        } catch {}
        if (typeof onUpdate === "function") onUpdate(list);
      },
      (err) => {
        console.warn("Notice listener dismissed members:", err);
        try {
          const cached = localStorage.getItem(DISMISSED_MEMBERS_STORAGE_KEY);
          if (cached && typeof onUpdate === "function") {
            onUpdate(JSON.parse(cached));
          }
        } catch {}
        if (typeof onError === "function") onError(err);
      }
    );
  } catch (err) {
    console.error("Gagal inisialisasi listener dismissed members:", err);
    return () => {};
  }
}

/**
 * Dismiss a member: Archive to dismissed_members collection & remove from active members
 */
export async function dismissMemberCloud(memberOrPayload, options = {}) {
  let memberId = "";
  let memberData = {};
  let reason = "";
  let dismissedBy = "";

  if (memberOrPayload && typeof memberOrPayload === "object") {
    if (memberOrPayload.memberId) {
      memberId = memberOrPayload.memberId;
      memberData = memberOrPayload.memberData || memberOrPayload;
      reason = memberOrPayload.reason || options.reason || "";
      dismissedBy = memberOrPayload.dismissedBy || options.dismissedBy || "";
    } else {
      memberData = memberOrPayload;
      memberId = memberOrPayload.id;
      reason = options.reason || "";
      dismissedBy = options.dismissedBy || "";
    }
  }

  if (!memberId) throw new Error("ID anggota tidak valid.");
  const now = new Date();
  const dismissedPayload = {
    ...memberData,
    id: memberId,
    status: "DISMISSED",
    dismissedAt: now.getTime(),
    dismissedDateFormatted: formatDismissedDateTime(now),
    dismissedReason: String(reason || "").trim() || "Keputusan Pengurus LSM PPS",
    dismissedBy: String(dismissedBy || "").trim() || "Pengurus LSM PPS",
  };

  // 1. Simpan di koleksi arsip anggota dikeluarkan
  const dismissedDocRef = doc(getMemberDb(), ...DISMISSED_MEMBERS_COL_PATH, memberId);
  await setDoc(dismissedDocRef, dismissedPayload);

  // 2. Hapus dari koleksi anggota aktif
  const activeDocRef = doc(getMemberDb(), ...MEMBERS_COL_PATH, memberId);
  await deleteDoc(activeDocRef);

  return dismissedPayload;
}

/**
 * Restore a dismissed member back to active members
 */
export async function restoreMemberCloud(dismissedMember) {
  if (!dismissedMember || !dismissedMember.id) throw new Error("Data anggota tidak valid.");

  const {
    dismissedAt: _dAt,
    dismissedDateFormatted: _dDate,
    dismissedReason: _dReason,
    dismissedBy: _dBy,
    ...restoredPayload
  } = dismissedMember;

  const finalPayload = {
    ...restoredPayload,
    status: "ACTIVE",
    restoredAt: Date.now(),
  };

  // 1. Kembalikan ke koleksi anggota aktif
  const activeDocRef = doc(getMemberDb(), ...MEMBERS_COL_PATH, dismissedMember.id);
  await setDoc(activeDocRef, finalPayload);

  // 2. Hapus dari koleksi anggota dikeluarkan
  const dismissedDocRef = doc(getMemberDb(), ...DISMISSED_MEMBERS_COL_PATH, dismissedMember.id);
  await deleteDoc(dismissedDocRef);

  return finalPayload;
}

/**
 * Delete a dismissed member permanently from archive
 */
export async function deleteDismissedMemberPermanentlyCloud(id) {
  if (!id) return;
  const docRef = doc(getMemberDb(), ...DISMISSED_MEMBERS_COL_PATH, id);
  await deleteDoc(docRef);
  return true;
}

/**
 * Export dismissed members archive to Excel (.xlsx)
 */
export async function exportDismissedMembersToExcel(list = []) {
  if (!Array.isArray(list) || list.length === 0) return false;
  const XLSX = await import("xlsx");

  const rows = list.map((item, index) => ({
    No: index + 1,
    "ID ANGGOTA": item.id,
    "NAMA LENGKAP (IC)": item.fullName || "-",
    "CITIZEN ID / NO KTP": item.icNumber || item.citizenId || "-",
    "NO TELEPON": item.phone || "-",
    "DISCORD TAG": item.discordTag || "-",
    "TANGGAL & JAM DIKELUARKAN": item.dismissedDateFormatted || (item.dismissedAt ? formatDismissedDateTime(item.dismissedAt) : "-"),
    "ALASAN PENGELUARAN": item.dismissedReason || "-",
    "DICATAT OLEH (PENGURUS)": item.dismissedBy || "Pengurus LSM PPS",
    "TANGGAL AWAL TERDAFTAR": item.regDate || "-",
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows);
  worksheet["!cols"] = [
    { wch: 6 },
    { wch: 22 },
    { wch: 26 },
    { wch: 20 },
    { wch: 18 },
    { wch: 20 },
    { wch: 28 },
    { wch: 35 },
    { wch: 24 },
    { wch: 20 },
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Arsip Anggota Dikeluarkan");
  const today = new Date().toISOString().split("T")[0];
  XLSX.writeFile(workbook, `Arsip_Anggota_Dikeluarkan_PPS_${today}.xlsx`);
  return true;
}

/**
 * Date / Period Helpers for Automatic Reset System
 * - Kas (Uang Kas & Jasra): Reset Otomatis Tiap Pergantian Bulan (1x sebulan)
 * - Voucher (10 Treatment & 10 Pingsan): Reset Otomatis Tiap Hari Senin 00:00 (1x seminggu)
 */
export function getCurrentMonthKey(d = new Date()) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`; // e.g. "2026-10"
}

export function getCurrentMonthLabel(d = new Date()) {
  return d.toLocaleDateString("id-ID", { month: "long", year: "numeric" }); // e.g. "Oktober 2026"
}

export function getCurrentWeekKey(d = new Date()) {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((date - yearStart) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`; // e.g. "2026-W44"
}

export function getCurrentWeekLabel(d = new Date()) {
  const current = new Date(d);
  const day = current.getDay();
  const diffToMonday = current.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(current.setDate(diffToMonday));
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);

  const monStr = monday.toLocaleDateString("id-ID", { day: "numeric", month: "short" });
  const sunStr = sunday.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
  return `${monStr} - ${sunStr}`; // e.g. "26 Okt - 1 Nov 2026"
}

/**
 * Subscription Constants & Durations
 * - Kas (Uang Kas & Jasra): Langganan 30 Hari per pembayaran ($4.000)
 * - Voucher (10 Treatment & 10 Pingsan): Masa Aktif Kuota 7 Hari per klaim
 */
export const KAS_SUBSCRIPTION_DAYS = 30;
export const VOUCHER_SUBSCRIPTION_DAYS = 7;

/**
 * Format helper tanggal Indonesia
 */
function formatDateId(dateInput) {
  if (!dateInput) return "-";
  const d = typeof dateInput === "number" ? new Date(dateInput) : new Date(dateInput);
  if (isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/**
 * Cek dan hitung status Subscription Kas Anggota (30 Hari)
 * Mendukung backward compatibility dengan data lama (kasPaid boolean / kasPeriod)
 */
export function getMemberKasSubscription(member, now = new Date()) {
  const nowMs = typeof now === "number" ? now : now.getTime();
  if (!member) {
    return {
      isActive: false,
      isExpiringSoon: false,
      isExpired: false,
      status: "INACTIVE",
      daysRemaining: 0,
      expiresAt: null,
      expiresAtFormatted: "-",
      startedAt: null,
      startedAtFormatted: "-",
      label: "Belum Bayar",
    };
  }

  // Cari timestamp kadaluarsa (kasExpiresAt)
  let expiresAt = member.kasExpiresAt || null;
  let startedAt = member.kasSubscribedAt || member.kasPaidAt || null;

  // Backward compatibility: Jika data lama hanya punya kasPaid: true
  if (member.kasPaid && !expiresAt) {
    if (member.lastUpdatedStatusAt) {
      expiresAt = Number(member.lastUpdatedStatusAt) + KAS_SUBSCRIPTION_DAYS * 86400000;
      startedAt = Number(member.lastUpdatedStatusAt);
    } else if (member.kasPeriod) {
      // Jika periode sesuai bulan ini, berikan sisa sampai akhir bulan
      const cur = new Date(nowMs);
      const endOfMonth = new Date(cur.getFullYear(), cur.getMonth() + 1, 0, 23, 59, 59).getTime();
      expiresAt = endOfMonth;
      startedAt = new Date(cur.getFullYear(), cur.getMonth(), 1).getTime();
    }
  }

  if (!expiresAt || !member.kasPaid) {
    return {
      isActive: false,
      isExpiringSoon: false,
      isExpired: Boolean(expiresAt && nowMs >= expiresAt),
      status: expiresAt && nowMs >= expiresAt ? "EXPIRED" : "INACTIVE",
      daysRemaining: 0,
      expiresAt: expiresAt || null,
      expiresAtFormatted: formatDateId(expiresAt),
      startedAt: startedAt || null,
      startedAtFormatted: formatDateId(startedAt),
      label: "Belum Bayar",
    };
  }

  const diffMs = expiresAt - nowMs;
  const diffDays = Math.ceil(diffMs / 86400000);

  if (diffMs > 0) {
    const isExpiringSoon = diffDays <= 3;
    return {
      isActive: true,
      isExpiringSoon,
      isExpired: false,
      status: "ACTIVE",
      daysRemaining: diffDays,
      expiresAt,
      expiresAtFormatted: formatDateId(expiresAt),
      startedAt: startedAt || null,
      startedAtFormatted: formatDateId(startedAt),
      label: `Sudah Bayar (${diffDays} hari lagi)`,
    };
  }

  const daysAgo = Math.max(0, Math.floor(Math.abs(diffMs) / 86400000));
  return {
    isActive: false,
    isExpiringSoon: false,
    isExpired: true,
    status: "EXPIRED",
    daysRemaining: 0,
    daysAgo,
    expiresAt,
    expiresAtFormatted: formatDateId(expiresAt),
    startedAt: startedAt || null,
    startedAtFormatted: formatDateId(startedAt),
    label: "Belum Bayar",
  };
}

/**
 * Cek dan hitung status Kuota/Langganan Voucher Tritmen & Pingsan Anggota (7 Hari)
 * Jika activeBatch diberikan, status voucher terikat pada gelombang aktif tersebut.
 */
export function getMemberVoucherSubscription(member, now = new Date(), activeBatch = null) {
  const nowMs = typeof now === "number" ? now : now.getTime();
  if (!member) {
    return {
      isActive: false,
      isExpired: false,
      status: "UNCLAIMED",
      daysRemaining: 0,
      hoursRemaining: 0,
      expiresAt: null,
      expiresAtFormatted: "-",
      claimedAt: null,
      claimedAtFormatted: "-",
      label: "Belum Klaim",
      detail: null,
    };
  }

  let expiresAt = member.voucherExpiresAt || null;
  let claimedAt = member.voucherClaimedAt || null;

  // Backward compatibility
  if (member.voucherJasraReceived && !expiresAt) {
    if (member.lastUpdatedStatusAt) {
      expiresAt = Number(member.lastUpdatedStatusAt) + VOUCHER_SUBSCRIPTION_DAYS * 86400000;
      claimedAt = Number(member.lastUpdatedStatusAt);
    }
  }

  // Batas kedaluwarsa khusus Batch 1 legacy (Senin 02 Nov - Senin 09 Nov 2026 08:00 WIB)
  const LEGACY_BATCH_1_EXPIRY = 1794186000000;
  const isLegacyBatch1Claim =
    !member.voucherBatchId || member.voucherBatchId === "BATCH_PEMERINTAH_20261102";

  if (member.voucherJasraReceived && isLegacyBatch1Claim) {
    if (!expiresAt || expiresAt > LEGACY_BATCH_1_EXPIRY) {
      expiresAt = LEGACY_BATCH_1_EXPIRY;
    }
  }

  // Jika memeriksa terhadap activeBatch terbaru, klaim dari batch sebelumnya otomatis siap ambil ulang
  const claimedInOtherBatch = Boolean(
    activeBatch?.id &&
      ((member.voucherBatchId && member.voucherBatchId !== activeBatch.id) ||
        (!member.voucherBatchId &&
          activeBatch.receivedAt &&
          (!claimedAt || claimedAt < Number(activeBatch.receivedAt))))
  );

  if (!expiresAt || !member.voucherJasraReceived || claimedInOtherBatch) {
    const wasClaimedBefore = Boolean(expiresAt || member.voucherJasraDate);
    return {
      isActive: false,
      isExpired: wasClaimedBefore,
      status: wasClaimedBefore ? "READY_TO_CLAIM" : "UNCLAIMED",
      daysRemaining: 0,
      hoursRemaining: 0,
      expiresAt: expiresAt || null,
      expiresAtFormatted: formatDateId(expiresAt),
      claimedAt: claimedAt || null,
      claimedAtFormatted: formatDateId(claimedAt),
      label: wasClaimedBefore ? "Siap Diambil" : "Belum Diambil",
      detail: member.voucherJasraDetail || null,
    };
  }

  const diffMs = expiresAt - nowMs;
  if (diffMs > 0) {
    const diffHours = Math.ceil(diffMs / 3600000);
    const diffDays = Math.ceil(diffMs / 86400000);
    return {
      isActive: true,
      isExpired: false,
      status: "ACTIVE",
      daysRemaining: diffDays,
      hoursRemaining: diffHours,
      expiresAt,
      expiresAtFormatted: formatDateId(expiresAt),
      claimedAt: claimedAt || null,
      claimedAtFormatted: formatDateId(claimedAt),
      label: diffDays > 1 ? `Aktif (${diffDays} hari lagi)` : `Aktif (${diffHours} jam lagi)`,
      detail: member.voucherJasraDetail || { treatment: 10, pingsan: 10 },
    };
  }

  return {
    isActive: false,
    isExpired: true,
    status: "READY_TO_CLAIM",
    daysRemaining: 0,
    hoursRemaining: 0,
    expiresAt,
    expiresAtFormatted: formatDateId(expiresAt),
    claimedAt: claimedAt || null,
    claimedAtFormatted: formatDateId(claimedAt),
    label: "Siap Diambil",
    detail: member.voucherJasraDetail || null,
  };
}

/**
 * Cek apakah kas anggota aktif (berlangganan & belum kadaluarsa)
 */
export function isMemberKasPaidCurrentMonth(member, targetMonthKey = getCurrentMonthKey()) {
  const sub = getMemberKasSubscription(member);
  return sub.isActive;
}

/**
 * Cek apakah voucher anggota aktif (kuota minggu ini masih berlaku)
 */
export function isMemberVoucherReceivedCurrentWeek(member, targetWeekKey = getCurrentWeekKey()) {
  const sub = getMemberVoucherSubscription(member);
  return sub.isActive;
}

/**
 * Update member identity details (Nama IC, No KTP/CID, No HP, Foto Profil, Foto KTP)
 * Preserves original registration date, kas status, and Jasra voucher history.
 */
export async function updateMemberProfileCloud(id, details = {}) {
  if (!id) throw new Error("ID anggota tidak valid.");
  try {
    const docRef = doc(getMemberDb(), ...MEMBERS_COL_PATH, id);
    const payload = {
      ...details,
      updatedAt: Date.now(),
    };
    await setDoc(docRef, payload, { merge: true });
    return { id, ...payload };
  } catch (err) {
    console.error("Gagal memperbarui data identitas anggota:", err);
    throw err;
  }
}

/**
 * Update member Kas (4k) and Voucher Jasra status (Admin Only)
 */
export async function updateMemberKasAndVoucherCloud(id, updateData) {
  try {
    const docRef = doc(getMemberDb(), ...MEMBERS_COL_PATH, id);
    const payload = {
      ...updateData,
      lastUpdatedStatusAt: Date.now(),
    };
    await setDoc(docRef, payload, { merge: true });
    return { id, ...payload };
  } catch (err) {
    console.error("Gagal mengupdate status kas/voucher anggota:", err);
    throw err;
  }
}

/**
 * Parse tanggal mulai custom (timestamp atau YYYY-MM-DD) ke epoch ms siang hari lokal
 */
function parseKasStartTimestamp(val) {
  if (!val) return null;
  if (typeof val === "number" && !isNaN(val)) return val;
  if (typeof val === "string") {
    const isoMatch = val.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (isoMatch) {
      return new Date(
        Number(isoMatch[1]),
        Number(isoMatch[2]) - 1,
        Number(isoMatch[3]),
        12,
        0,
        0
      ).getTime();
    }
    const parsed = new Date(val).getTime();
    if (!isNaN(parsed)) return parsed;
  }
  return null;
}

/**
 * Berlangganan / Perpanjang Kas Anggota (+30 Hari atau Custom Durasi Hasil Konversi Nominal)
 * Jika anggota masih aktif, durasi ditambahkan dari tanggal kadaluarsa saat ini
 * Jika sudah expired / belum aktif, aktif dari hari ini (atau customStartDate jika disinkronkan dari data lama)
 */
export async function renewMemberKasSubscriptionCloud(
  member,
  additionalDays = KAS_SUBSCRIPTION_DAYS,
  options = {}
) {
  const now = Date.now();
  const customStartMs = parseKasStartTimestamp(options.customStartDate);
  const currentSub = getMemberKasSubscription(member);
  const daysNum = Math.max(1, Number(additionalDays) || KAS_SUBSCRIPTION_DAYS);

  let effectiveStart = now;
  let newExpiresAt = now + daysNum * 86400000;

  if (customStartMs) {
    effectiveStart = customStartMs;
    newExpiresAt = customStartMs + daysNum * 86400000;
  } else if (currentSub.isActive && currentSub.expiresAt && currentSub.expiresAt > now) {
    effectiveStart = currentSub.startedAt || now;
    newExpiresAt = currentSub.expiresAt + daysNum * 86400000;
  }

  const amountPaid = typeof options.amount === "number" ? options.amount : 4000;
  const customMonthlyRate = options.customMonthlyRate || null;
  const allocationMode = options.allocationMode || "CONVERT_DURATION";

  const payload = {
    kasPaid: true,
    kasSubscribedAt: effectiveStart,
    kasExpiresAt: newExpiresAt,
    kasPaidDate: formatDateId(effectiveStart),
    kasPeriodLabel: `${formatDateId(effectiveStart)} - ${formatDateId(newExpiresAt)}`,
    kasAmount: amountPaid,
    kasCustomMonthlyRate: customMonthlyRate,
    kasAllocationMode: allocationMode,
  };

  return await updateMemberKasAndVoucherCloud(member.id, payload);
}

/**
 * Batalkan / Nonaktifkan Langganan Kas Anggota
 */
export async function cancelMemberKasSubscriptionCloud(memberId) {
  const payload = {
    kasPaid: false,
    kasExpiresAt: null,
    kasSubscribedAt: null,
    kasPaidDate: null,
    kasPeriodLabel: null,
    kasAmount: 0,
  };
  return await updateMemberKasAndVoucherCloud(memberId, payload);
}

/**
 * Klaim / Aktifkan Voucher Mingguan Anggota (Sinkron dengan Batas Batch Pemerintah aktif)
 */
export async function claimMemberVoucherSubscriptionCloud(
  member,
  durationDays = VOUCHER_SUBSCRIPTION_DAYS,
  activeBatch = null
) {
  const now = Date.now();
  const batchExpiry = activeBatch?.expiresAt ? Number(activeBatch.expiresAt) : 0;
  const newExpiresAt = batchExpiry > now ? batchExpiry : now + durationDays * 86400000;

  const payload = {
    voucherJasraReceived: true,
    voucherClaimedAt: now,
    voucherExpiresAt: newExpiresAt,
    voucherBatchId: activeBatch?.id || null,
    voucherJasraDate: formatDateId(now),
    voucherPeriodLabel: `${formatDateId(now)} - ${formatDateId(newExpiresAt)}`,
    voucherJasraDetail: { treatment: 10, pingsan: 10 },
  };

  return await updateMemberKasAndVoucherCloud(member.id, payload);
}

/**
 * Batalkan / Reset Voucher Mingguan Anggota
 */
export async function cancelMemberVoucherSubscriptionCloud(memberId) {
  const payload = {
    voucherJasraReceived: false,
    voucherExpiresAt: null,
    voucherClaimedAt: null,
    voucherJasraDate: null,
    voucherPeriodLabel: null,
    voucherJasraDetail: null,
  };
  return await updateMemberKasAndVoucherCloud(memberId, payload);
}

/**
 * Batch Reset: Reset status kas semua anggota (Admin Manual Action)
 */
export async function resetAllMembersKasCloud(membersList = []) {
  const activePaid = membersList.filter((m) => m.kasPaid || m.kasExpiresAt);
  if (activePaid.length === 0) return true;

  const tasks = activePaid.map((m) =>
    updateMemberKasAndVoucherCloud(m.id, {
      kasPaid: false,
      kasExpiresAt: null,
      kasSubscribedAt: null,
      kasPeriod: null,
      kasPaidDate: null,
      kasPeriodLabel: null,
      kasAmount: 0,
    })
  );
  await Promise.all(tasks);
  return true;
}

/**
 * Batch Reset: Reset status voucher semua anggota (Admin Manual Action)
 */
export async function resetAllMembersVouchersCloud(membersList = []) {
  const activeVouchers = membersList.filter((m) => m.voucherJasraReceived || m.voucherExpiresAt);
  if (activeVouchers.length === 0) return true;

  const tasks = activeVouchers.map((m) =>
    updateMemberKasAndVoucherCloud(m.id, {
      voucherJasraReceived: false,
      voucherExpiresAt: null,
      voucherClaimedAt: null,
      voucherPeriod: null,
      voucherJasraDate: null,
      voucherPeriodLabel: null,
      voucherJasraDetail: null,
    })
  );
  await Promise.all(tasks);
  return true;
}

/**
 * Export members to formatted Excel (.xlsx) file
 */
export async function exportMembersToExcel(members) {
  if (!members || members.length === 0) return false;
  const XLSX = await import("xlsx");

  const excelRows = members.map((m, index) => {
    const kasSub = getMemberKasSubscription(m);
    const voucherSub = getMemberVoucherSubscription(m);
    return {
      No: index + 1,
      "ID Anggota": m.id,
      "NAMA IC": m.fullName || "-",
      "NO KTP IC": m.icNumber || "-",
      "DATE OF BIRTH (DOB)": m.dob || "-",
      "NO TLP/WA IC": m.phone || "-",
      "DISCORD (OOC)": m.discordTag || "-",
      "Status Kas ($4.000)": kasSub.isActive
        ? `SUDAH BAYAR (Sisa ${kasSub.daysRemaining} Hari)`
        : "BELUM BAYAR",
      "Tgl Bayar Kas": kasSub.startedAtFormatted || m.kasPaidDate || "-",
      "Aktif s/d": kasSub.expiresAtFormatted || "-",
      "Status Voucher": voucherSub.isActive
        ? `AKTIF (Sisa ${voucherSub.daysRemaining} Hari)`
        : "SIAP DIAMBIL",
      "Tgl Ambil Voucher": voucherSub.claimedAtFormatted || m.voucherJasraDate || "-",
      "Berlaku s/d": voucherSub.expiresAtFormatted || "-",
      "Tanggal Terdaftar": m.regDate || "-",
    };
  });

  const worksheet = XLSX.utils.json_to_sheet(excelRows);
  worksheet["!cols"] = [
    { wch: 5 },
    { wch: 22 },
    { wch: 26 },
    { wch: 18 },
    { wch: 16 },
    { wch: 18 },
    { wch: 18 },
    { wch: 26 },
    { wch: 16 },
    { wch: 16 },
    { wch: 26 },
    { wch: 16 },
    { wch: 16 },
    { wch: 18 },
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Data Anggota PPS");

  const today = new Date().toISOString().split("T")[0];
  XLSX.writeFile(workbook, `Data_Anggota_LSM_PPS_${today}.xlsx`);
  return true;
}

// Convert Base64 Data URL to Uint8Array for ZIP generation
function base64ToUint8Array(base64) {
  if (!base64 || !base64.includes(",")) return null;
  try {
    const base64Data = base64.split(",")[1];
    const binaryString = window.atob(base64Data);
    const len = binaryString.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    return bytes;
  } catch (e) {
    console.error("Gagal mengonversi gambar:", e);
    return null;
  }
}

/**
 * Export full backup ZIP containing Excel and all profile & KTP photos
 */
export async function exportMembersToZip(members) {
  if (!members || members.length === 0) return false;

  const [{ default: JSZip }, XLSX] = await Promise.all([import("jszip"), import("xlsx")]);
  const zip = new JSZip();
  const folderProfil = zip.folder("Foto_Profil_Anggota");
  const folderIC = zip.folder("Foto_KTP_IC");

  // 1. Generate Excel inside ZIP
  const excelRows = members.map((m, index) => {
    const kasSub = getMemberKasSubscription(m);
    const voucherSub = getMemberVoucherSubscription(m);
    return {
      No: index + 1,
      "ID Anggota": m.id,
      "NAMA IC": m.fullName || "-",
      "NO KTP IC": m.icNumber || "-",
      "DATE OF BIRTH (DOB)": m.dob || "-",
      "NO TLP/WA IC": m.phone || "-",
      "DISCORD (OOC)": m.discordTag || "-",
      "Status Kas ($4.000)": kasSub.isActive
        ? `SUDAH BAYAR (Sisa ${kasSub.daysRemaining} Hari)`
        : "BELUM BAYAR",
      "Tgl Bayar Kas": kasSub.startedAtFormatted || m.kasPaidDate || "-",
      "Aktif s/d": kasSub.expiresAtFormatted || "-",
      "Status Voucher": voucherSub.isActive
        ? `AKTIF (Sisa ${voucherSub.daysRemaining} Hari)`
        : "SIAP DIAMBIL",
      "Tgl Ambil Voucher": voucherSub.claimedAtFormatted || m.voucherJasraDate || "-",
      "Berlaku s/d": voucherSub.expiresAtFormatted || "-",
      "Tanggal Terdaftar": m.regDate || "-",
    };
  });

  const worksheet = XLSX.utils.json_to_sheet(excelRows);
  worksheet["!cols"] = [
    { wch: 5 },
    { wch: 22 },
    { wch: 26 },
    { wch: 18 },
    { wch: 16 },
    { wch: 18 },
    { wch: 18 },
    { wch: 26 },
    { wch: 16 },
    { wch: 16 },
    { wch: 26 },
    { wch: 16 },
    { wch: 16 },
    { wch: 18 },
  ];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Data Anggota PPS");
  const excelBuffer = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
  zip.file("Data_Anggota_LSM_PPS.xlsx", excelBuffer);

  // 2. Add Photos to ZIP folders
  members.forEach((m, idx) => {
    const cleanName = (m.fullName || `Anggota_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, "_");
    const cleanIC = (m.icNumber || `${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, "_");

    if (m.profilePhoto) {
      const pBytes = base64ToUint8Array(m.profilePhoto);
      if (pBytes) folderProfil.file(`${cleanName}_${cleanIC}_Profil.jpg`, pBytes);
    }

    if (m.icPhoto) {
      const icBytes = base64ToUint8Array(m.icPhoto);
      if (icBytes) folderIC.file(`${cleanName}_${cleanIC}_KTP.jpg`, icBytes);
    }
  });

  // 3. Generate and download ZIP file
  const today = new Date().toISOString().split("T")[0];
  const content = await zip.generateAsync({ type: "blob" });
  const blobUrl = URL.createObjectURL(content);
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = `Backup_Lengkap_Anggota_PPS_${today}.zip`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(blobUrl);
  return true;
}

/**
 * Purge statusPhoto (HUD screenshot) ONLY for members who are already APPROVED / official.
 * Preserves profilePhoto, icPhoto (KTP), and NEVER touches PENDING_VERIFIKASI applicants.
 */
export async function purgeApprovedHudPhotosCloud() {
  const colRef = collection(getMemberDb(), ...MEMBERS_COL_PATH);
  const snap = await getDocs(colRef);
  let purgedCount = 0;
  let skippedPending = 0;

  for (const d of snap.docs) {
    if (d.id === "_meta") continue;
    const m = d.data();
    const hasHudPhoto = typeof m.statusPhoto === "string" && m.statusPhoto.trim().length > 0;
    if (!hasHudPhoto) continue;

    if (m.status === "PENDING_VERIFIKASI" || m.status === "REJECTED") {
      skippedPending++;
      continue;
    }

    await updateDoc(doc(getMemberDb(), ...MEMBERS_COL_PATH, d.id), {
      statusPhoto: "",
      statusPhotoPurgedAt: Date.now(),
    });
    purgedCount++;
  }

  return { purgedCount, skippedPending };
}

/**
 * Compute normalized activity verification summary from a member record
 */
export function getMemberActivitySummary(member) {
  const raw = member?.activitySummary || {};
  const nongkrongCount = Math.max(0, Number(raw.nongkrongCount) || 0);
  const agendaCount = Math.max(0, Number(raw.agendaCount) || 0);
  const isEligible =
    nongkrongCount >= ACTIVITY_TARGET_NONGKRONG ||
    agendaCount >= ACTIVITY_TARGET_AGENDA;

  return {
    nongkrongCount,
    agendaCount,
    totalCount: nongkrongCount + agendaCount,
    isEligible,
    lastActivityAt: raw.lastActivityAt || null,
    lastMonitorName: raw.lastMonitorName || "",
  };
}

/**
 * Compress screenshot evidence (File or Blob from upload / Ctrl+V paste)
 * Keeps image sharp for verification while staying ~45-100 KB for fast Firestore storage.
 */
export function compressActivityScreenshotFile(file, maxWidth = 1280, quality = 0.72) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error("File screenshot tidak ditemukan."));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Gagal membaca file gambar."));
    reader.onload = (ev) => {
      const img = new Image();
      img.onerror = () => reject(new Error("Format gambar tidak didukung."));
      img.onload = () => {
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, width, height);

        let dataUrl = canvas.toDataURL("image/jpeg", quality);
        if (dataUrl.length > 420000) {
          dataUrl = canvas.toDataURL("image/jpeg", 0.55);
        }
        const approxBytes = Math.round((dataUrl.length * 3) / 4);
        resolve({
          dataUrl,
          sizeKb: Math.max(1, Math.round(approxBytes / 1024)),
        });
      };
      img.src = ev.target?.result;
    };
    reader.readAsDataURL(file);
  });
}

async function syncMemberActivitySummaryFromLogs(memberId) {
  const colRef = collection(getMemberDb(), ...MEMBER_ACTIVITY_LOGS_COL_PATH);
  const q = query(colRef, where("memberId", "==", memberId));
  const snap = await getDocs(q);

  let nongkrongCount = 0;
  let agendaCount = 0;
  let lastActivityAt = null;
  let lastMonitorName = "";

  snap.forEach((d) => {
    const item = d.data();
    const kind = String(item.type || "").toUpperCase();
    if (kind === "AGENDA") agendaCount += 1;
    else nongkrongCount += 1;

    const ts = Number(item.createdAt) || 0;
    if (!lastActivityAt || ts > lastActivityAt) {
      lastActivityAt = ts;
      lastMonitorName = item.monitorName || "";
    }
  });

  const activitySummary = {
    nongkrongCount,
    agendaCount,
    totalCount: nongkrongCount + agendaCount,
    isEligible:
      nongkrongCount >= ACTIVITY_TARGET_NONGKRONG ||
      agendaCount >= ACTIVITY_TARGET_AGENDA,
    lastActivityAt,
    lastMonitorName,
    updatedAt: Date.now(),
  };

  await updateDoc(doc(getMemberDb(), ...MEMBERS_COL_PATH, memberId), {
    activitySummary,
  });

  return activitySummary;
}

/**
 * Load all activity verification logs for a specific member (sorted newest first)
 */
export async function loadMemberActivityLogsCloud(memberId) {
  if (!memberId) return [];
  const colRef = collection(getMemberDb(), ...MEMBER_ACTIVITY_LOGS_COL_PATH);
  const q = query(colRef, where("memberId", "==", memberId));
  const snap = await getDocs(q);
  const logs = [];
  snap.forEach((d) => {
    logs.push({ id: d.id, ...d.data() });
  });
  logs.sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
  return logs;
}

/**
 * Add a new activity verification log (NONGKRONG or AGENDA) with required screenshot evidence & monitor name
 */
export async function addMemberActivityLogCloud(member, entry = {}) {
  if (!member || !member.id) {
    throw new Error("Data calon anggota tidak valid.");
  }
  const type = String(entry.type || "NONGKRONG").toUpperCase() === "AGENDA" ? "AGENDA" : "NONGKRONG";
  const monitorName = String(entry.monitorName || "").trim();
  const screenshotDataUrl = String(entry.screenshotDataUrl || "").trim();
  const notes = String(entry.notes || "").trim();

  if (!monitorName) {
    throw new Error("Nama admin / korlap pemantau wajib diisi.");
  }
  if (!screenshotDataUrl) {
    throw new Error("Bukti screenshot (SC) wajib dilampirkan.");
  }

  const now = Date.now();
  const logId = `ACT_${member.id}_${now}_${Math.random().toString(36).substring(2, 6)}`;
  const dateObj = new Date(now);
  const activityDateLabel = dateObj.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
  const activityTimeLabel = dateObj.toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

  const payload = {
    id: logId,
    memberId: member.id,
    memberName: member.fullName || "",
    memberCid: member.icNumber || "",
    type,
    monitorName,
    notes,
    screenshotUrl: screenshotDataUrl,
    activityDateLabel,
    activityTimeLabel: `${activityTimeLabel} WIB`,
    createdAt: now,
  };

  await setDoc(doc(getMemberDb(), ...MEMBER_ACTIVITY_LOGS_COL_PATH, logId), payload);
  const activitySummary = await syncMemberActivitySummaryFromLogs(member.id);

  return { log: payload, activitySummary };
}

/**
 * Delete a specific activity verification log and resync member's summary counters
 */
export async function deleteMemberActivityLogCloud(memberId, logId) {
  if (!memberId || !logId) {
    throw new Error("ID anggota dan ID catatan wajib disertakan.");
  }
  await deleteDoc(doc(getMemberDb(), ...MEMBER_ACTIVITY_LOGS_COL_PATH, logId));
  const activitySummary = await syncMemberActivitySummaryFromLogs(memberId);
  return { deletedId: logId, activitySummary };
}
