import React, { useState, useMemo, useEffect, useRef } from "react";
import {
  HeartHandshake,
  Plus,
  Search,
  X,
  FileSpreadsheet,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Users,
  UserCheck,
  UserX,
  Calendar,
  Layers,
  ChevronDown,
  ChevronUp,
  Trash2,
  Building2,
  Info,
  Gift,
  ShieldAlert,
  RotateCcw,
  ScanLine,
  Camera,
  Check,
  Loader2,
  Copy,
  ExternalLink,
  Pencil,
  Eye,
  ZoomIn,
  Database,
} from "lucide-react";
import {
  calculateBatchRemaining,
  calculateRecipientRemaining,
  formatJasraDate,
  formatJasraShortDate,
  saveJasraBatchCloud,
  deleteJasraBatchCloud,
  distributeJasraCloud,
  updateJasraDistributionCloud,
  deleteJasraDistributionCloud,
  purgeExpiredBatchKtpPhotosCloud,
  exportJasraDistributionsToExcel,
  syncJasraWithMembersCloud,
  isValidJasraBatch,
  getActiveJasraBatch,
  getBatchDistributions,
  computeBatchMetrics,
  buildJasraBatchSelectOptions,
  getLocalIsoDate,
  DEFAULT_VALIDITY_DAYS,
  DEFAULT_TREATMENT_PER_PERSON,
  DEFAULT_PINGSAN_PER_PERSON,
  DEFAULT_GOVERNMENT_BATCH,
} from "../services/jasraService";
import { scanKtpImage, resolveGeminiApiKey } from "../utils/ktpOcr";
import { saveExternalJasraCloud } from "../services/memberService";
import BrutalistDatePicker from "./BrutalistDatePicker";
import BrutalistTimePicker from "./BrutalistTimePicker";
import BrutalistSelect from "./BrutalistSelect";
import BrutalistConfirmModal from "./BrutalistConfirmModal";
import JasraBatchValidityBadge from "./JasraBatchValidityBadge";

export default function JasraPanel({
  batches = [],
  distributions = [],
  membersList = [],
  externalJasraList = [],
  onShowToast,
  initialDistributeType = null,
  onResetInitialDistributeType,
  onOpenTransparency,
}) {
  // Daftar gelombang valid urut terbaru & Batch Aktif
  const validBatches = useMemo(() => {
    return [...(batches || [])]
      .filter(isValidJasraBatch)
      .sort((a, b) => (b.receivedAt || 0) - (a.receivedAt || 0));
  }, [batches]);

  const activeBatch = useMemo(() => getActiveJasraBatch(batches), [batches]);

  const [selectedBatchId, setSelectedBatchId] = useState("ACTIVE");

  const viewedBatch = useMemo(() => {
    if (selectedBatchId === "ACTIVE") return activeBatch;
    return validBatches.find((b) => b.id === selectedBatchId) || activeBatch;
  }, [selectedBatchId, activeBatch, validBatches]);

  const isViewingActiveBatch = Boolean(viewedBatch && activeBatch && viewedBatch.id === activeBatch.id);

  const activeBatchRemaining = useMemo(() => calculateBatchRemaining(activeBatch), [activeBatch]);
  const batchRemaining = useMemo(() => calculateBatchRemaining(viewedBatch), [viewedBatch]);

  // Modals state
  const [isBatchModalOpen, setIsBatchModalOpen] = useState(false);
  const [isDistributeModalOpen, setIsDistributeModalOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [editingDist, setEditingDist] = useState(null);
  const [editFormData, setEditFormData] = useState({
    recipientName: "",
    citizenId: "",
    treatmentCount: DEFAULT_TREATMENT_PER_PERSON,
    pingsanCount: DEFAULT_PINGSAN_PER_PERSON,
  });
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [ktpLightbox, setKtpLightbox] = useState(null); // { url, title, subtitle }
  const [isPurgingOldKtp, setIsPurgingOldKtp] = useState(false);
  const [confirmModalState, setConfirmModalState] = useState({
    isOpen: false,
    title: "",
    message: "",
    confirmText: "Ya, Lanjutkan",
    variant: "danger",
    onConfirm: null,
  });

  // Daftar penerima terisolasi pada gelombang yang sedang dilihat (tidak tercampur batch lama)
  const allDistributions = useMemo(() => {
    return getBatchDistributions(distributions, viewedBatch, membersList, externalJasraList);
  }, [distributions, viewedBatch, membersList, externalJasraList]);

  // Daftar penerima khusus gelombang aktif (untuk validasi anti-duplikat & metrik)
  const activeBatchDistributions = useMemo(() => {
    return getBatchDistributions(distributions, activeBatch, membersList, externalJasraList);
  }, [distributions, activeBatch, membersList, externalJasraList]);

  // Hitung jumlah foto KTP yang masih tersimpan di batch lama/kedaluwarsa
  const expiredKtpPhotoCount = useMemo(() => {
    const activeId = activeBatch && !activeBatchRemaining.isExpired ? activeBatch.id : null;
    const expiredIds = new Set();
    (validBatches || []).forEach((b) => {
      if (!b || !b.id || b.id === activeId) return;
      const rem = calculateBatchRemaining(b);
      if (rem.isExpired || b.status === "COMPLETED") {
        expiredIds.add(b.id);
      }
    });
    if (expiredIds.size === 0) return 0;

    let count = 0;
    (distributions || []).forEach((d) => {
      if (d.batchId && expiredIds.has(d.batchId) && d.ktpPhoto) count++;
    });
    (externalJasraList || []).forEach((ext) => {
      const isExp =
        (ext.batchId && expiredIds.has(ext.batchId)) ||
        (!ext.batchId && expiredIds.has("BATCH_PEMERINTAH_20261102"));
      if (isExp && ext.ktpPhoto) count++;
    });
    return count;
  }, [validBatches, activeBatch, activeBatchRemaining.isExpired, distributions, externalJasraList]);

  // Hitung metrik stok khusus gelombang yang dilihat & gelombang aktif
  const {
    initialTreatment: effectiveInitialTreatment,
    initialPingsan: effectiveInitialPingsan,
    distributedCount: effectiveDistributedCount,
    distributedTreatment: effectiveDistributedTreatment,
    distributedPingsan: effectiveDistributedPingsan,
    remainingTreatment: effectiveRemainingTreatment,
    remainingPingsan: effectiveRemainingPingsan,
  } = useMemo(() => computeBatchMetrics(viewedBatch, allDistributions), [viewedBatch, allDistributions]);

  const activeBatchMetrics = useMemo(() => {
    return computeBatchMetrics(activeBatch, activeBatchDistributions);
  }, [activeBatch, activeBatchDistributions]);

  // Filter & Search state for distributions
  const [filterType, setFilterType] = useState("ALL"); // ALL | MEMBER | NON_MEMBER | ACTIVE | EXPIRED
  const [searchQuery, setSearchQuery] = useState("");

  // Form: Create / Edit Batch from Government
  const [batchFormData, setBatchFormData] = useState({
    id: "",
    batchName: "",
    source: "Pemerintah Kota San Andreas / Dinas Kesehatan",
    initialTreatment: 500,
    initialPingsan: 500,
    receivedAtDate: getLocalIsoDate(),
    receivedAtTime: "12:00",
    validityDays: 7,
    notes: "",
  });

  // Member Search & OCR states
  const [memberSearch, setMemberSearch] = useState("");
  const [isMemberDropdownOpen, setIsMemberDropdownOpen] = useState(false);
  const [isScanningOcr, setIsScanningOcr] = useState(false);
  const [ocrProgress, setOcrProgress] = useState(0);
  const [ocrSource, setOcrSource] = useState("");
  const rawKtpFileRef = useRef(null);

  // Pre-warm Cloud Gemini Vision API key when panel mounts or distribute modal opens
  useEffect(() => {
    resolveGeminiApiKey().catch(() => {});
  }, [isDistributeModalOpen]);

  // Form: Distribute Voucher
  const [distFormData, setDistFormData] = useState({
    recipientType: "MEMBER", // "MEMBER" | "NON_MEMBER"
    selectedMemberId: "",
    recipientName: "",
    citizenId: "",
    phone: "",
    treatmentCount: DEFAULT_TREATMENT_PER_PERSON,
    pingsanCount: DEFAULT_PINGSAN_PER_PERSON,
    officerName: "Pengurus LSM PPS",
    notes: "",
    ktpPhoto: "",
    cidCandidates: [],
  });

  // Watch for initialDistributeType prop from outside
  useEffect(() => {
    if (initialDistributeType) {
      setDistFormData((prev) => ({
        ...prev,
        recipientType: initialDistributeType,
        selectedMemberId: "",
        recipientName: "",
        citizenId: "",
        phone: "",
        ktpPhoto: "",
        cidCandidates: [],
      }));
      setMemberSearch("");
      setIsMemberDropdownOpen(false);
      setIsDistributeModalOpen(true);
      if (onResetInitialDistributeType) onResetInitialDistributeType();
    }
  }, [initialDistributeType, onResetInitialDistributeType]);

  // Filtered distributions
  const filteredDistributions = useMemo(() => {
    return allDistributions.filter((dist) => {
      const rem = calculateRecipientRemaining(dist, viewedBatch);

      if (filterType === "MEMBER" && dist.recipientType !== "MEMBER") return false;
      if (filterType === "NON_MEMBER" && dist.recipientType !== "NON_MEMBER") return false;
      if (filterType === "ACTIVE" && rem.isExpired) return false;
      if (filterType === "EXPIRED" && !rem.isExpired) return false;

      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      return (
        (dist.recipientName || "").toLowerCase().includes(q) ||
        (dist.citizenId || "").toLowerCase().includes(q) ||
        (dist.phone || "").toLowerCase().includes(q) ||
        (dist.batchName || "").toLowerCase().includes(q)
      );
    });
  }, [allDistributions, viewedBatch, filterType, searchQuery]);

  // Handler: Manual Sync khusus gelombang yang dipilih (tidak mencampur batch lama)
  async function handleSyncWithMembers(manual = true) {
    setIsSyncing(true);
    try {
      const res = await syncJasraWithMembersCloud(membersList, externalJasraList, viewedBatch);
      if (manual && onShowToast) {
        onShowToast(
          `Sinkronisasi selesai! ${res.totalDistributedCount} penerima tercatat pada gelombang ini (${res.totalDistributedTreatment + res.totalDistributedPingsan} voucher terdistribusi).`,
          "success"
        );
      }
    } catch (err) {
      console.error("Gagal sinkronisasi data Jasra:", err);
      if (manual && onShowToast) {
        onShowToast("Gagal melakukan sinkronisasi data anggota.", "error");
      }
    } finally {
      setIsSyncing(false);
    }
  }

  // Handlers for Batch Creation
  function handleOpenNewBatchModal() {
    const now = new Date();
    setBatchFormData({
      id: "",
      batchName: `Gelombang ${validBatches.length + 1} - ${now.toLocaleDateString("id-ID", { month: "long", year: "numeric" })}`,
      source: "Pemerintah Kota San Andreas / Dinas Kesehatan",
      initialTreatment: 500,
      initialPingsan: 500,
      receivedAtDate: getLocalIsoDate(now),
      receivedAtTime: now.toTimeString().slice(0, 5),
      validityDays: 7,
      notes: "",
    });
    setIsBatchModalOpen(true);
  }

  async function handleSaveBatch(e) {
    e.preventDefault();
    try {
      let year, monthIdx, day;
      const rawDate = batchFormData.receivedAtDate || getLocalIsoDate();
      if (rawDate.includes("-")) {
        const dateParts = rawDate.split("-");
        year = parseInt(dateParts[0], 10);
        monthIdx = parseInt(dateParts[1], 10) - 1;
        day = parseInt(dateParts[2], 10);
      } else {
        const match = rawDate.match(/(\d{1,2})\s+([A-Za-z'’]+)\s+(\d{4})/);
        if (match) {
          day = parseInt(match[1], 10);
          const mStr = match[2].toLowerCase();
          year = parseInt(match[3], 10);
          const INDO_MONTHS_NAMES = [
            "januari", "februari", "maret", "april", "mei", "juni",
            "juli", "agustus", "september", "oktober", "november", "desember"
          ];
          monthIdx = INDO_MONTHS_NAMES.findIndex((m) => m.startsWith(mStr.slice(0, 3)));
          if (monthIdx === -1) monthIdx = new Date().getMonth();
        } else {
          const d = new Date(rawDate);
          year = isNaN(d.getFullYear()) ? new Date().getFullYear() : d.getFullYear();
          monthIdx = isNaN(d.getMonth()) ? new Date().getMonth() : d.getMonth();
          day = isNaN(d.getDate()) ? new Date().getDate() : d.getDate();
        }
      }

      const timeParts = (batchFormData.receivedAtTime || "12:00").split(":");
      const hours = parseInt(timeParts[0], 10) || 12;
      const minutes = parseInt(timeParts[1], 10) || 0;

      const receivedDate = new Date(year, monthIdx, day, hours, minutes, 0);

      const payload = {
        id: batchFormData.id || undefined,
        batchName: batchFormData.batchName.trim() || "Batch Jasra Pemerintah",
        source: batchFormData.source.trim(),
        initialTreatment: Number(batchFormData.initialTreatment) || 0,
        initialPingsan: Number(batchFormData.initialPingsan) || 0,
        receivedAt: receivedDate.getTime(),
        validityDays: Number(batchFormData.validityDays) || 7,
        notes: batchFormData.notes.trim(),
        status: "ACTIVE",
      };

      await saveJasraBatchCloud(payload);
      setSelectedBatchId("ACTIVE");
      if (onShowToast) onShowToast("Gelombang Jasra baru dicatat! Stok dimulai fresh dari 0 dengan masa berlaku 7 hari.", "success");
      setIsBatchModalOpen(false);
    } catch (err) {
      console.error("Gagal simpan batch Jasra:", err);
      if (onShowToast) onShowToast("Gagal menyimpan data batch Jasra: " + err.message, "error");
    }
  }

  // Handlers for Distribution
  function handleOpenDistributeModal(type = "MEMBER") {
    if (!activeBatch || activeBatchRemaining.isExpired) {
      if (onShowToast) onShowToast("Tidak ada batch Jasra pemerintah yang aktif. Input batch baru terlebih dahulu!", "warning");
      return;
    }
    const effectiveType = typeof type === "string" ? type : "MEMBER";
    setDistFormData({
      recipientType: effectiveType,
      selectedMemberId: "",
      recipientName: "",
      citizenId: "",
      phone: "",
      treatmentCount: DEFAULT_TREATMENT_PER_PERSON,
      pingsanCount: DEFAULT_PINGSAN_PER_PERSON,
      officerName: "Pengurus LSM PPS",
      notes: "",
      ktpPhoto: "",
      cidCandidates: [],
    });
    rawKtpFileRef.current = null;
    setOcrProgress(0);
    setOcrSource("");
    setMemberSearch("");
    setIsMemberDropdownOpen(false);
    setIsDistributeModalOpen(true);
  }

  // Filtered members for searchable member picker combobox
  const filteredMembersForPicker = useMemo(() => {
    if (!membersList || membersList.length === 0) return [];
    if (!memberSearch.trim()) return membersList.slice(0, 35);
    const q = memberSearch.toLowerCase().trim();
    return membersList.filter((m) => {
      const name = (m.fullName || "").toLowerCase();
      const cid = (m.icNumber || m.citizenId || "").toLowerCase();
      const phone = (m.phone || "").toLowerCase();
      const callsign = (m.callsign || "").toLowerCase();
      return name.includes(q) || cid.includes(q) || phone.includes(q) || callsign.includes(q);
    });
  }, [membersList, memberSearch]);

  const selectedMember = useMemo(() => {
    if (!distFormData.selectedMemberId) return null;
    return membersList.find((m) => m.id === distFormData.selectedMemberId) || null;
  }, [membersList, distFormData.selectedMemberId]);

  // Real-time duplicate detection within the active batch (prevents double grants)
  const duplicateInActiveBatch = useMemo(() => {
    if (!activeBatch || activeBatchDistributions.length === 0) return null;
    const cleanCid = String(distFormData.citizenId || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
    const cleanName = String(distFormData.recipientName || "").trim().toUpperCase().replace(/\s+/g, " ");
    const targetMemberId = distFormData.recipientType === "MEMBER" ? distFormData.selectedMemberId : null;
    const validCid = cleanCid.length >= 4 && !cleanCid.includes("TIDAK");

    if (!targetMemberId && !validCid && cleanName.length < 3) return null;

    return (
      activeBatchDistributions.find((d) => {
        const dCid = String(d.citizenId || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
        const dName = String(d.recipientName || "").trim().toUpperCase().replace(/\s+/g, " ");
        const validDCid = dCid.length >= 4 && !dCid.includes("TIDAK");
        if (targetMemberId && d.memberId && d.memberId === targetMemberId) return true;
        if (validCid && validDCid && dCid === cleanCid) return true;
        if (cleanName.length >= 3 && dName === cleanName) return true;
        return false;
      }) || null
    );
  }, [
    activeBatch,
    activeBatchDistributions,
    distFormData.citizenId,
    distFormData.recipientName,
    distFormData.recipientType,
    distFormData.selectedMemberId,
  ]);

  function handleSelectMember(member) {
    if (!member) return;
    setDistFormData((prev) => ({
      ...prev,
      selectedMemberId: member.id,
      recipientName: (member.fullName || "").toUpperCase(),
      citizenId: (member.icNumber || member.citizenId || "").toUpperCase(),
      phone: member.phone || "",
    }));
    setMemberSearch("");
    setIsMemberDropdownOpen(false);
  }

  // Run high-accuracy focused KTP OCR (First Name, Last Name, Citizen ID only)
  async function runJasraKtpOcr(imageSource) {
    if (!imageSource) return;
    setIsScanningOcr(true);
    setOcrProgress(0);
    setOcrSource("");
    try {
      const ocrResult = await scanKtpImage(
        imageSource,
        (prog) => setOcrProgress(prog),
        { minimal: true }
      );
      const fields = ocrResult?.fields || ocrResult || {};
      const detectedName = (
        fields.fullName ||
        [fields.firstName, fields.lastName].filter(Boolean).join(" ") ||
        fields.name ||
        ""
      )
        .trim()
        .toUpperCase();
      const detectedCid = (
        fields.citizenId ||
        (fields.citizenIdCandidates && fields.citizenIdCandidates[0]) ||
        ""
      )
        .trim()
        .toUpperCase();
      const candidates =
        Array.isArray(fields.citizenIdCandidates) && fields.citizenIdCandidates.length > 0
          ? fields.citizenIdCandidates
          : detectedCid
          ? [detectedCid]
          : [];

      setOcrSource(ocrResult?.source || "");

      if (detectedName || detectedCid) {
        setDistFormData((prev) => ({
          ...prev,
          recipientName: detectedName || prev.recipientName,
          citizenId: detectedCid || prev.citizenId,
          cidCandidates: candidates,
        }));
        if (onShowToast) {
          onShowToast(
            `KTP berhasil dipindai! ${detectedName ? `Nama: ${detectedName}` : ""} ${detectedCid ? `• CID: ${detectedCid}` : ""}`,
            "success"
          );
        }
      } else {
        if (onShowToast) onShowToast("Foto KTP diunggah. Silakan lengkapi Nama & CID secara manual.", "info");
      }
    } catch (err) {
      console.warn("OCR scan notice:", err);
      if (onShowToast) onShowToast("Foto KTP diunggah. Silakan periksa kembali Nama & CID.", "info");
    } finally {
      setIsScanningOcr(false);
    }
  }

  // Handle OCR scanning of KTP photo for non-members (same high-res pipeline as /daftar)
  async function handleKtpUpload(e) {
    const file = e.target.files?.[0];
    if (e.target) e.target.value = "";
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      if (onShowToast) onShowToast("File harus berupa gambar (JPG, PNG, WebP).", "error");
      return;
    }

    if (file.size > 8 * 1024 * 1024) {
      if (onShowToast) onShowToast("Ukuran gambar maksimal 8MB.", "error");
      return;
    }

    rawKtpFileRef.current = file;

    // 1. Compress KTP image separately for preview & safe Firestore storage
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const maxSize = 750;
        let width = img.width;
        let height = img.height;
        if (width > height) {
          if (width > maxSize) {
            height = Math.round((height * maxSize) / width);
            width = maxSize;
          }
        } else {
          if (height > maxSize) {
            width = Math.round((width * maxSize) / height);
            height = maxSize;
          }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, width, height);
        const compressedBase64 = canvas.toDataURL("image/jpeg", 0.75);
        setDistFormData((prev) => ({ ...prev, ktpPhoto: compressedBase64 }));
      };
      img.src = ev.target?.result;
    };
    reader.readAsDataURL(file);

    // 2. Run OCR directly on original uncompressed file (matches /daftar accuracy)
    await runJasraKtpOcr(file);
  }

  async function handleSaveDistribution(e) {
    e.preventDefault();
    if (!activeBatch) return;

    if (!distFormData.recipientName.trim()) {
      if (onShowToast) onShowToast("Nama penerima wajib diisi!", "warning");
      return;
    }

    if (duplicateInActiveBatch) {
      if (onShowToast) {
        onShowToast(
          `Klaim Ganda Ditolak: "${duplicateInActiveBatch.recipientName}" (CID: ${duplicateInActiveBatch.citizenId || "-"}) sudah menerima voucher pada gelombang ${activeBatch.batchName}!`,
          "error"
        );
      }
      return;
    }

    const isNonMember = distFormData.recipientType === "NON_MEMBER";

    try {
      const payload = {
        recipientType: distFormData.recipientType,
        memberId: isNonMember ? null : distFormData.selectedMemberId,
        recipientName: distFormData.recipientName.trim().toUpperCase(),
        citizenId: distFormData.citizenId.trim().toUpperCase(),
        phone: isNonMember ? "" : distFormData.phone.trim(),
        treatmentCount: Number(distFormData.treatmentCount) || 0,
        pingsanCount: Number(distFormData.pingsanCount) || 0,
        officerName: distFormData.officerName.trim() || "Pengurus LSM PPS",
        notes: isNonMember ? "" : distFormData.notes.trim(),
        ktpPhoto: distFormData.ktpPhoto || null,
        givenAt: Date.now(),
      };

      const activeBatchForDist = {
        ...activeBatch,
        remainingTreatment: activeBatchMetrics.remainingTreatment,
        remainingPingsan: activeBatchMetrics.remainingPingsan,
        distributedTreatment: activeBatchMetrics.distributedTreatment,
        distributedPingsan: activeBatchMetrics.distributedPingsan,
        distributedCount: activeBatchMetrics.distributedCount,
      };
      await distributeJasraCloud(payload, activeBatchForDist);

      // Dual-sync to external_jasra if non-member
      if (isNonMember) {
        try {
          await saveExternalJasraCloud({
            batchId: activeBatch.id,
            fullName: distFormData.recipientName.trim().toUpperCase(),
            citizenId: distFormData.citizenId.trim().toUpperCase(),
            phone: "",
            notes: "",
            ktpPhoto: distFormData.ktpPhoto || "",
            status: "ACTIVE",
            packageLabel: `${Number(distFormData.treatmentCount) || 10} Tritmen • ${Number(distFormData.pingsanCount) || 10} Pingsan`,
            dateGiven: new Date().toLocaleDateString("id-ID", {
              day: "2-digit",
              month: "short",
              year: "numeric",
            }),
          });
        } catch (syncErr) {
          console.warn("Notice: Gagal dual-sync ke external_jasra:", syncErr);
        }
      }

      if (onShowToast) {
        onShowToast(`Voucher Jasra berhasil diserahkan ke ${payload.recipientName}! Sisa masa berlaku: ${activeBatchRemaining.daysRemaining} hari.`, "success");
      }
      setIsDistributeModalOpen(false);
    } catch (err) {
      console.error("Gagal bagikan voucher Jasra:", err);
      if (onShowToast) onShowToast(err.message, "error");
    }
  }

  function handleOpenEditDistribution(dist) {
    if (!dist) return;
    setEditingDist(dist);
    setEditFormData({
      recipientName: (dist.recipientName || "").toUpperCase(),
      citizenId: dist.citizenId && dist.citizenId !== "-" ? dist.citizenId.toUpperCase() : "",
      treatmentCount: Number(dist.treatmentCount) || 0,
      pingsanCount: Number(dist.pingsanCount) || 0,
    });
  }

  async function handleSaveEditDistribution(e) {
    e.preventDefault();
    if (!editingDist || isSavingEdit) return;
    if (!editFormData.recipientName.trim()) {
      if (onShowToast) onShowToast("Nama penerima wajib diisi!", "warning");
      return;
    }

    setIsSavingEdit(true);
    try {
      const targetMetrics =
        viewedBatch && editingDist.batchId === viewedBatch.id
          ? {
              remainingTreatment: effectiveRemainingTreatment,
              remainingPingsan: effectiveRemainingPingsan,
            }
          : activeBatch && editingDist.batchId === activeBatch.id
          ? {
              remainingTreatment: activeBatchMetrics.remainingTreatment,
              remainingPingsan: activeBatchMetrics.remainingPingsan,
            }
          : null;

      await updateJasraDistributionCloud(
        editingDist,
        {
          recipientName: editFormData.recipientName.trim().toUpperCase(),
          citizenId: editFormData.citizenId.trim().toUpperCase(),
          treatmentCount: Number(editFormData.treatmentCount) || 0,
          pingsanCount: Number(editFormData.pingsanCount) || 0,
        },
        targetMetrics
      );

      if (onShowToast) {
        onShowToast(
          `Data penerima "${editFormData.recipientName.trim().toUpperCase()}" berhasil diperbarui!`,
          "success"
        );
      }
      setEditingDist(null);
    } catch (err) {
      console.error("Gagal update distribusi Jasra:", err);
      if (onShowToast) onShowToast(err.message || "Gagal memperbarui data penerima.", "error");
    } finally {
      setIsSavingEdit(false);
    }
  }

  function handleDeleteDistribution(dist) {
    setConfirmModalState({
      isOpen: true,
      title: "Batalkan Penyaluran Voucher",
      message: `Batalkan penyaluran voucher untuk "${dist.recipientName}" dan kembalikan kuota (${dist.treatmentCount} Treatment • ${dist.pingsanCount} Pingsan) ke stok batch?`,
      confirmText: "Ya, Batalkan",
      variant: "danger",
      onConfirm: async () => {
        try {
          await deleteJasraDistributionCloud(dist, true);
          if (onShowToast) onShowToast(`Data penyaluran "${dist.recipientName}" dihapus dan stok dikembalikan.`, "info");
        } catch (err) {
          console.error("Gagal hapus distribusi Jasra:", err);
          if (onShowToast) onShowToast("Gagal menghapus data penyaluran: " + err.message, "error");
        }
      },
    });
  }

  async function handleExportExcel() {
    if (allDistributions.length === 0) {
      if (onShowToast) onShowToast("Belum ada data penyaluran voucher pada gelombang ini untuk diunduh.", "warning");
      return;
    }
    try {
      await exportJasraDistributionsToExcel(allDistributions, viewedBatch);
      if (onShowToast) onShowToast("Laporan penyaluran voucher Jasra berhasil diunduh!", "success");
    } catch (err) {
      console.error("Gagal export Excel Jasra:", err);
      if (onShowToast) onShowToast("Gagal mengunduh laporan Excel.", "error");
    }
  }

  function handlePurgeExpiredKtpPhotos() {
    if (isPurgingOldKtp) return;
    if (expiredKtpPhotoCount === 0) {
      if (onShowToast) onShowToast("Tidak ada foto KTP pada batch lama/kedaluwarsa yang perlu dibersihkan.", "info");
      return;
    }
    setConfirmModalState({
      isOpen: true,
      title: "Bersihkan Foto KTP Lama",
      message: `Bersihkan ${expiredKtpPhotoCount} foto KTP dari gelombang batch Jasra lama/kedaluwarsa untuk menghemat ruang database? Catatan nama, Citizen ID, jumlah voucher, dan laporan Excel tetap aman dan utuh 100%.`,
      confirmText: "Ya, Bersihkan",
      variant: "warning",
      onConfirm: async () => {
        setIsPurgingOldKtp(true);
        try {
          const res = await purgeExpiredBatchKtpPhotosCloud(validBatches);
          const totalPurged = (res.purgedDistCount || 0) + (res.purgedExtCount || 0);
          if (onShowToast) {
            onShowToast(
              totalPurged > 0
                ? `Berhasil membersihkan ${totalPurged} foto KTP lama dari ${res.expiredBatchCount} batch kedaluwarsa. Data riwayat tetap utuh!`
                : "Tidak ada foto KTP lama yang ditemukan di cloud.",
              "success"
            );
          }
        } catch (err) {
          console.error("Gagal membersihkan foto KTP batch lama:", err);
          if (onShowToast) onShowToast("Gagal membersihkan foto KTP lama: " + err.message, "error");
        } finally {
          setIsPurgingOldKtp(false);
        }
      },
    });
  }

  return (
    <div className="flex flex-col gap-5">
      {/* 1. Header Card with Actions */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#151824] border border-black/10 dark:border-white/10 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-[#DC2626] border border-red-700/40 flex items-center justify-center text-[#FACC15] shadow-sm shrink-0">
            <HeartHandshake size={24} />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-heading font-black text-base sm:text-lg uppercase text-slate-900 dark:text-slate-100">
                Kelola Voucher Jasra
              </h3>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700">
                SUBSIDI PEMERINTAH KOTA
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Pencatatan alokasi voucher kesehatan dari pemerintah, masa aktif 7 hari, dan rekapitulasi penyaluran.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => handleSyncWithMembers(true)}
            disabled={isSyncing}
            className="py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/5 dark:hover:bg-white/10 text-slate-800 dark:text-slate-200 text-xs font-heading font-bold border border-black/10 dark:border-white/10 flex items-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors"
            title="Sinkronisasikan data penerima gelombang ini dengan Database Anggota"
          >
            <RotateCcw size={14} className={isSyncing ? "animate-spin text-[#DC2626]" : "text-[#DC2626]"} />
            <span>{isSyncing ? "Menyinkronkan..." : "Sinkronkan"}</span>
          </button>

          <button
            type="button"
            onClick={handlePurgeExpiredKtpPhotos}
            disabled={isPurgingOldKtp || expiredKtpPhotoCount === 0}
            className="py-2 px-3 rounded-xl bg-slate-100 hover:bg-amber-50 dark:bg-white/5 dark:hover:bg-amber-950/30 text-slate-700 hover:text-amber-900 dark:text-slate-300 dark:hover:text-amber-200 text-xs font-heading font-bold border border-black/10 dark:border-white/10 flex items-center gap-1.5 cursor-pointer disabled:opacity-45 transition-colors"
            title="Hapus foto KTP pada batch lama yang sudah kedaluwarsa untuk menghemat ruang database (data nama/CID/riwayat tetap utuh)"
          >
            <Database size={14} className="text-amber-600 dark:text-amber-400" />
            <span>
              {isPurgingOldKtp
                ? "Membersihkan..."
                : `Bersihkan KTP Lama${expiredKtpPhotoCount > 0 ? ` (${expiredKtpPhotoCount})` : ""}`}
            </span>
          </button>

          <button
            type="button"
            onClick={handleOpenNewBatchModal}
            className="py-2 px-3.5 rounded-xl bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/60 dark:hover:bg-amber-900/60 text-amber-950 dark:text-amber-200 text-xs font-heading font-black border border-amber-300 dark:border-amber-700 flex items-center gap-1.5 transition-colors cursor-pointer"
            title="Catat penerimaan batch voucher baru dari pemerintah"
          >
            <Plus size={15} className="shrink-0" />
            <span>Input Batch Baru</span>
          </button>

          <button
            type="button"
            onClick={handleOpenDistributeModal}
            disabled={!activeBatch || activeBatchRemaining.isExpired}
            className="py-2 px-3.5 rounded-xl bg-[#FACC15] hover:bg-yellow-400 text-slate-950 text-xs font-heading font-black border border-amber-400/80 shadow-sm flex items-center gap-1.5 disabled:opacity-50 transition-all cursor-pointer active:scale-[0.98]"
            title="Catat penyerahan voucher ke anggota atau warga luar pada batch aktif"
          >
            <Gift size={15} className="text-[#DC2626] shrink-0" />
            <span>Serahkan Voucher</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const url = `${window.location.origin}/transparansi?tab=jasra`;
              navigator.clipboard.writeText(url);
              if (onShowToast) onShowToast(`Link laporan Jasra berhasil disalin: ${url}`, "success");
            }}
            className="py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/5 dark:hover:bg-white/10 text-slate-800 dark:text-slate-200 text-xs font-heading font-bold border border-black/10 dark:border-white/10 flex items-center gap-1.5 transition-colors cursor-pointer"
            title="Salin URL transparansi Jasra ke clipboard"
          >
            <Copy size={13} className="text-[#DC2626]" />
            <span>Salin Link</span>
          </button>
        </div>
      </div>

      {/* 2. Viewed Government Batch Highlight Banner */}
      {viewedBatch ? (
        <div className="relative z-20 p-5 rounded-2xl bg-white dark:bg-[#151824] border border-black/10 dark:border-white/10 shadow-sm flex flex-col gap-4">
          <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 pb-3 border-b border-black/10 dark:border-white/10">
            <div>
              <div className="flex items-center gap-2 flex-wrap mb-1">
                {isViewingActiveBatch && !batchRemaining.isExpired ? (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-400">
                    BATCH AKTIF
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700">
                    ARSIP BATCH
                  </span>
                )}
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  Periode {viewedBatch.validityDays || 7} Hari
                </span>
              </div>
              <h4 className="font-heading font-black text-base sm:text-lg text-slate-900 dark:text-slate-100 uppercase tracking-tight">
                {viewedBatch.batchName}
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-400 flex items-center gap-1.5 mt-0.5 font-medium">
                <Building2 size={13} className="text-[#DC2626]" />
                <span>{viewedBatch.source || "Pemerintah Kota San Andreas"}</span>
                <span>•</span>
                <Calendar size={13} className="text-amber-500" />
                <span>Diterima: {formatJasraDate(viewedBatch.receivedAt)}</span>
              </p>
            </div>

            {/* Batch Switcher & Countdown Badge */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full lg:w-auto shrink-0">
              {validBatches.length > 1 && (
                <div className="w-full sm:w-80">
                  <BrutalistSelect
                    value={selectedBatchId}
                    onChange={setSelectedBatchId}
                    options={buildJasraBatchSelectOptions(activeBatch, validBatches)}
                    placeholder="Pilih Gelombang..."
                    ariaLabel="Pilih gelombang batch Jasra"
                  />
                </div>
              )}

              {/* Countdown Badge & Expiration Indicator */}
              <JasraBatchValidityBadge batchRemaining={batchRemaining} />
            </div>
          </div>

          {/* Sisa Hari Penjelasan Real-time */}
          <div className="p-2.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/20 border border-amber-300/80 dark:border-amber-700/60 text-xs text-amber-950 dark:text-amber-200 flex items-center gap-2">
            <Info size={15} className="text-amber-600 shrink-0" />
            <div className="leading-normal text-[11px] sm:text-xs">
              {isViewingActiveBatch
                ? `Masa berlaku batch ini dihitung ${viewedBatch.validityDays || 7} hari sejak diterima (sampai ${formatJasraShortDate(batchRemaining.expiresAt)}). Stok & daftar penerima dimulai bersih dari 0 khusus gelombang ini.`
                : `Anda sedang melihat arsip ${viewedBatch.batchName}. Kembali pilih "Batch Aktif" pada dropdown di atas untuk mencatat penyaluran gelombang terbaru.`}
            </div>
          </div>

          {/* 3 Metric Cards: Stok Treatment, Stok Pingsan, & Penyaluran */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-1">
            {/* Treatment Stock */}
            <div className="p-3.5 rounded-xl bg-slate-50/70 dark:bg-[#1C1F2B] border border-black/10 dark:border-white/10 shadow-xs flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase">Stok Treatment</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                  {effectiveRemainingTreatment} / {effectiveInitialTreatment} Sisa
                </span>
              </div>
              <div className="flex items-baseline gap-1.5">
                <strong className="font-heading font-black text-2xl text-slate-900 dark:text-slate-100">
                  {effectiveRemainingTreatment}
                </strong>
                <span className="text-xs text-slate-500 font-medium">Tersedia</span>
              </div>
              {/* Progress Bar */}
              <div className="w-full bg-slate-200 dark:bg-slate-700 h-2 rounded-full overflow-hidden">
                <div
                  className="bg-[#DC2626] h-full transition-all duration-300"
                  style={{
                    width: `${Math.round(((effectiveRemainingTreatment || 0) / (effectiveInitialTreatment || 1)) * 100)}%`,
                  }}
                />
              </div>
              <span className="text-[10px] font-mono text-slate-500 text-right">
                Terdistribusi: {effectiveDistributedTreatment} voucher
              </span>
            </div>

            {/* Pingsan Stock */}
            <div className="p-3.5 rounded-xl bg-slate-50/70 dark:bg-[#1C1F2B] border border-black/10 dark:border-white/10 shadow-xs flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase">Stok Pingsan</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                  {effectiveRemainingPingsan} / {effectiveInitialPingsan} Sisa
                </span>
              </div>
              <div className="flex items-baseline gap-1.5">
                <strong className="font-heading font-black text-2xl text-slate-900 dark:text-slate-100">
                  {effectiveRemainingPingsan}
                </strong>
                <span className="text-xs text-slate-500 font-medium">Tersedia</span>
              </div>
              {/* Progress Bar */}
              <div className="w-full bg-slate-200 dark:bg-slate-700 h-2 rounded-full overflow-hidden">
                <div
                  className="bg-[#FACC15] h-full transition-all duration-300"
                  style={{
                    width: `${Math.round(((effectiveRemainingPingsan || 0) / (effectiveInitialPingsan || 1)) * 100)}%`,
                  }}
                />
              </div>
              <span className="text-[10px] font-mono text-slate-500 text-right">
                Terdistribusi: {effectiveDistributedPingsan} voucher
              </span>
            </div>

            {/* Penerima Stats */}
            <div className="p-3.5 rounded-xl bg-slate-50/70 dark:bg-[#1C1F2B] border border-black/10 dark:border-white/10 shadow-xs flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase">Penerima Manfaat</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700">
                  {effectiveDistributedCount} Warga
                </span>
              </div>
              <div className="flex items-baseline gap-1.5">
                <strong className="font-heading font-black text-2xl text-emerald-600 dark:text-emerald-400">
                  {effectiveDistributedCount}
                </strong>
                <span className="text-xs text-slate-500 font-medium">Tercatat</span>
              </div>
              <div className="pt-2 border-t border-dashed border-black/10 dark:border-white/10 flex items-center justify-between text-[10px] font-mono">
                <span className="text-slate-500">Total Voucher Keluar:</span>
                <strong className="text-slate-900 dark:text-slate-100">
                  {effectiveDistributedTreatment + effectiveDistributedPingsan} Voucher
                </strong>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Empty State if No Batch */
        <div className="p-8 text-center rounded-2xl bg-white dark:bg-[#151824] border border-black/10 dark:border-white/10 shadow-sm">
          <ShieldAlert size={38} className="mx-auto text-[#DC2626] mb-2" />
          <h4 className="font-heading font-black text-base text-slate-900 dark:text-slate-100 uppercase">
            Belum Ada Gelombang Voucher Jasra dari Pemerintah
          </h4>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-md mx-auto">
            Masukkan jumlah kuota voucher Treatment dan Pingsan yang diterima dari instansi pemerintah kota untuk memulai masa aktif 7 hari.
          </p>
          <button
            type="button"
            onClick={handleOpenNewBatchModal}
            className="py-2 px-4 rounded-xl text-xs bg-[#FACC15] hover:bg-yellow-400 text-slate-950 font-heading font-black border border-amber-400/80 mt-3 shadow-sm cursor-pointer inline-flex items-center gap-1.5"
          >
            <Plus size={15} />
            <span>Catat Penerimaan Jasra dari Pemerintah</span>
          </button>
        </div>
      )}

      {/* 3. Distribution History Table & Filter Controls */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#151824] border border-black/10 dark:border-white/10 shadow-sm flex flex-col gap-4">
        {/* Search & Filter Bar */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          {/* Search Box */}
          <div className="relative flex-1">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama penerima, No. IC / KTP, nomor HP..."
              className="w-full pl-9 pr-8 py-2 text-xs rounded-xl border border-black/15 dark:border-white/10 bg-slate-50 dark:bg-[#1A1D26] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#FACC15]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                <X size={14} />
              </button>
            )}
          </div>

          {/* Filter Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: "ALL", label: `Semua (${allDistributions.length})` },
              { id: "MEMBER", label: "Anggota PPS" },
              { id: "NON_MEMBER", label: "Luar Anggota" },
              { id: "ACTIVE", label: "Voucher Aktif" },
              { id: "EXPIRED", label: "Kedaluwarsa" },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilterType(f.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-heading font-black border transition-all cursor-pointer ${
                  filterType === f.id
                    ? "bg-[#FACC15] text-slate-950 border-amber-400/80 shadow-xs"
                    : "bg-slate-100 hover:bg-slate-200 dark:bg-white/5 dark:hover:bg-white/10 text-slate-700 dark:text-slate-300 border-black/10 dark:border-white/10"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Table of Distributions */}
        <div className="overflow-x-auto border border-black/10 dark:border-white/10 rounded-xl overflow-hidden">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-900 text-white font-heading font-black uppercase text-[11px] tracking-wider border-b border-black/20">
                <th className="py-2.5 px-3">No</th>
                <th className="py-2.5 px-3">Penerima Manfaat</th>
                <th className="py-2.5 px-3">No. IC / KTP</th>
                <th className="py-2.5 px-3">Jatah Voucher</th>
                <th className="py-2.5 px-3">Tanggal Diberikan</th>
                <th className="py-2.5 px-3">Sisa Masa Berlaku</th>
                <th className="py-2.5 px-3">Gelombang Batch</th>
                <th className="py-2.5 px-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/10 dark:divide-white/10 font-medium">
              {filteredDistributions.length > 0 ? (
                filteredDistributions.map((dist, idx) => {
                  const rem = calculateRecipientRemaining(dist, viewedBatch);
                  const isMember = dist.recipientType === "MEMBER";

                  return (
                    <tr
                      key={dist.id}
                      className="hover:bg-amber-50/50 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-2.5 px-3 font-mono font-bold text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1.5">
                          {isMember ? (
                            <span className="w-5 h-5 rounded-md bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-700 flex items-center justify-center shrink-0" title="Anggota Resmi LSM PPS">
                              <UserCheck size={12} />
                            </span>
                          ) : (
                            <span className="w-5 h-5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-black/10 dark:border-white/10 flex items-center justify-center shrink-0" title="Warga Luar Anggota">
                              <UserX size={12} />
                            </span>
                          )}
                          <div>
                            <strong className="font-heading font-black text-slate-900 dark:text-slate-100 block">
                              {dist.recipientName}
                            </strong>
                            <span className="text-[10px] text-slate-500 font-mono">
                              {isMember ? "Anggota Paguyuban" : "Warga Luar Anggota"}
                              {dist.phone ? ` • ${dist.phone}` : ""}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono font-bold text-slate-800 dark:text-slate-200">
                        {dist.citizenId || "-"}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 font-mono text-[11px] font-bold text-amber-900 dark:text-amber-200">
                          <span>{dist.treatmentCount} Treatment</span>
                          <span>•</span>
                          <span>{dist.pingsanCount} Pingsan</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-700 dark:text-slate-300">
                        {formatJasraShortDate(dist.givenAt)}
                      </td>
                      <td className="py-2.5 px-3">
                        {rem.isExpired ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-300 dark:border-slate-700 font-bold">
                            Kedaluwarsa
                          </span>
                        ) : rem.daysRemaining <= 2 ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] bg-red-100 dark:bg-red-950/70 text-red-700 dark:text-red-300 border border-red-300 dark:border-red-800 font-black animate-pulse">
                            {rem.label}
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700 font-black">
                            {rem.label}
                          </span>
                        )}
                        <span className="text-[9px] font-mono text-slate-500 block mt-0.5">
                          Hingga {formatJasraShortDate(dist.batchExpiresAt)}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 truncate max-w-[140px]" title={dist.batchName}>
                        {dist.batchName || "-"}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          {dist.ktpPhoto && (
                            <button
                              type="button"
                              onClick={() =>
                                setKtpLightbox({
                                  url: dist.ktpPhoto,
                                  title: `KTP IC - ${dist.recipientName || "Penerima"}`,
                                  subtitle: `CID: ${dist.citizenId || "-"}`,
                                })
                              }
                              className="p-1.5 rounded-md text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 border border-transparent hover:border-blue-300 dark:hover:border-blue-700 transition-colors cursor-pointer"
                              title="Lihat & perbesar foto KTP IC"
                            >
                              <Eye size={14} />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenEditDistribution(dist)}
                            className="p-1.5 rounded-md text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 border border-transparent hover:border-amber-300 dark:hover:border-amber-700 transition-colors cursor-pointer"
                            title="Edit nama, CID, atau jatah voucher"
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteDistribution(dist)}
                            className="p-1.5 rounded-md text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 border border-transparent hover:border-red-400 transition-colors cursor-pointer"
                            title="Batalkan & kembalikan kuota ke batch"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500 font-medium">
                    Tidak ada data penyaluran voucher Jasra yang sesuai filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 4. Modal: Catat Batch Jasra dari Pemerintah */}
      {isBatchModalOpen && (
        <div className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-150">
          <div className="w-full max-w-lg bg-white dark:bg-[#151824] border border-black/15 dark:border-white/10 shadow-2xl rounded-2xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="px-5 py-4 bg-[#FACC15] text-slate-950 border-b border-amber-400/70 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Building2 size={20} className="text-[#DC2626]" />
                <h4 className="font-heading font-black text-sm sm:text-base uppercase">
                  Input Batch Jasra Pemerintah
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setIsBatchModalOpen(false)}
                className="w-7 h-7 rounded-full bg-black/10 hover:bg-red-500 hover:text-white text-slate-950 flex items-center justify-center font-bold transition-colors cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleSaveBatch} className="p-5 overflow-y-auto space-y-4">
              <div>
                <label className="block text-xs font-black text-slate-700 dark:text-slate-300 uppercase mb-1">
                  Nama / Periode Batch
                </label>
                <input
                  type="text"
                  required
                  value={batchFormData.batchName}
                  onChange={(e) => setBatchFormData({ ...batchFormData, batchName: e.target.value })}
                  placeholder="Contoh: Batch Alokasi Jasra (02 – 09 Nov 2026)"
                  className="input-field w-full text-xs font-bold py-2 bg-white dark:bg-[#20232E] text-slate-900 dark:text-slate-100 border border-black/15 dark:border-white/10"
                />
              </div>

              <div>
                <label className="block text-xs font-black text-slate-700 dark:text-slate-300 uppercase mb-1">
                  Sumber / Instansi Pemberi
                </label>
                <input
                  type="text"
                  required
                  value={batchFormData.source}
                  onChange={(e) => setBatchFormData({ ...batchFormData, source: e.target.value })}
                  placeholder="Pemerintah Kota San Andreas / Dinas Kesehatan"
                  className="input-field w-full text-xs font-bold py-2 bg-white dark:bg-[#20232E] text-slate-900 dark:text-slate-100 border border-black/15 dark:border-white/10"
                />
              </div>

              {/* Kuota Treatment & Pingsan */}
              <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/20 border border-black/20 dark:border-white/15 dark:border-amber-700/60">
                <div>
                  <label className="block text-xs font-black text-[#DC2626] dark:text-red-400 uppercase mb-1">
                    Kuota Treatment
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={batchFormData.initialTreatment}
                    onChange={(e) => setBatchFormData({ ...batchFormData, initialTreatment: e.target.value })}
                    className="input-field w-full text-sm font-mono font-black py-2 bg-white dark:bg-[#20232E] text-slate-900 dark:text-slate-100 border border-black/20 dark:border-white/15"
                  />
                  <span className="text-[10px] text-slate-500 font-medium">Contoh: 500 voucher</span>
                </div>

                <div>
                  <label className="block text-xs font-black text-[#FACC15] dark:text-yellow-400 uppercase mb-1">
                    Kuota Pingsan
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={batchFormData.initialPingsan}
                    onChange={(e) => setBatchFormData({ ...batchFormData, initialPingsan: e.target.value })}
                    className="input-field w-full text-sm font-mono font-black py-2 bg-white dark:bg-[#20232E] text-slate-900 dark:text-slate-100 border border-black/20 dark:border-white/15"
                  />
                  <span className="text-[10px] text-slate-500 font-medium">Contoh: 500 voucher</span>
                </div>

                <div className="col-span-2 pt-2 border-t border-black/10 dark:border-white/10 flex items-center justify-between text-xs font-bold">
                  <span>Total Voucher Diterima:</span>
                  <span className="font-mono font-black text-sm text-[#DC2626] dark:text-[#FACC15]">
                    {(Number(batchFormData.initialTreatment) || 0) + (Number(batchFormData.initialPingsan) || 0)} Voucher
                  </span>
                </div>
              </div>

              {/* Tanggal & Waktu Diterima */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-black text-slate-700 dark:text-slate-300 uppercase mb-1">
                    Tanggal Diterima
                  </label>
                  <BrutalistDatePicker
                    value={batchFormData.receivedAtDate}
                    onChange={(val) => setBatchFormData({ ...batchFormData, receivedAtDate: val })}
                    outputFormat="iso"
                    placeholder="Pilih tanggal..."
                    dropUp="auto"
                  />
                </div>
                <div>
                  <label className="block text-xs font-black text-slate-700 dark:text-slate-300 uppercase mb-1">
                    Jam Diterima
                  </label>
                  <BrutalistTimePicker
                    value={batchFormData.receivedAtTime}
                    onChange={(val) => setBatchFormData({ ...batchFormData, receivedAtTime: val })}
                    placeholder="Pilih jam..."
                    align="right"
                    dropUp="auto"
                  />
                </div>
              </div>

              {/* Alert Countdown 7 Hari */}
              <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/30 border-2 border-blue-400 text-xs text-blue-950 dark:text-blue-200 flex items-start gap-2">
                <Clock size={16} className="text-blue-600 shrink-0 mt-0.5" />
                <div className="leading-relaxed">
                  <strong>Masa Berlaku 7 Hari Otomatis:</strong> Sistem akan mulai menghitung mundur 7 hari terhitung sejak tanggal &amp; jam di atas. Voucher yang diserahkan ke warga/anggota di hari ke-2 atau ke-3 akan memiliki sisa masa berlaku mengikuti batas 7 hari batch ini.
                </div>
              </div>

              <div>
                <label className="block text-xs font-black text-slate-700 dark:text-slate-300 uppercase mb-1">
                  Catatan Tambahan (Opsional)
                </label>
                <textarea
                  rows="2"
                  value={batchFormData.notes}
                  onChange={(e) => setBatchFormData({ ...batchFormData, notes: e.target.value })}
                  placeholder="Catatan penyerahan dari dinkes, syarat, dll..."
                  className="input-field w-full text-xs py-2 bg-white dark:bg-[#20232E] text-slate-900 dark:text-slate-100 border border-black/20 dark:border-white/15"
                />
              </div>

              <div className="pt-3 border-t-2 border-black/10 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsBatchModalOpen(false)}
                  className="btn btn-secondary text-xs py-2 px-4 border border-black/20 dark:border-white/15 font-bold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="btn text-xs py-2 px-5 bg-[#FACC15] hover:bg-yellow-400 text-black font-black border border-black/20 dark:border-white/15 shadow-xs cursor-pointer"
                >
                  Simpan &amp; Aktifkan Batch
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 5. Modal: Bagikan Voucher ke Anggota / Warga Luar */}
      {isDistributeModalOpen && (
        <div className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-150">
          <div className="w-full max-w-lg bg-white dark:bg-[#151824] border border-black/15 dark:border-white/10 shadow-2xl rounded-2xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="px-5 py-4 bg-[#DC2626] text-white border-b border-red-700/60 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Gift size={20} className="text-[#FACC15]" />
                <h4 className="font-heading font-black text-sm sm:text-base uppercase">
                  Serahkan Voucher Jasra
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setIsDistributeModalOpen(false)}
                className="w-7 h-7 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center font-bold transition-colors cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleSaveDistribution} className="p-5 overflow-y-auto space-y-4">
              {/* Info Active Batch Remaining */}
              {activeBatch && (
                <div className="p-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-300/70 dark:border-amber-700/50 text-xs flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-bold text-slate-500 uppercase block">Batch Alokasi Aktif</span>
                    <strong className="font-heading font-black text-slate-900 dark:text-slate-100">
                      {activeBatch.batchName}
                    </strong>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[10px] bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700 font-black">
                      Sisa Masa Berlaku: {activeBatchRemaining.daysRemaining} Hari
                    </span>
                  </div>
                </div>
              )}

              {/* Target Type Selector */}
              <div>
                <label className="block text-xs font-black text-slate-700 dark:text-slate-300 uppercase mb-1.5">
                  Target Penerima Voucher
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDistFormData({ ...distFormData, recipientType: "MEMBER" })}
                    className={`py-2 px-3 rounded-xl text-xs font-heading font-black border border-black/20 dark:border-white/15 flex items-center justify-center gap-2 cursor-pointer transition-all ${
                      distFormData.recipientType === "MEMBER"
                        ? "bg-[#FACC15] text-[#111827] shadow-xs"
                        : "bg-white dark:bg-[#1A1D26] text-slate-700 dark:text-slate-300"
                    }`}
                  >
                    <UserCheck size={14} />
                    <span>Anggota Paguyuban</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDistFormData({ ...distFormData, recipientType: "NON_MEMBER", selectedMemberId: "" })}
                    className={`py-2 px-3 rounded-xl text-xs font-heading font-black border border-black/20 dark:border-white/15 flex items-center justify-center gap-2 cursor-pointer transition-all ${
                      distFormData.recipientType === "NON_MEMBER"
                        ? "bg-[#FACC15] text-[#111827] shadow-xs"
                        : "bg-white dark:bg-[#1A1D26] text-slate-700 dark:text-slate-300"
                    }`}
                  >
                    <UserX size={14} />
                    <span>Warga Luar Anggota</span>
                  </button>
                </div>
              </div>

              {/* If Target is Member: Searchable Member Combobox */}
              {distFormData.recipientType === "MEMBER" && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-black text-slate-700 dark:text-slate-300 uppercase">
                      Pilih Anggota Paguyuban
                    </label>
                    <span className="text-[10px] font-mono font-bold text-slate-500">
                      {membersList.length} Terdaftar
                    </span>
                  </div>

                  {distFormData.selectedMemberId && selectedMember ? (
                    /* Selected Member Preview Card */
                    <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-black/20 dark:border-white/15 dark:border-amber-500/60 shadow-xs flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {(selectedMember.profilePhoto || selectedMember.photoUrl) ? (
                          <img
                            src={selectedMember.profilePhoto || selectedMember.photoUrl}
                            alt={selectedMember.fullName}
                            className="w-10 h-10 rounded-full border border-black/20 dark:border-white/15 object-cover shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-full border border-black/20 dark:border-white/15 bg-[#FACC15] text-slate-950 flex items-center justify-center font-heading font-black text-sm shrink-0">
                            {(distFormData.recipientName || "AG").slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-heading font-black text-xs uppercase text-slate-900 dark:text-slate-100 truncate">
                              {distFormData.recipientName}
                            </span>
                            <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-black text-[#FACC15]">
                              CID: {distFormData.citizenId || "-"}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-400 flex items-center gap-2 mt-0.5">
                            <span>Telp: {distFormData.phone || "-"}</span>
                            <span>•</span>
                            {Boolean(selectedMember.voucherJasraReceived || selectedMember.voucherClaimedAt) ? (
                              <span className="text-amber-600 dark:text-amber-400 font-bold">Pernah Klaim Jasra</span>
                            ) : (
                              <span className="text-emerald-600 dark:text-emerald-400 font-bold">Belum Klaim Jasra</span>
                            )}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setDistFormData((prev) => ({
                            ...prev,
                            selectedMemberId: "",
                            recipientName: "",
                            citizenId: "",
                            phone: "",
                          }));
                          setIsMemberDropdownOpen(true);
                        }}
                        className="px-2.5 py-1 text-[11px] font-heading font-black rounded-md bg-white dark:bg-[#1A1D26] hover:bg-slate-100 text-slate-900 dark:text-slate-200 border border-black/20 dark:border-white/15 shadow-xs shrink-0 cursor-pointer active:translate-x-0.5 active:translate-y-0.5"
                      >
                        Ganti
                      </button>
                    </div>
                  ) : (
                    /* Search input + Dropdown list */
                    <div className="relative">
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                          <Search size={15} />
                        </div>
                        <input
                          type="text"
                          value={memberSearch}
                          onChange={(e) => {
                            setMemberSearch(e.target.value);
                            setIsMemberDropdownOpen(true);
                          }}
                          onFocus={() => setIsMemberDropdownOpen(true)}
                          placeholder="Ketik nama anggota atau Citizen ID..."
                          className="w-full pl-9 pr-9 py-2 text-xs font-bold rounded-xl border border-black/15 dark:border-white/10 bg-white dark:bg-[#20232E] text-slate-900 dark:text-slate-100 shadow-xs focus:outline-none focus:ring-2 focus:ring-[#FACC15]"
                        />
                        {memberSearch && (
                          <button
                            type="button"
                            onClick={() => setMemberSearch("")}
                            className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                          >
                            <X size={14} />
                          </button>
                        )}
                      </div>

                      {/* Dropdown list */}
                      {isMemberDropdownOpen && (
                        <div className="absolute left-0 right-0 z-20 mt-1 max-h-56 overflow-y-auto divide-y divide-black/10 dark:divide-white/10 border border-black/15 dark:border-white/10 rounded-xl overflow-hidden bg-white dark:bg-[#1A1D26] shadow-md">
                          {filteredMembersForPicker.length === 0 ? (
                            <div className="p-3 text-center text-xs text-slate-500 font-medium">
                              Tidak ada anggota yang cocok dengan "{memberSearch}"
                            </div>
                          ) : (
                            filteredMembersForPicker.map((m) => {
                              const isClaimed = Boolean(m.voucherJasraReceived || m.voucherClaimedAt);
                              return (
                                <button
                                  key={m.id}
                                  type="button"
                                  onClick={() => handleSelectMember(m)}
                                  className="w-full text-left p-2.5 hover:bg-amber-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2.5 transition-colors cursor-pointer group"
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    {(m.profilePhoto || m.photoUrl) ? (
                                      <img
                                        src={m.profilePhoto || m.photoUrl}
                                        alt=""
                                        className="w-7 h-7 rounded-full border border-black/15 dark:border-white/15 object-cover shrink-0"
                                      />
                                    ) : (
                                      <div className="w-7 h-7 rounded-full border border-amber-400/70 bg-[#FACC15] text-slate-950 flex items-center justify-center font-heading font-black text-[10px] shrink-0">
                                        {(m.fullName || "AG").slice(0, 2).toUpperCase()}
                                      </div>
                                    )}
                                    <div className="min-w-0">
                                      <div className="font-heading font-black text-xs uppercase text-slate-900 dark:text-slate-100 truncate group-hover:text-[#DC2626] dark:group-hover:text-[#FACC15]">
                                        {m.fullName}
                                      </div>
                                      <div className="text-[10px] text-slate-500 font-mono">
                                        CID: {m.icNumber || "-"} {m.callsign ? `• "${m.callsign}"` : ""}
                                      </div>
                                    </div>
                                  </div>
                                  <span
                                    className={`text-[9px] font-bold px-1.5 py-0.5 rounded-md border shrink-0 ${
                                      isClaimed
                                        ? "bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700"
                                        : "bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700"
                                    }`}
                                  >
                                    {isClaimed ? "Pernah Klaim" : "Belum Klaim"}
                                  </span>
                                </button>
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* If Target is Non-Member: KTP Upload with OCR */}
              {distFormData.recipientType === "NON_MEMBER" && (
                <div className="space-y-3">
                  {/* Notice */}
                  <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border-2 border-amber-300 dark:border-amber-700/50 text-xs text-amber-900 dark:text-amber-200">
                    Penyaluran jatah voucher Jasra (<strong>10 Tritmen • 10 Pingsan</strong>) untuk warga umum di luar anggota paguyuban. Cukup unggah foto KTP IC untuk scan otomatis.
                  </div>

                  {/* KTP Photo Upload / OCR Zone */}
                  <div>
                    <label className="block text-xs font-black uppercase text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
                      <ScanLine size={14} className="text-[#DC2626]" />
                      <span>Foto KTP IC Warga &amp; Scan Otomatis (OCR)</span>
                    </label>

                    {distFormData.ktpPhoto ? (
                      <div className="flex flex-col gap-2.5 p-3 rounded-xl border border-black/15 dark:border-white/15 bg-slate-50 dark:bg-[#1C202C]">
                        {/* Large Readable KTP Preview (Click to Zoom Full-Screen) */}
                        <div
                          onClick={() =>
                            setKtpLightbox({
                              url: distFormData.ktpPhoto,
                              title: `Pratinjau KTP IC${distFormData.recipientName ? ` - ${distFormData.recipientName}` : ""}`,
                              subtitle: distFormData.citizenId ? `CID Terdeteksi: ${distFormData.citizenId}` : "Klik di luar foto untuk menutup",
                            })
                          }
                          className="relative w-full h-48 sm:h-56 rounded-xl border border-black/15 dark:border-white/15 overflow-hidden bg-slate-950 flex items-center justify-center cursor-pointer group shadow-xs"
                          title="Klik untuk memperbesar KTP layar penuh"
                        >
                          <img
                            src={distFormData.ktpPhoto}
                            alt="KTP Preview"
                            className="w-full h-full object-contain"
                          />
                          <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/95 text-slate-950 font-heading font-black text-xs shadow-md">
                              <ZoomIn size={14} />
                              <span>Perbesar KTP</span>
                            </span>
                          </div>
                        </div>

                        {/* Status & Controls Row */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                          <div className="flex flex-col gap-0.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-heading font-black text-emerald-600 dark:text-emerald-400">
                                {isScanningOcr
                                  ? `Memindai KTP (${ocrProgress > 0 ? `${ocrProgress}%` : "AI Vision"}...)`
                                  : ocrSource === "gemini-ai"
                                  ? "✓ KTP Terbaca (AI Vision)"
                                  : "✓ Foto KTP Siap Disimpan"}
                              </span>
                              {isScanningOcr && (
                                <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping" />
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500">
                              {isScanningOcr
                                ? "Membaca First Name, Last Name & Citizen ID secara detail..."
                                : "Klik foto KTP di atas untuk perbesar & cocokkan ejaan."}
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setKtpLightbox({
                                  url: distFormData.ktpPhoto,
                                  title: `Pratinjau KTP IC${distFormData.recipientName ? ` - ${distFormData.recipientName}` : ""}`,
                                  subtitle: distFormData.citizenId ? `CID Terdeteksi: ${distFormData.citizenId}` : "",
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300 font-bold text-[10px] border border-blue-300 dark:border-blue-700 cursor-pointer"
                            >
                              <ZoomIn size={11} />
                              <span>Perbesar</span>
                            </button>
                            <label className="cursor-pointer px-2.5 py-1 rounded-md bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 font-bold text-[10px] border border-black/15 dark:border-white/15">
                              Ganti
                              <input
                                type="file"
                                accept="image/*"
                                onChange={handleKtpUpload}
                                className="hidden"
                              />
                            </label>
                            <button
                              type="button"
                              disabled={isScanningOcr}
                              onClick={() => runJasraKtpOcr(rawKtpFileRef.current || distFormData.ktpPhoto)}
                              className="px-2.5 py-1 rounded-md bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/60 dark:hover:bg-amber-900/60 text-amber-900 dark:text-amber-200 font-bold text-[10px] border border-amber-300 dark:border-amber-700 cursor-pointer disabled:opacity-50"
                            >
                              Scan Ulang
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                rawKtpFileRef.current = null;
                                setOcrSource("");
                                setOcrProgress(0);
                                setDistFormData((prev) => ({
                                  ...prev,
                                  ktpPhoto: "",
                                  cidCandidates: [],
                                }));
                              }}
                              className="px-2.5 py-1 rounded-md text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 font-bold text-[10px] cursor-pointer"
                            >
                              Hapus
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <label className="flex flex-col items-center justify-center p-4 rounded-xl border-2 border-dashed border-black/40 dark:border-white/20 bg-slate-50 dark:bg-[#1A1D27] hover:bg-amber-50 dark:hover:bg-[#202533] cursor-pointer transition-colors text-center group">
                        <ScanLine size={24} className="text-slate-400 group-hover:text-[#DC2626] transition-colors mb-1" />
                        <span className="font-heading font-black text-xs text-slate-800 dark:text-slate-200">
                          Klik untuk Unggah Foto KTP IC Warga
                        </span>
                        <span className="text-[10px] text-slate-500 mt-0.5">
                          Otomatis memindai First Name, Last Name &amp; Citizen ID via AI Vision
                        </span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleKtpUpload}
                          className="hidden"
                        />
                      </label>
                    )}
                  </div>
                </div>
              )}

              {/* Recipient Details */}
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-black text-slate-700 dark:text-slate-300 uppercase mb-1">
                    Nama Lengkap Penerima <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={distFormData.recipientName}
                    onChange={(e) => setDistFormData({ ...distFormData, recipientName: e.target.value.toUpperCase() })}
                    placeholder="Nama lengkap warga / IC..."
                    className="input-field w-full text-xs font-bold py-2 bg-white dark:bg-[#20232E] text-slate-900 dark:text-slate-100 border border-black/20 dark:border-white/15"
                  />
                </div>
                <div className={distFormData.recipientType === "NON_MEMBER" ? "col-span-2" : ""}>
                  <label className="block text-xs font-black text-slate-700 dark:text-slate-300 uppercase mb-1">
                    No. IC / KTP (CID)
                  </label>
                  <input
                    type="text"
                    value={distFormData.citizenId}
                    onChange={(e) => setDistFormData({ ...distFormData, citizenId: e.target.value.toUpperCase() })}
                    placeholder="Contoh: J0RTP9DO"
                    className="input-field w-full text-xs font-mono font-bold py-2 bg-white dark:bg-[#20232E] text-slate-900 dark:text-slate-100 border border-black/20 dark:border-white/15"
                  />
                  {distFormData.cidCandidates && distFormData.cidCandidates.length > 1 && (
                    <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
                      <span className="text-[10px] text-slate-500 font-mono">Pilihan OCR:</span>
                      {distFormData.cidCandidates.map((cand) => (
                        <button
                          key={cand}
                          type="button"
                          onClick={() =>
                            setDistFormData((prev) => ({
                              ...prev,
                              citizenId: cand.toUpperCase(),
                            }))
                          }
                          className="px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/70 dark:hover:bg-amber-900 text-amber-900 dark:text-amber-200 border border-amber-400 cursor-pointer"
                        >
                          {cand}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {distFormData.recipientType === "MEMBER" && (
                  <>
                    <div>
                      <label className="block text-xs font-black text-slate-700 dark:text-slate-300 uppercase mb-1">
                        Nomor Telepon / HP
                      </label>
                      <input
                        type="text"
                        value={distFormData.phone}
                        onChange={(e) => setDistFormData({ ...distFormData, phone: e.target.value })}
                        placeholder="Contoh: 555-0192"
                        className="input-field w-full text-xs font-mono font-bold py-2 bg-white dark:bg-[#20232E] text-slate-900 dark:text-slate-100 border border-black/20 dark:border-white/15"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-xs font-black text-slate-700 dark:text-slate-300 uppercase mb-1">
                        Catatan / Keperluan (Opsional)
                      </label>
                      <input
                        type="text"
                        value={distFormData.notes}
                        onChange={(e) => setDistFormData({ ...distFormData, notes: e.target.value })}
                        placeholder="Contoh: Warga Paleto Bay / Rekomendasi RT..."
                        className="input-field w-full text-xs py-2 bg-white dark:bg-[#20232E] text-slate-900 dark:text-slate-100 border border-black/20 dark:border-white/15"
                      />
                    </div>
                  </>
                )}
              </div>

              {/* Jatah Voucher yang Diberikan */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-black/20 dark:border-white/15">
                <div className="text-xs font-black uppercase text-slate-800 dark:text-slate-200 mb-2 flex items-center justify-between">
                  <span>Jumlah Voucher yang Diserahkan</span>
                  <span className="text-[10px] font-mono font-bold text-slate-500">Standar: 10T + 10P</span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-[#DC2626] uppercase mb-1">
                      Voucher Treatment
                    </label>
                    <input
                      type="number"
                      min="0"
                      max={activeBatchMetrics.remainingTreatment || 500}
                      required
                      value={distFormData.treatmentCount}
                      onChange={(e) => setDistFormData({ ...distFormData, treatmentCount: e.target.value })}
                      className="input-field w-full text-sm font-mono font-black py-1.5 bg-white dark:bg-[#20232E] text-slate-900 dark:text-slate-100 border border-black/20 dark:border-white/15"
                    />
                    <span className="text-[10px] text-slate-500">Tersedia: {activeBatchMetrics.remainingTreatment}</span>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#FACC15] uppercase mb-1">
                      Voucher Pingsan
                    </label>
                    <input
                      type="number"
                      min="0"
                      max={activeBatchMetrics.remainingPingsan || 500}
                      required
                      value={distFormData.pingsanCount}
                      onChange={(e) => setDistFormData({ ...distFormData, pingsanCount: e.target.value })}
                      className="input-field w-full text-sm font-mono font-black py-1.5 bg-white dark:bg-[#20232E] text-slate-900 dark:text-slate-100 border border-black/20 dark:border-white/15"
                    />
                    <span className="text-[10px] text-slate-500">Tersedia: {activeBatchMetrics.remainingPingsan}</span>
                  </div>
                </div>
              </div>

              {/* Duplicate Claim Warning in Active Batch */}
              {duplicateInActiveBatch && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-400 dark:border-red-700 text-xs text-red-950 dark:text-red-200 flex items-start gap-2.5">
                  <AlertTriangle size={16} className="text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                  <div className="space-y-0.5 leading-relaxed">
                    <strong className="block font-heading font-black uppercase text-red-700 dark:text-red-300">
                      Peringatan: Klaim Ganda Terdeteksi!
                    </strong>
                    <span>
                      <strong>{duplicateInActiveBatch.recipientName}</strong>{" "}
                      {duplicateInActiveBatch.citizenId && duplicateInActiveBatch.citizenId !== "-"
                        ? `(CID: ${duplicateInActiveBatch.citizenId})`
                        : ""}{" "}
                      sudah menerima jatah <strong>{duplicateInActiveBatch.treatmentCount}T • {duplicateInActiveBatch.pingsanCount}P</strong> pada gelombang aktif ini ({formatJasraShortDate(duplicateInActiveBatch.givenAt)}).
                    </span>
                  </div>
                </div>
              )}

              {/* Dynamic Remaining Warning */}
              <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-400/70 dark:border-emerald-700 text-xs text-emerald-900 dark:text-emerald-200">
                <strong>Masa Berlaku:</strong> Penerima voucher akan aktif dengan <strong>sisa masa berlaku {activeBatchRemaining.daysRemaining} hari</strong> (berakhir pada {formatJasraShortDate(activeBatchRemaining.expiresAt)} sesuai jadwal batch pemerintah).
              </div>

              <div className="pt-3 border-t border-black/10 dark:border-white/10 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsDistributeModalOpen(false)}
                  className="py-2 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/5 dark:hover:bg-white/10 text-slate-700 dark:text-slate-300 border border-black/10 dark:border-white/10 text-xs font-heading font-bold uppercase cursor-pointer transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={Boolean(duplicateInActiveBatch) || isScanningOcr}
                  className="py-2 px-5 rounded-xl bg-[#FACC15] hover:bg-yellow-400 text-slate-950 font-heading font-black text-xs uppercase border border-amber-400/80 shadow-sm cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-all"
                >
                  {duplicateInActiveBatch ? "Sudah Pernah Klaim" : "Simpan & Serahkan Voucher"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 6. Modal: Edit Data Penerima Voucher Jasra (Nama, CID, Jatah Voucher) */}
      {editingDist && (
        <div
          className="fixed inset-0 z-[130] bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-150"
          onClick={() => setEditingDist(null)}
        >
          <div
            className="w-full max-w-lg bg-white dark:bg-[#151824] border border-black/15 dark:border-white/10 shadow-2xl rounded-2xl overflow-hidden flex flex-col max-h-[92vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-slate-900 text-white border-b border-black/15 dark:border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Pencil size={18} className="text-[#FACC15]" />
                <div>
                  <h4 className="font-heading font-black text-sm sm:text-base uppercase leading-tight">
                    Edit Penerima Voucher Jasra
                  </h4>
                  <span className="text-[10px] font-mono text-slate-300">
                    {editingDist.recipientType === "MEMBER" ? "Anggota Paguyuban" : "Warga Luar Anggota"} • {editingDist.batchName || "Batch Aktif"}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingDist(null)}
                className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleSaveEditDistribution} className="p-5 overflow-y-auto space-y-4">
              {/* Saved KTP Preview if available for easy visual comparison */}
              {editingDist.ktpPhoto && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-heading font-black uppercase text-slate-600 dark:text-slate-400">
                      Foto KTP Tersimpan (Klik untuk Perbesar)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setKtpLightbox({
                          url: editingDist.ktpPhoto,
                          title: `KTP IC - ${editFormData.recipientName || editingDist.recipientName}`,
                          subtitle: `CID: ${editFormData.citizenId || editingDist.citizenId || "-"}`,
                        })
                      }
                      className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      <ZoomIn size={12} />
                      <span>Perbesar Layar Penuh</span>
                    </button>
                  </div>
                  <div
                    onClick={() =>
                      setKtpLightbox({
                        url: editingDist.ktpPhoto,
                        title: `KTP IC - ${editFormData.recipientName || editingDist.recipientName}`,
                        subtitle: `CID: ${editFormData.citizenId || editingDist.citizenId || "-"}`,
                      })
                    }
                    className="relative w-full h-44 sm:h-52 rounded-xl border border-black/15 dark:border-white/15 overflow-hidden bg-slate-950 flex items-center justify-center cursor-pointer group"
                  >
                    <img
                      src={editingDist.ktpPhoto}
                      alt="Foto KTP Penerima"
                      className="w-full h-full object-contain"
                    />
                    <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/95 text-slate-950 font-heading font-black text-xs shadow-md">
                        <ZoomIn size={14} />
                        <span>Perbesar KTP</span>
                      </span>
                    </div>
                  </div>
                </div>
              )}

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-black text-slate-700 dark:text-slate-300 uppercase mb-1">
                    Nama Lengkap Penerima <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={editFormData.recipientName}
                    onChange={(e) =>
                      setEditFormData((prev) => ({
                        ...prev,
                        recipientName: e.target.value.toUpperCase(),
                      }))
                    }
                    placeholder="Nama lengkap warga / IC..."
                    className="input-field w-full text-xs font-bold py-2 bg-white dark:bg-[#20232E] text-slate-900 dark:text-slate-100 border border-black/15 dark:border-white/15 rounded-xl"
                  />
                </div>

                <div>
                  <label className="block text-xs font-black text-slate-700 dark:text-slate-300 uppercase mb-1">
                    No. IC / KTP (CID)
                  </label>
                  <input
                    type="text"
                    value={editFormData.citizenId}
                    onChange={(e) =>
                      setEditFormData((prev) => ({
                        ...prev,
                        citizenId: e.target.value.toUpperCase(),
                      }))
                    }
                    placeholder="Contoh: J0RTP9DO"
                    className="input-field w-full text-xs font-mono font-bold py-2 bg-white dark:bg-[#20232E] text-slate-900 dark:text-slate-100 border border-black/15 dark:border-white/15 rounded-xl"
                  />
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-black/10 dark:border-white/10">
                  <div className="text-xs font-black uppercase text-slate-800 dark:text-slate-200 mb-2 flex items-center justify-between">
                    <span>Jatah Voucher</span>
                    <span className="text-[10px] font-mono text-slate-500">
                      Selisih otomatis menyesuaikan stok batch
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-[#DC2626] uppercase mb-1">
                        Voucher Treatment
                      </label>
                      <input
                        type="number"
                        min="0"
                        required
                        value={editFormData.treatmentCount}
                        onChange={(e) =>
                          setEditFormData((prev) => ({
                            ...prev,
                            treatmentCount: e.target.value,
                          }))
                        }
                        className="input-field w-full text-sm font-mono font-black py-1.5 bg-white dark:bg-[#20232E] text-slate-900 dark:text-slate-100 border border-black/15 dark:border-white/15 rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-amber-600 dark:text-[#FACC15] uppercase mb-1">
                        Voucher Pingsan
                      </label>
                      <input
                        type="number"
                        min="0"
                        required
                        value={editFormData.pingsanCount}
                        onChange={(e) =>
                          setEditFormData((prev) => ({
                            ...prev,
                            pingsanCount: e.target.value,
                          }))
                        }
                        className="input-field w-full text-sm font-mono font-black py-1.5 bg-white dark:bg-[#20232E] text-slate-900 dark:text-slate-100 border border-black/15 dark:border-white/15 rounded-xl"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-black/10 dark:border-white/10 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingDist(null)}
                  className="py-2 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/5 dark:hover:bg-white/10 text-slate-700 dark:text-slate-300 border border-black/10 dark:border-white/10 font-heading font-bold text-xs uppercase cursor-pointer transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingEdit}
                  className="py-2 px-5 rounded-xl bg-[#FACC15] hover:bg-yellow-400 text-slate-950 border border-amber-400/80 font-heading font-black text-xs uppercase shadow-sm cursor-pointer disabled:opacity-50 transition-all"
                >
                  {isSavingEdit ? "Menyimpan..." : "Simpan Perubahan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 7. Full-Screen KTP Lightbox Preview Modal */}
      {ktpLightbox && (
        <div
          className="fixed inset-0 z-[150] bg-black/90 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 animate-in fade-in duration-150"
          onClick={() => setKtpLightbox(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-4xl bg-white dark:bg-[#161820] border border-black/15 dark:border-white/10 rounded-2xl shadow-2xl p-4 sm:p-5 flex flex-col gap-3 text-slate-900 dark:text-slate-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-black/10 dark:border-white/10">
              <div>
                <h4 className="font-heading font-black text-sm uppercase text-slate-900 dark:text-slate-100">
                  {ktpLightbox.title || "Pratinjau KTP IC"}
                </h4>
                {ktpLightbox.subtitle && (
                  <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                    {ktpLightbox.subtitle}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setKtpLightbox(null)}
                className="w-8 h-8 rounded-xl border border-black/10 dark:border-white/10 flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="max-h-[76vh] overflow-hidden rounded-xl border border-black/10 dark:border-white/10 flex items-center justify-center bg-black">
              <img
                src={ktpLightbox.url}
                alt={ktpLightbox.title || "KTP IC"}
                className="w-full h-full object-contain max-h-[76vh]"
              />
            </div>

            <div className="flex items-center justify-end">
              <button
                type="button"
                onClick={() => setKtpLightbox(null)}
                className="py-2 px-4 rounded-xl bg-[#FACC15] hover:bg-yellow-400 text-slate-950 border border-amber-400 font-heading font-black text-xs uppercase shadow-sm cursor-pointer"
              >
                Tutup Pratinjau
              </button>
            </div>
          </div>
        </div>
      )}

      <BrutalistConfirmModal
        isOpen={confirmModalState.isOpen}
        title={confirmModalState.title}
        message={confirmModalState.message}
        confirmText={confirmModalState.confirmText}
        cancelText="Batal"
        variant={confirmModalState.variant}
        onConfirm={() => {
          if (typeof confirmModalState.onConfirm === "function") {
            confirmModalState.onConfirm();
          }
        }}
        onClose={() =>
          setConfirmModalState((prev) => ({ ...prev, isOpen: false, onConfirm: null }))
        }
      />
    </div>
  );
}
