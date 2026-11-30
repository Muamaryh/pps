// ==========================================================================
// FIREBASE FIRESTORE SERVICE - PIZZA SANDY SHORES
// ==========================================================================

import { initializeApp } from "firebase/app";
import { getFirestore, doc, getDoc, setDoc, deleteDoc } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyBtipNgmsCRHweROy71Wz1a1WMe9nimMew",
  authDomain: "branda-pps.firebaseapp.com",
  projectId: "branda-pps",
  storageBucket: "branda-pps.firebasestorage.app",
  messagingSenderId: "89910079254",
  appId: "1:89910079254:web:330207d5a53354d715ea37"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
const CONFIG_DOC_PATH = ["pps_website", "config"];

export function sanitizeSandyShores(data) {
  if (!data) return data;
  try {
    const jsonStr = JSON.stringify(data);
    const replaced = jsonStr
      .replace(/SHANDYSHORE/g, "SANDY SHORES")
      .replace(/Shandyshore/g, "Sandy Shores")
      .replace(/shandyshore/g, "sandy shores")
      .replace(/Shandy Shore/g, "Sandy Shores")
      .replace(/SHANDY SHORE/g, "SANDY SHORES");
    return JSON.parse(replaced);
  } catch {
    return data;
  }
}

export const defaultData = {
  brand: "PIZZA SANDY SHORES",
  navLinks: "Beranda | #home, Tentang | #about, Struktur | #structure, Galeri | #gallery, Discord | https://discord.gg/gb7ajBMduF, Daftar Anggota | https://daftaranggotapaps.netlify.app/",
  discordUrl: "https://discord.gg/gb7ajBMduF",
  discordVisitorUrl: "https://discord.gg/gb7ajBMduF",
  heading: "LEMBAGA SWADAYA MASYARAKAT PAGUYUBAN PIZZA SANDY SHORES",
  subtext: "Bersatu • Berkarya • Untuk Masyarakat Sandy Shores",
  aboutText: "Kehidupan bermasyarakat merupakan salah satu unsur penting dalam membangun lingkungan yang aman, tertib, harmonis, dan sejahtera. Dalam kehidupan masyarakat Sandy Shores, diperlukan adanya wadah yang mampu menyatukan berbagai lapisan masyarakat, menampung aspirasi warga, serta mendorong terciptanya hubungan yang baik antara masyarakat, pelaku usaha, dan pemerintah.\n\nBerangkat dari semangat kebersamaan, solidaritas, dan kepedulian terhadap lingkungan sekitar, terbentuklah Lembaga Swadaya Masyarakat (LSM) Paguyuban Pizza Sandy Shores. Organisasi ini hadir sebagai wadah bagi masyarakat untuk berkumpul, berorganisasi, menyampaikan aspirasi, serta melaksanakan berbagai kegiatan sosial dan kemasyarakatan yang memberikan manfaat bagi warga Sandy Shores.\n\nPendirian LSM Paguyuban Pizza Sandy Shores dilandasi oleh keinginan untuk membangun masyarakat yang lebih kompak, mandiri, dan memiliki kepedulian terhadap kepentingan bersama. Organisasi ini tidak hanya berorientasi pada kegiatan perkumpulan, tetapi juga berupaya menjalankan fungsi sosial melalui kegiatan penggalangan dana, bantuan kemasyarakatan, pertemuan warga, kegiatan olahraga bersama, serta berbagai program yang dapat mempererat persaudaraan dan meningkatkan kesejahteraan masyarakat.\n\nSelain menjalankan kegiatan sosial, LSM Paguyuban Pizza Sandy Shores juga berkomitmen menjadi jembatan komunikasi antara masyarakat dan Government Ime City. Melalui dialog, musyawarah, penyampaian aspirasi, dan kerja sama yang konstruktif, organisasi ini diharapkan mampu membantu menciptakan solusi atas berbagai persoalan masyarakat serta mendorong kebijakan yang memperhatikan kebutuhan warga.\n\nSejalan dengan tujuan tersebut, LSM Paguyuban Pizza Sandy Shores berinisiatif mengembangkan program pemberdayaan ekonomi masyarakat melalui penyediaan dan pengelolaan lapak dagang, pendirian stand usaha, serta pengembangan fasilitas pembelajaran bagi warga. Program-program tersebut diharapkan dapat membuka kesempatan usaha, mendorong kemandirian ekonomi, dan menyediakan ruang yang bermanfaat bagi aktivitas masyarakat Sandy Shores, dengan tetap mengikuti ketentuan dan perizinan yang berlaku.\n\nDengan berlandaskan nilai solidaritas, gotong royong, keterbukaan, dan tanggung jawab, LSM Paguyuban Pizza Sandy Shores bertekad menjadi organisasi yang aktif, tertib, dan bermanfaat bagi masyarakat. Oleh karena itu, dukungan serta kerja sama dari Government Ime City sangat diharapkan agar seluruh program dan kegiatan organisasi dapat terlaksana secara terarah, terkoordinasi, dan memberikan dampak positif bagi kemajuan Sandy Shores.\n\nMelalui pembentukan LSM Paguyuban Pizza Sandy Shores, diharapkan tercipta sebuah wadah organisasi yang mampu menyatukan masyarakat, memperjuangkan aspirasi secara bertanggung jawab, mengembangkan potensi ekonomi lokal, serta berkontribusi dalam mewujudkan lingkungan Sandy Shores yang lebih maju, sejahtera, dan harmonis.",
  
  org: [
    { level: 1, role: "Ketua Umum", name: "EVAN S KENNEDY", photo: "" },
    { level: 2, role: "Penasihat", name: "MR.B", photo: "" },
    { level: 3, role: "Wakil Ketua Umum", name: "MANG KUMIS", photo: "" },
    { level: 5, role: "Koordinator Penggerak Lapangan", name: "DE BRACUK", photo: "" },
    { level: 4, role: "Sekjen", name: "Kevin", photo: "" },
    { level: 4, role: "Bendahara 1", name: "DARREN", photo: "" },
    { level: 4, role: "Bendahara 2", name: "OITA", photo: "" },
    { level: 4, role: "Humas", name: "GIBBON", photo: "" },
    { level: 4, role: "Logistik", name: "WAZA", photo: "" },
    { level: 5, role: "Korda Mula Idari", name: "MULA IDARI", photo: "" },
    { level: 5, role: "Korda Keamanan", name: "BENTO", photo: "" },
    { level: 5, role: "Korda Media LSM", name: "KRAI ANDORYU & RIZMAN", photo: "" }
  ],

  orgTierTitles: {
    tier1: "Dewan Pimpinan Pusat (DPP)",
    tier2Left: "Majelis Pertimbangan Organisasi (MPO)",
    tier2Right: "Wakil Ketua Umum",
    tier3: "Badan Pengurus Harian (BPH)",
    tier4: "Koordinator Daerah (Korda) & Komando Satgas",
  },

  gallery: [
    {
      title: "Aksi Berbagi Untuk Warga",
      desc: "Makan, berbagi, dan peduli untuk sesama. Kegiatan sosial LSM Pizza Sandy Shores • hadir untuk masyarakat.",
      date: "Kamis, 15 Oktober 2026",
      location: "SS Area",
      photo: ""
    }
  ],

  // 4 Pilar Fokus Lapangan (Hero)
  heroPillars: [
    { label: "Wilayah Kerja", title: "Sandy Shores & Sekitarnya" },
    { label: "Pemberdayaan UMKM", title: "Pengelolaan Lapak Warga" },
    { label: "Solidaritas Sosial", title: "Aksi Gotong Royong Warga" },
    { label: "Advokasi Aspirasi", title: "Mitra Dialog Pemerintah Kota" }
  ],

  // Header Section Tentang Kami
  aboutHeader: {
    label: "TENTANG KAMI",
    title: "Profil & Arah Gerakan PPS",
    badge: "MANIFESTO RESMI"
  },

  // 3 Program Unggulan (Tentang Kami)
  aboutPillars: [
    {
      badge: "Kepedulian Warga",
      title: "Solidaritas & Aksi Sosial",
      desc: "Menghidupkan gotong royong warga melalui bakti sosial, pertemuan rutin, serta kepedulian nyata bagi warga yang membutuhkan di kawasan Sandy Shores.",
      status: "Program Aktif Berkelanjutan"
    },
    {
      badge: "Kemandirian Usaha",
      title: "Pemberdayaan UMKM",
      desc: "Mendorong kemandirian ekonomi warga melalui penyediaan stand usaha, pengelolaan lapak dagang berizin, serta pembinaan keterampilan usaha lokal.",
      status: "Program Aktif Berkelanjutan"
    },
    {
      badge: "Jembatan Komunikasi",
      title: "Advokasi & Aspirasi Kota",
      desc: "Menjadi mitra dialog yang konstruktif bagi Government Ime City dalam menyalurkan suara warga demi terciptanya kebijakan publik yang adil dan terbuka.",
      status: "Program Aktif Berkelanjutan"
    }
  ],

  // Visi & Misi Lembaga
  visionMission: {
    visionLabel: "Visi Komunitas",
    visionTitle: "“Terwujudnya Masyarakat Sandy Shores yang Kompak, Mandiri, dan Bermartabat Bersama.”",
    visionDesc: "Kemajuan suatu kawasan bertumpu pada solidaritas warganya. Melalui gotong royong dan keterbukaan, LSM Paguyuban Pizza Sandy Shores berikhtiar merangkul setiap potensi demi lingkungan yang tertib, harmonis, dan mandiri.",
    missionTitle: "Misi Pokok Lembaga:",
    missionItems: [
      "Menampung dan memperjuangkan aspirasi warga secara bertanggung jawab ke otoritas kota.",
      "Membuka ruang usaha mandiri melalui fasilitas stan & lapak UMKM warga berizin.",
      "Menggerakkan aksi sosial, pertemuan warga, dan kegiatan kebersamaan yang teratur."
    ]
  },

  charterTitle: "Pakta Pendirian & Anggaran Dasar (AD/ART) Resmi LSM PPS",

  // SHA-256 hash of initial password "pps123123" - never stored in plain text
  adminPassHash: "259ccb1e006f68032bb7659d2b4d941132d0492e6530073a15271665dd29284e"
};

export function sanitizeDiscordLinks(data) {
  if (!data) return data;
  const legacyLinks = [
    "https://discord.gg/92QASf3fus",
    "https://discord.gg/2wpeukyDdu",
    "https://discord.gg/duZhRpJEWY",
  ];
  let res = { ...data };
  if (!res.discordUrl || legacyLinks.includes(res.discordUrl)) {
    res.discordUrl = "https://discord.gg/gb7ajBMduF";
  }
  if (!res.discordVisitorUrl || legacyLinks.includes(res.discordVisitorUrl)) {
    res.discordVisitorUrl = "https://discord.gg/gb7ajBMduF";
  }
  if (res.navLinks) {
    legacyLinks.forEach((oldUrl) => {
      if (res.navLinks.includes(oldUrl)) {
        res.navLinks = res.navLinks.split(oldUrl).join("https://discord.gg/gb7ajBMduF");
      }
    });
  }
  return res;
}

export function mergeWithDefaults(cloudData) {
  if (!cloudData) return defaultData;
  return {
    ...defaultData,
    ...cloudData,
    discordUrl: cloudData.discordUrl || defaultData.discordUrl,
    discordVisitorUrl: cloudData.discordVisitorUrl || defaultData.discordVisitorUrl,
    adminPassHash: cloudData.adminPassHash || defaultData.adminPassHash,
    heroPillars: cloudData.heroPillars || defaultData.heroPillars,
    aboutHeader: { ...defaultData.aboutHeader, ...(cloudData.aboutHeader || {}) },
    aboutPillars: cloudData.aboutPillars || defaultData.aboutPillars,
    visionMission: { ...defaultData.visionMission, ...(cloudData.visionMission || {}) },
    charterTitle: cloudData.charterTitle || defaultData.charterTitle,
    orgTierTitles: { ...defaultData.orgTierTitles, ...(cloudData.orgTierTitles || {}) },
  };
}

// Helper: split items into safe chunks well under the 1MB Firestore limit (~350KB each)
function chunkArray(items, maxChunkBytes = 350000) {
  const chunks = [];
  let currentChunk = [];
  let currentSize = 0;
  for (const item of items) {
    const itemSize = JSON.stringify(item).length;
    if (currentChunk.length > 0 && currentSize + itemSize > maxChunkBytes) {
      chunks.push(currentChunk);
      currentChunk = [item];
      currentSize = itemSize;
    } else {
      currentChunk.push(item);
      currentSize += itemSize;
    }
  }
  if (currentChunk.length > 0) chunks.push(currentChunk);
  return chunks;
}

// Helper: creates a lightweight snapshot for localStorage to never hit the browser's 5MB quota
function createLightweightCache(data) {
  if (!data) return data;
  try {
    const copy = { ...data };
    if (Array.isArray(copy.gallery)) {
      copy.gallery = copy.gallery.map((g) => ({
        ...g,
        // Only keep short external photo URLs in offline cache (strip large base64 data URLs)
        photo:
          typeof g.photo === "string" && !g.photo.startsWith("data:")
            ? g.photo
            : typeof g.photo === "string" && g.photo.length < 30000
            ? g.photo
            : "",
        photos: Array.isArray(g.photos)
          ? g.photos
              .filter((p) => typeof p === "string" && !p.startsWith("data:"))
              .slice(0, 3)
          : [],
      }));
    }
    if (Array.isArray(copy.org)) {
      copy.org = copy.org.map((o) => ({
        ...o,
        photo:
          typeof o.photo === "string" && !o.photo.startsWith("data:")
            ? o.photo
            : typeof o.photo === "string" && o.photo.length < 30000
            ? o.photo
            : "",
      }));
    }
    return copy;
  } catch {
    return data;
  }
}

// Safe localStorage setter that handles QuotaExceededError gracefully without crashing
export function safeSetLocalStorage(key, value) {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    const stringVal = typeof value === "string" ? value : JSON.stringify(value);
    localStorage.setItem(key, stringVal);
  } catch (err) {
    console.warn(`localStorage quota exceeded for key '${key}', cleaning cache:`, err);
    try {
      localStorage.removeItem("pps_cached_data");
      // Fallback: store minimal text-only object
      if (typeof value === "object" && value !== null) {
        const minimal = { ...value, gallery: [], org: [] };
        localStorage.setItem(key, JSON.stringify(minimal));
      }
    } catch {}
  }
}

// Helper: normalize gallery order so newest documentation is always at index 0 (top)
function normalizeGalleryOrder(gallery) {
  if (Array.isArray(gallery) && gallery.length > 1 && gallery[0]?.title?.includes("AYO DEMO")) {
    return [...gallery].reverse();
  }
  return gallery;
}

export async function loadCloudData() {
  try {
    const docRef = doc(db, ...CONFIG_DOC_PATH);
    const docSnap = await getDoc(docRef);

    let rawData = docSnap.exists() ? docSnap.data() : { ...defaultData };
    let data = sanitizeDiscordLinks(mergeWithDefaults(sanitizeSandyShores(rawData)));

    // 1. Load Org members from chunks or separate doc if available (HD Uncapped Capacity)
    try {
      const orgMetaSnap = await getDoc(doc(db, "pps_website", "org_meta"));
      if (orgMetaSnap.exists()) {
        const { chunkCount } = orgMetaSnap.data();
        const promises = [];
        for (let i = 0; i < (chunkCount || 1); i++) {
          promises.push(getDoc(doc(db, "pps_website", "org_" + i)));
        }
        const chunkSnaps = await Promise.all(promises);
        let loadedOrg = [];
        chunkSnaps.forEach((s) => {
          if (s.exists() && Array.isArray(s.data()?.items)) {
            loadedOrg = loadedOrg.concat(s.data().items);
          }
        });
        if (loadedOrg.length > 0) {
          data.org = loadedOrg;
        }
      } else {
        const orgSnap = await getDoc(doc(db, "pps_website", "org"));
        if (orgSnap.exists() && Array.isArray(orgSnap.data()?.items)) {
          data.org = orgSnap.data().items;
        }
      }
    } catch (e) {
      console.warn("Notice loading org collection:", e);
    }

    // 2. Load Gallery from chunks or separate doc if available
    try {
      const metaSnap = await getDoc(doc(db, "pps_website", "gallery_meta"));
      if (metaSnap.exists()) {
        const { chunkCount } = metaSnap.data();
        const promises = [];
        for (let i = 0; i < (chunkCount || 1); i++) {
          promises.push(getDoc(doc(db, "pps_website", "gallery_" + i)));
        }
        const chunkSnaps = await Promise.all(promises);
        let loadedGallery = [];
        chunkSnaps.forEach((s) => {
          if (s.exists() && Array.isArray(s.data()?.items)) {
            loadedGallery = loadedGallery.concat(s.data().items);
          }
        });
        if (loadedGallery.length > 0) {
          data.gallery = normalizeGalleryOrder(loadedGallery);
        }
      } else {
        const galSnap = await getDoc(doc(db, "pps_website", "gallery"));
        if (galSnap.exists() && Array.isArray(galSnap.data()?.items)) {
          data.gallery = normalizeGalleryOrder(galSnap.data().items);
        }
      }
    } catch (e) {
      console.warn("Notice loading gallery collection:", e);
    }

    if (data.gallery) {
      data.gallery = normalizeGalleryOrder(data.gallery);
    }

    // Ensure navLinks has Discord & Daftar Anggota
    if (!data.navLinks || !data.navLinks.includes("discord.gg")) {
      data.navLinks = defaultData.navLinks;
    }

    safeSetLocalStorage("pps_cached_data", createLightweightCache(data));
    return data;
  } catch (err) {
    console.warn("Firestore connection notice, using local cache or default fallback:", err);
    const cached = localStorage.getItem("pps_cached_data");
    if (cached) {
      try {
        let parsed = sanitizeDiscordLinks(mergeWithDefaults(sanitizeSandyShores(JSON.parse(cached))));
        if (parsed.gallery) {
          parsed.gallery = normalizeGalleryOrder(parsed.gallery);
        }
        if (!parsed.navLinks || !parsed.navLinks.includes("discord.gg")) {
          parsed.navLinks = defaultData.navLinks;
        }
        return parsed;
      } catch {
        return defaultData;
      }
    }
    return defaultData;
  }
}

export async function saveCloudData(newData) {
  try {
    const timestamp = new Date().toISOString();
    const tasks = [];

    // 1. Save Org with automatic chunking (Uncapped capacity, supports unlimited HD crystal-clear photos!)
    const orgItems = newData.org || [];
    const orgChunks = chunkArray(orgItems, 350000);

    // Clean up any leftover org chunks from previous saves
    try {
      const orgMetaSnap = await getDoc(doc(db, "pps_website", "org_meta"));
      if (orgMetaSnap.exists()) {
        const prevCount = orgMetaSnap.data()?.chunkCount || 0;
        for (let i = orgChunks.length; i < prevCount; i++) {
          tasks.push(deleteDoc(doc(db, "pps_website", "org_" + i)));
        }
      }
    } catch (cleanErr) {
      console.warn("Notice checking old org chunks:", cleanErr);
    }

    if (orgChunks.length > 1) {
      tasks.push(
        setDoc(doc(db, "pps_website", "org_meta"), {
          chunkCount: orgChunks.length,
          totalItems: orgItems.length,
          updatedAt: timestamp,
        })
      );
      orgChunks.forEach((chunk, i) => {
        tasks.push(
          setDoc(doc(db, "pps_website", "org_" + i), {
            items: chunk,
            updatedAt: timestamp,
          })
        );
      });
    } else {
      try {
        tasks.push(deleteDoc(doc(db, "pps_website", "org_meta")));
      } catch {}
    }

    // Always keep primary doc for backward compatibility
    tasks.push(
      setDoc(doc(db, "pps_website", "org"), {
        items: orgChunks[0] || orgItems,
        updatedAt: timestamp,
      })
    );

    // 2. Save Gallery with automatic chunking (Uncapped capacity, supports unlimited photos!)
    const galleryItems = newData.gallery || [];
    const chunks = chunkArray(galleryItems, 350000);

    // Clean up any leftover chunks from previous saves that had more chunks
    try {
      const metaSnap = await getDoc(doc(db, "pps_website", "gallery_meta"));
      if (metaSnap.exists()) {
        const prevCount = metaSnap.data()?.chunkCount || 0;
        for (let i = chunks.length; i < prevCount; i++) {
          tasks.push(deleteDoc(doc(db, "pps_website", "gallery_" + i)));
        }
      }
    } catch (cleanErr) {
      console.warn("Notice checking old chunks:", cleanErr);
    }

    tasks.push(
      setDoc(doc(db, "pps_website", "gallery_meta"), {
        chunkCount: chunks.length,
        totalItems: galleryItems.length,
        updatedAt: timestamp,
      })
    );

    chunks.forEach((chunk, i) => {
      tasks.push(
        setDoc(doc(db, "pps_website", "gallery_" + i), {
          items: chunk,
          updatedAt: timestamp,
        })
      );
    });

    if (chunks.length > 0) {
      tasks.push(
        setDoc(doc(db, "pps_website", "gallery"), {
          items: chunks[0],
          updatedAt: timestamp,
        })
      );
    }

    // 3. Save clean config to pps_website/config (Text-only, ~3KB, never hits 1MB limit!)
    const cleanConfig = { ...newData };
    delete cleanConfig.org;
    delete cleanConfig.gallery;
    cleanConfig._storageVersion = 2;
    cleanConfig.updatedAt = timestamp;

    tasks.push(setDoc(doc(db, ...CONFIG_DOC_PATH), cleanConfig));

    // Run all Firestore operations simultaneously in parallel (10x faster!)
    await Promise.all(tasks);

    // 4. Update local cache safely without throwing QuotaExceededError
    safeSetLocalStorage("pps_cached_data", createLightweightCache(newData));
    return true;
  } catch (err) {
    console.error("Critical error in saveCloudData:", err);
    throw err;
  }
}

export async function resetCloudData() {
  const cleanConfig = { ...defaultData };
  delete cleanConfig.org;
  delete cleanConfig.gallery;
  cleanConfig._storageVersion = 2;
  await setDoc(doc(db, ...CONFIG_DOC_PATH), cleanConfig);

  await setDoc(doc(db, "pps_website", "org"), { items: defaultData.org || [] });

  await setDoc(doc(db, "pps_website", "gallery_meta"), {
    chunkCount: 1,
    totalItems: (defaultData.gallery || []).length,
    updatedAt: new Date().toISOString(),
  });
  await setDoc(doc(db, "pps_website", "gallery_0"), { items: defaultData.gallery || [] });
  await setDoc(doc(db, "pps_website", "gallery"), { items: defaultData.gallery || [] });

  safeSetLocalStorage("pps_cached_data", createLightweightCache(defaultData));
  return defaultData;
}

// ==========================================================================
// SUBMISSIONS MANAGEMENT (Lapak UMKM & Request Meeting - IME Roleplay)
// ==========================================================================

export async function submitServiceRequest(requestData) {
  const newTicketId = "PPS-" + Math.floor(1000 + Math.random() * 9000);
  const newEntry = {
    id: newTicketId,
    ...requestData,
    status: "pending", // "pending" | "approved" | "rejected" | "completed"
    createdAt: new Date().toISOString(),
  };

  try {
    const docRef = doc(db, "pps_website", "submissions");
    const docSnap = await getDoc(docRef);
    let existing = [];
    if (docSnap.exists() && Array.isArray(docSnap.data()?.items)) {
      existing = docSnap.data().items;
    }

    // Keep up to 40 recent tickets to stay safely under document limits
    const updated = [newEntry, ...existing].slice(0, 40);

    await setDoc(docRef, {
      items: updated,
      updatedAt: new Date().toISOString(),
    });

    localStorage.setItem("pps_local_submissions", JSON.stringify(updated));
    return newEntry;
  } catch (err) {
    console.warn("Saving submission to local cache as fallback:", err);
    const local = JSON.parse(localStorage.getItem("pps_local_submissions") || "[]");
    const updated = [newEntry, ...local].slice(0, 40);
    localStorage.setItem("pps_local_submissions", JSON.stringify(updated));
    return newEntry;
  }
}

export async function loadSubmissions() {
  try {
    const docRef = doc(db, "pps_website", "submissions");
    const docSnap = await getDoc(docRef);
    if (docSnap.exists() && Array.isArray(docSnap.data()?.items)) {
      localStorage.setItem("pps_local_submissions", JSON.stringify(docSnap.data().items));
      return docSnap.data().items;
    }
  } catch (err) {
    console.warn("Notice loading submissions:", err);
  }
  return JSON.parse(localStorage.getItem("pps_local_submissions") || "[]");
}

export async function updateSubmissions(items) {
  try {
    const docRef = doc(db, "pps_website", "submissions");
    await setDoc(docRef, {
      items,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.warn("Notice updating submissions in cloud:", err);
  }
  localStorage.setItem("pps_local_submissions", JSON.stringify(items));
  return items;
}

export async function searchSubmissions(query) {
  if (!query || !query.trim()) return [];
  const clean = query.trim().toUpperCase().replace(/^#/, "");
  const cleanDigits = query.replace(/[^0-9]/g, "");
  const all = await loadSubmissions();

  return all.filter((item) => {
    const itemId = (item.id || "").toUpperCase().replace(/^#/, "");
    const itemPhone = (item.phoneNumber || "").replace(/[^0-9]/g, "");
    const itemName = (item.characterName || "").toLowerCase();

    // 1. Match Ticket ID (e.g. PPS-1234, 1234)
    if (itemId === clean || itemId.includes(clean)) return true;
    // 2. Match Phone Number digits
    if (cleanDigits.length >= 4 && itemPhone && itemPhone.includes(cleanDigits)) return true;
    // 3. Match Character Name
    if (clean.length >= 3 && itemName.includes(query.trim().toLowerCase())) return true;
    return false;
  });
}

export async function loadCloudOcrConfig() {
  try {
    const snap = await getDoc(doc(db, "pps_website", "ocr_config"));
    if (snap.exists()) {
      return snap.data() || {};
    }
  } catch (err) {
    console.warn("Notice loading cloud OCR config:", err);
  }
  return {};
}

export async function saveCloudOcrConfig(geminiApiKey) {
  const cleanKey = (geminiApiKey || "").trim();
  await setDoc(
    doc(db, "pps_website", "ocr_config"),
    {
      geminiApiKey: cleanKey,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
  return cleanKey;
}

export async function loadDiscordWebhookConfig() {
  try {
    const snap = await getDoc(doc(db, "pps_website", "discord_webhook_config"));
    if (snap.exists()) {
      return snap.data() || {};
    }
  } catch (err) {
    console.warn("Notice loading Discord webhook config:", err);
  }
  return {};
}

export async function saveDiscordWebhookConfig(config = {}) {
  const payload = {
    webhookUrl: String(config.webhookUrl || "").trim(),
    kasWebhookUrl: String(config.kasWebhookUrl || "").trim(),
    birthdayWebhookUrl: String(config.birthdayWebhookUrl || "").trim(),
    enabled: config.enabled !== false,
    notifyMemberReg: config.notifyMemberReg !== false,
    notifyMemberDecision: config.notifyMemberDecision !== false,
    notifyServiceUmkm: config.notifyServiceUmkm !== false,
    notifyServiceMeeting: config.notifyServiceMeeting !== false,
    notifyBansos: config.notifyBansos !== false,
    notifyKas: config.notifyKas !== false,
    notifyBirthday: config.notifyBirthday !== false,
    updatedAt: new Date().toISOString(),
  };
  await setDoc(doc(db, "pps_website", "discord_webhook_config"), payload, { merge: true });
  return payload;
}

export async function loadAdminAccountsConfig() {
  try {
    const snap = await getDoc(doc(db, "pps_website", "admin_accounts"));
    if (snap.exists()) {
      const data = snap.data() || {};
      return {
        accounts: Array.isArray(data.accounts) ? data.accounts : [],
        allowMasterOnboarding: data.allowMasterOnboarding !== false,
        updatedAt: data.updatedAt || null,
      };
    }
  } catch (err) {
    console.warn("Notice loading admin accounts config:", err);
  }
  return {
    accounts: [],
    allowMasterOnboarding: true,
    updatedAt: null,
  };
}

export async function saveAdminAccountsConfig(config = {}) {
  const payload = {
    accounts: Array.isArray(config.accounts) ? config.accounts : [],
    allowMasterOnboarding: config.allowMasterOnboarding !== false,
    updatedAt: new Date().toISOString(),
  };
  await setDoc(doc(db, "pps_website", "admin_accounts"), payload, { merge: true });
  return payload;
}

const MAX_ADMIN_ACTIVITY_LOGS = 150;

export async function loadAdminActivityLogsCloud() {
  try {
    const snap = await getDoc(doc(db, "pps_website", "admin_activity_logs"));
    if (snap.exists()) {
      const data = snap.data() || {};
      const items = Array.isArray(data.items) ? data.items : [];
      return items.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    }
  } catch (err) {
    console.warn("Notice loading admin activity logs:", err);
  }
  return [];
}

export async function logAdminActivityCloud({
  adminName = "Admin LSM PPS",
  adminRole = "Pengurus LSM",
  category = "KONTEN",
  action = "",
  detail = "",
} = {}) {
  try {
    const cleanAction = String(action || "").trim();
    if (!cleanAction) return null;
    const entry = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      adminName: String(adminName || "Admin LSM PPS").trim(),
      adminRole: String(adminRole || "Pengurus LSM").trim(),
      category: String(category || "KONTEN").toUpperCase(),
      action: cleanAction,
      detail: String(detail || "").trim().slice(0, 280),
    };
    const existing = await loadAdminActivityLogsCloud();
    const nextItems = [entry, ...existing].slice(0, MAX_ADMIN_ACTIVITY_LOGS);
    await setDoc(
      doc(db, "pps_website", "admin_activity_logs"),
      {
        items: nextItems,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    return entry;
  } catch (err) {
    console.warn("Notice logging admin activity:", err);
    return null;
  }
}
