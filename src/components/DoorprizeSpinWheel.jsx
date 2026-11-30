import React, { useState, useEffect, useRef, useCallback } from "react";
import { Volume2, VolumeX, Play, RotateCw, Dices } from "lucide-react";
import { formatTicketNumber } from "../services/doorprizeService";

const SLICE_COLORS = [
  { bg: "#DC2626", text: "#FFFFFF" }, // Merah PPS
  { bg: "#FACC15", text: "#111827" }, // Kuning PPS
];
const PPS_LOGO_SRC = "/logo.png";

const TAU = Math.PI * 2;
const POINTER_ANGLE = -Math.PI / 2; // 12 o'clock

function normalizeAngle(rad) {
  return ((rad % TAU) + TAU) % TAU;
}

function getSliceIndexAtPointer(rotation, count) {
  if (count <= 0) return -1;
  const sliceAngle = TAU / count;
  const rel = normalizeAngle(POINTER_ANGLE - rotation);
  return Math.floor(rel / sliceAngle) % count;
}

function playWheelTickSound(audioCtxRef, speedRadPerSec, muted) {
  if (muted || typeof window === "undefined") return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioCtx();
    }
    const ctx = audioCtxRef.current;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const pitch = Math.min(1150, 420 + speedRadPerSec * 14);
    osc.type = "triangle";
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(160, now + 0.024);

    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.026);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.028);
  } catch {
    // Ignore audio context restrictions
  }
}

function playWinnerChimeSound(audioCtxRef, muted) {
  if (muted || typeof window === "undefined") return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioCtx();
    }
    const ctx = audioCtxRef.current;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }

    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const start = ctx.currentTime + i * 0.085;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.08, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.26);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.28);
    });
  } catch {
    // Ignore audio context restrictions
  }
}

export default function DoorprizeSpinWheel({
  eligibleTickets = [],
  lastWinnerTicket = null,
  remainingSlots = 0,
  winnersCount = 0,
  maxWinners = 10,
  disabled = false,
  onWinnerLanded,
  onDrawAllRemaining,
}) {
  const canvasRef = useRef(null);
  const wheelBitmapRef = useRef(null);
  const bitmapSizeRef = useRef(0);
  const logoImgRef = useRef(null);
  const audioCtxRef = useRef(null);
  const rafRef = useRef(null);

  // Direct DOM refs for live readout (zero React re-renders during 60-120fps spin)
  const numberReadoutRef = useRef(null);
  const nameReadoutRef = useRef(null);

  // Physics refs
  const rotationRef = useRef(0);
  const speedRef = useRef(0); // rad/s
  const phaseRef = useRef("idle"); // "idle" | "holding" | "decelerating"
  const holdStartRef = useRef(0);
  const holdBaseSpeedRef = useRef(1.8);
  const lastFrameTimeRef = useRef(0);
  const lastSliceIdxRef = useRef(-1);
  const lastTickTimeRef = useRef(0);
  const pointerKickRef = useRef(0);
  const releaseHandlerRef = useRef(null);
  const isOfficialSpinRef = useRef(false);

  // Deceleration refs
  const decelStartTimeRef = useRef(0);
  const decelDurationRef = useRef(4200);
  const decelStartRotRef = useRef(0);
  const decelTargetRotRef = useRef(0);
  const chosenWinnerRef = useRef(null);
  const frozenPoolRef = useRef([]);

  // Minimal React UI states (only updated on start / end)
  const [phase, setPhase] = useState("idle");
  const [isMuted, setIsMuted] = useState(false);
  const [isSavingWinner, setIsSavingWinner] = useState(false);
  const [finalTicket, setFinalTicket] = useState(null);

  const isMutedRef = useRef(isMuted);
  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  const getDisplayPool = useCallback(() => {
    if (
      (phaseRef.current === "holding" || phaseRef.current === "decelerating") &&
      frozenPoolRef.current.length > 0
    ) {
      return frozenPoolRef.current;
    }
    return eligibleTickets;
  }, [eligibleTickets]);

  const updateReadoutDom = useCallback((ticket) => {
    if (numberReadoutRef.current) {
      numberReadoutRef.current.textContent = ticket
        ? `#${ticket.numberFormatted || formatTicketNumber(ticket.ticketNumber)}`
        : "#---";
    }
    if (nameReadoutRef.current) {
      nameReadoutRef.current.textContent = ticket
        ? `${ticket.icName} (${ticket.citizenId || "-"})`
        : eligibleTickets.length === 0
        ? "Belum ada peserta aktif"
        : "Siap memutar undian";
    }
  }, [eligibleTickets.length]);

  // Pre-render the clean alternating Red-Yellow wheel ONCE onto an offscreen canvas (ultra lightweight)
  const buildWheelBitmap = useCallback((pool, cssSize, dpr) => {
    const offscreen = document.createElement("canvas");
    const px = Math.round(cssSize * dpr);
    offscreen.width = px;
    offscreen.height = px;
    const ctx = offscreen.getContext("2d");
    if (!ctx) return offscreen;

    ctx.scale(dpr, dpr);
    const cx = cssSize / 2;
    const cy = cssSize / 2;
    const outerR = cssSize / 2 - 7;
    const wheelR = outerR - 5;

    // Clean dark outer rim with gold border
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, TAU);
    ctx.fillStyle = "#111827";
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#FACC15";
    ctx.stroke();

    const count = pool.length;
    const sliceCount = count > 0 ? count : 8;
    const sliceAngle = TAU / sliceCount;

    for (let i = 0; i < sliceCount; i++) {
      const start = i * sliceAngle;
      const end = start + sliceAngle;
      const mid = start + sliceAngle / 2;
      const style = SLICE_COLORS[i % SLICE_COLORS.length];

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, wheelR, start, end);
      ctx.closePath();
      ctx.fillStyle = style.bg;
      ctx.fill();

      ctx.strokeStyle = "rgba(17, 24, 39, 0.35)";
      ctx.lineWidth = sliceCount > 40 ? 0.6 : 1.2;
      ctx.stroke();

      if (count > 0 && count <= 90) {
        const item = pool[i];
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(mid);
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        ctx.fillStyle = style.text;

        const numStr = `#${
          item.numberFormatted || formatTicketNumber(item.ticketNumber)
        }`;
        let label = numStr;
        let fontSize = 11;

        if (count <= 12) {
          const shortName = String(item.icName || "").split(" ")[0].slice(0, 10);
          label = shortName ? `${numStr} ${shortName}` : numStr;
          fontSize = 11;
        } else if (count <= 24) {
          const shortName = String(item.icName || "").split(" ")[0].slice(0, 7);
          label = shortName ? `${numStr} ${shortName}` : numStr;
          fontSize = 9.5;
        } else if (count <= 45) {
          label = numStr;
          fontSize = 8.5;
        } else {
          label = numStr.replace("#", "");
          fontSize = 7;
        }

        ctx.font = `800 ${fontSize}px "Space Grotesk", ui-monospace, sans-serif`;
        ctx.fillText(label, wheelR - 10, 0);
        ctx.restore();
      }
    }

    // Crisp rim pegs
    const pegCount = Math.min(sliceCount, 36);
    const pegStep = TAU / pegCount;
    for (let p = 0; p < pegCount; p++) {
      const a = p * pegStep;
      ctx.beginPath();
      ctx.arc(
        cx + Math.cos(a) * (wheelR - 2.5),
        cy + Math.sin(a) * (wheelR - 2.5),
        2,
        0,
        TAU
      );
      ctx.fillStyle = "#FFFDF9";
      ctx.fill();
    }

    return offscreen;
  }, []);

  // Ultra-fast GPU composite frame draw (simply rotates cached bitmap + draws hub & pointer)
  const renderFrame = useCallback(
    (rot, pointerKick = 0) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const dpr = window.devicePixelRatio || 1;
      const cssSize = canvas.clientWidth || 280;
      const targetPx = Math.round(cssSize * dpr);

      if (canvas.width !== targetPx || canvas.height !== targetPx) {
        canvas.width = targetPx;
        canvas.height = targetPx;
      }

      if (!wheelBitmapRef.current || bitmapSizeRef.current !== targetPx) {
        wheelBitmapRef.current = buildWheelBitmap(getDisplayPool(), cssSize, dpr);
        bitmapSizeRef.current = targetPx;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, cssSize, cssSize);

      const cx = cssSize / 2;
      const cy = cssSize / 2;

      // 1. Rotate cached wheel bitmap
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.drawImage(wheelBitmapRef.current, -cx, -cy, cssSize, cssSize);
      ctx.restore();

      // 2. Center Medallion with Official PPS Logo (/logo.png) - zero shadowBlur overhead
      const hubR = Math.max(25, cssSize * 0.11);
      ctx.beginPath();
      ctx.arc(cx, cy, hubR + 3, 0, TAU);
      ctx.fillStyle = "#111827";
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx, cy, hubR, 0, TAU);
      ctx.fillStyle = "#FFFDF9";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#FACC15";
      ctx.stroke();

      const logoImg = logoImgRef.current;
      if (logoImg && logoImg.complete && logoImg.naturalWidth > 0) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, hubR - 2, 0, TAU);
        ctx.clip();
        const imgPad = 3;
        const imgSize = (hubR - imgPad) * 2;
        ctx.drawImage(logoImg, cx - imgSize / 2, cy - imgSize / 2, imgSize, imgSize);
        ctx.restore();
      } else {
        ctx.fillStyle = "#DC2626";
        ctx.font = `900 ${Math.round(hubR * 0.5)}px "Space Grotesk", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("PPS", cx, cy + 0.5);
      }

      // 3. Top Pointer (12 o'clock)
      ctx.save();
      ctx.translate(cx, 6);
      ctx.rotate(pointerKick);
      ctx.beginPath();
      ctx.moveTo(0, 22);
      ctx.lineTo(-11, -2);
      ctx.lineTo(11, -2);
      ctx.closePath();
      ctx.fillStyle = "#DC2626";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#FFFDF9";
      ctx.stroke();
      ctx.restore();

      ctx.restore();
    },
    [buildWheelBitmap, getDisplayPool]
  );

  // Preload official PPS logo for center medallion
  useEffect(() => {
    if (typeof Image === "undefined") return;
    const img = new Image();
    img.onload = () => {
      logoImgRef.current = img;
      renderFrame(rotationRef.current, pointerKickRef.current);
    };
    img.src = PPS_LOGO_SRC;
  }, [renderFrame]);

  // Rebuild cached bitmap only when eligibleTickets changes while idle
  useEffect(() => {
    if (phaseRef.current !== "idle") return;
    const canvas = canvasRef.current;
    const dpr = window.devicePixelRatio || 1;
    const cssSize = canvas?.clientWidth || 280;
    wheelBitmapRef.current = buildWheelBitmap(eligibleTickets, cssSize, dpr);
    bitmapSizeRef.current = Math.round(cssSize * dpr);
    renderFrame(rotationRef.current, 0);
  }, [eligibleTickets, buildWheelBitmap, renderFrame]);

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const finishSpin = useCallback(async () => {
    const winner = chosenWinnerRef.current;
    const shouldSaveOfficial = isOfficialSpinRef.current;

    phaseRef.current = "idle";
    speedRef.current = 0;
    setPhase("idle");

    if (!shouldSaveOfficial || !winner) {
      frozenPoolRef.current = [];
      return;
    }

    playWinnerChimeSound(audioCtxRef, isMutedRef.current);
    setFinalTicket(winner);
    updateReadoutDom(winner);

    setIsSavingWinner(true);
    try {
      if (typeof onWinnerLanded === "function") {
        await onWinnerLanded(winner);
      }
    } finally {
      setIsSavingWinner(false);
      frozenPoolRef.current = [];
    }
  }, [onWinnerLanded, updateReadoutDom]);

  const stepAnimation = useCallback(
    (now) => {
      if (!lastFrameTimeRef.current) lastFrameTimeRef.current = now;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTimeRef.current) / 1000));
      lastFrameTimeRef.current = now;

      const pool = getDisplayPool();
      const count = pool.length;

      if (phaseRef.current === "holding") {
        // Starts gentle (~0.4s), then ramps up noticeably faster & faster while held!
        const holdSec = Math.max(0, (now - holdStartRef.current) / 1000);
        const base = holdBaseSpeedRef.current;
        let targetSpeed;
        if (holdSec < 0.4) {
          targetSpeed = base + (holdSec / 0.4) * 2.2;
        } else {
          const boostSec = holdSec - 0.4;
          targetSpeed = Math.min(58, base + 2.2 + Math.pow(boostSec * 3.1, 2.0) * 3.2);
        }

        // Smooth acceleration without sudden jump
        speedRef.current += (targetSpeed - speedRef.current) * Math.min(1, dt * 10);
        rotationRef.current += speedRef.current * dt;
      } else if (phaseRef.current === "decelerating") {
        const elapsed = Math.max(0, now - decelStartTimeRef.current);
        const t = Math.min(1, elapsed / decelDurationRef.current);
        // Smooth bearing friction curve: 1 - (1 - t)^3.5
        const eased = 1 - Math.pow(1 - t, 3.5);
        const prevRot = rotationRef.current;
        const nextRot =
          decelStartRotRef.current +
          (decelTargetRotRef.current - decelStartRotRef.current) * eased;
        rotationRef.current = nextRot;
        speedRef.current = Math.abs(nextRot - prevRot) / dt;

        if (t >= 1) {
          rotationRef.current = decelTargetRotRef.current;
          renderFrame(rotationRef.current, 0);
          rafRef.current = null;
          finishSpin();
          return;
        }
      } else {
        rafRef.current = null;
        return;
      }

      // Pointer slice tracking + peg tick sound
      const effectiveSlices = count > 0 ? count : 8;
      const curIdx = getSliceIndexAtPointer(rotationRef.current, effectiveSlices);
      if (curIdx !== lastSliceIdxRef.current) {
        lastSliceIdxRef.current = curIdx;
        if (count > 0 && pool[curIdx]) {
          updateReadoutDom(pool[curIdx]);
        }

        if (now - lastTickTimeRef.current > 28) {
          lastTickTimeRef.current = now;
          playWheelTickSound(audioCtxRef, speedRef.current, isMutedRef.current);
          pointerKickRef.current = Math.min(0.34, 0.11 + speedRef.current * 0.005);
        }
      }

      pointerKickRef.current *= Math.pow(0.0008, dt);
      renderFrame(rotationRef.current, pointerKickRef.current);
      rafRef.current = requestAnimationFrame(stepAnimation);
    },
    [finishSpin, getDisplayPool, renderFrame, updateReadoutDom]
  );

  const canOfficialSpin =
    !disabled &&
    !isSavingWinner &&
    eligibleTickets.length > 0 &&
    remainingSlots > 0;

  const launchDeceleration = useCallback(
    (initialSpeed) => {
      const pool = frozenPoolRef.current.length > 0 ? frozenPoolRef.current : eligibleTickets;
      const official = isOfficialSpinRef.current && pool.length > 0;

      const currentRot = rotationRef.current;
      let totalDelta;

      if (official) {
        const targetIdx = Math.floor(Math.random() * pool.length);
        const chosen = pool[targetIdx];
        chosenWinnerRef.current = chosen;

        const sliceAngle = TAU / pool.length;
        const jitter = (Math.random() - 0.5) * 0.54;
        const targetLocal = (targetIdx + 0.5 + jitter) * sliceAngle;
        const desiredMod = normalizeAngle(POINTER_ANGLE - targetLocal);
        const currentMod = normalizeAngle(currentRot);
        const forwardDelta = normalizeAngle(desiredMod - currentMod);

        const extraSpins = Math.max(4, Math.min(14, Math.round((initialSpeed * 1.05) / TAU) + 2));
        totalDelta = extraSpins * TAU + forwardDelta;
      } else {
        chosenWinnerRef.current = null;
        const extraSpins = Math.max(2, Math.min(10, Math.round((initialSpeed * 0.85) / TAU) + 1));
        totalDelta = extraSpins * TAU + Math.random() * TAU;
      }

      // Velocity-matched duration for silky-smooth handoff (p = 3.5)
      const durationSec = Math.min(6.2, Math.max(3.2, (3.5 * totalDelta) / Math.max(initialSpeed, 10)));

      decelStartTimeRef.current = performance.now();
      decelDurationRef.current = durationSec * 1000;
      decelStartRotRef.current = currentRot;
      decelTargetRotRef.current = currentRot + totalDelta;

      phaseRef.current = "decelerating";
      setPhase("decelerating");
    },
    [eligibleTickets]
  );

  // Hold directly inside the wheel (works both from idle AND even while already spinning!)
  function handleWheelPointerDown(e) {
    if (e && e.preventDefault) e.preventDefault();
    if (disabled || isSavingWinner) return;

    try {
      e.currentTarget?.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore capture errors
    }

    const wasIdle = phaseRef.current === "idle";
    if (wasIdle) {
      isOfficialSpinRef.current = canOfficialSpin;
      frozenPoolRef.current = canOfficialSpin ? [...eligibleTickets] : [];
      holdBaseSpeedRef.current = 1.6;
      speedRef.current = 1.6;
    } else {
      // Grabbed mid-spin: keep current momentum and accelerate even faster!
      holdBaseSpeedRef.current = Math.max(2.5, speedRef.current);
    }

    phaseRef.current = "holding";
    setPhase("holding");
    holdStartRef.current = performance.now();
    lastFrameTimeRef.current = 0;

    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(stepAnimation);
  }

  function handleWheelPointerRelease(e) {
    if (e?.currentTarget?.hasPointerCapture?.(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore release errors
      }
    }
    if (phaseRef.current !== "holding") return;
    const holdMs = performance.now() - holdStartRef.current;
    const releaseSpeed = holdMs < 220 ? 16 : Math.max(10, speedRef.current);
    launchDeceleration(releaseSpeed);
  }

  // Standard 1-click "Putar Sekarang" button
  function handleClickSpinNow() {
    if (!canOfficialSpin || phaseRef.current !== "idle") return;
    isOfficialSpinRef.current = true;
    frozenPoolRef.current = [...eligibleTickets];
    lastFrameTimeRef.current = 0;
    speedRef.current = 20;
    launchDeceleration(20);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(stepAnimation);
  }

  releaseHandlerRef.current = handleWheelPointerRelease;

  useEffect(() => {
    function handleGlobalPointerUp() {
      if (phaseRef.current === "holding" && typeof releaseHandlerRef.current === "function") {
        releaseHandlerRef.current();
      }
    }
    window.addEventListener("pointerup", handleGlobalPointerUp);
    window.addEventListener("pointercancel", handleGlobalPointerUp);
    return () => {
      window.removeEventListener("pointerup", handleGlobalPointerUp);
      window.removeEventListener("pointercancel", handleGlobalPointerUp);
    };
  }, []);

  const initialShown = lastWinnerTicket || finalTicket;

  return (
    <div className="flex flex-col gap-3">
      {/* Wheel Stage */}
      <div className="rounded-2xl border border-black/15 dark:border-white/15 bg-slate-950 p-4 flex flex-col items-center gap-3 shadow-inner relative overflow-hidden">
        {/* Subtle Sound Toggle */}
        <button
          type="button"
          onClick={() => setIsMuted((m) => !m)}
          className="absolute top-3 right-3 w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 border border-white/10 flex items-center justify-center cursor-pointer transition-colors z-10"
          title={isMuted ? "Nyalakan suara roda" : "Matikan suara roda"}
          aria-label={isMuted ? "Nyalakan suara roda" : "Matikan suara roda"}
        >
          {isMuted ? <VolumeX size={14} /> : <Volume2 size={14} className="text-[#FACC15]" />}
        </button>

        {/* Interactive Wheel Area: tahan mouse/sentuhan di dalam roda agar makin cepat */}
        <div
          onPointerDown={handleWheelPointerDown}
          onPointerUp={handleWheelPointerRelease}
          onContextMenu={(e) => e.preventDefault()}
          className={`relative w-[250px] h-[250px] sm:w-[285px] sm:h-[285px] flex items-center justify-center select-none touch-none ${
            phase === "holding" ? "cursor-grabbing" : "cursor-grab"
          }`}
          title="Tahan di area dalam roda untuk mempercepat putaran, lalu lepas"
        >
          <canvas
            ref={canvasRef}
            className="w-full h-full block"
            aria-label="Roda Putar Undian Doorprize"
          />
        </div>

        {/* Live Pointer Readout (DOM-updated at 60-120fps without React re-render jank) */}
        <div className="w-full rounded-xl bg-white/[0.06] border border-white/10 px-3 py-2.5 text-center">
          <div
            ref={numberReadoutRef}
            className="font-heading font-black text-2xl sm:text-3xl tracking-tight text-[#FACC15]"
          >
            {initialShown
              ? `#${
                  initialShown.numberFormatted ||
                  formatTicketNumber(initialShown.ticketNumber)
                }`
              : "#---"}
          </div>
          <div
            ref={nameReadoutRef}
            className="font-heading font-bold text-xs sm:text-sm text-emerald-400 truncate mt-0.5"
          >
            {initialShown
              ? `${initialShown.icName} (${initialShown.citizenId || "-"})`
              : eligibleTickets.length === 0
              ? "Belum ada peserta aktif"
              : "Siap memutar undian"}
          </div>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="space-y-2">
        <button
          type="button"
          disabled={!canOfficialSpin || phase !== "idle"}
          onClick={handleClickSpinNow}
          className="btn w-full py-3 px-4 bg-[#FACC15] hover:bg-yellow-400 text-slate-950 border border-amber-500/80 rounded-xl font-heading font-black text-xs sm:text-sm uppercase shadow-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
        >
          {phase !== "idle" || isSavingWinner ? (
            <>
              <RotateCw size={16} className="animate-spin text-[#DC2626] shrink-0" />
              <span>{isSavingWinner ? "Menyimpan Pemenang..." : "Memutar Roda..."}</span>
            </>
          ) : (
            <>
              <Play size={16} className="text-[#DC2626] fill-[#DC2626] shrink-0" />
              <span>
                Putar Sekarang ({winnersCount + 1}/{maxWinners})
              </span>
            </>
          )}
        </button>

        {remainingSlots > 1 && eligibleTickets.length > 1 && (
          <button
            type="button"
            disabled={disabled || phase !== "idle" || isSavingWinner}
            onClick={() => onDrawAllRemaining?.()}
            className="btn w-full py-2 px-3 bg-slate-900 hover:bg-slate-800 text-[#FACC15] border border-black/20 dark:border-white/15 rounded-xl font-heading font-black text-xs uppercase shadow-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Dices size={14} />
            <span>
              Kocok Sekaligus {Math.min(remainingSlots, eligibleTickets.length)} Slot Tersisa
            </span>
          </button>
        )}
      </div>
    </div>
  );
}
