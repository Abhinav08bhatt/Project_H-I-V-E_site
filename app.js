/* ============================================================================
   PROJECT K.I.D.N.A.P — Dual-View App + Fullscreen + Mobile/Desktop Scrub Engine
   ============================================================================ */
const CONFIG = {
  desktopVideoUrl: "assets/bg_scrub.mp4",
  mobileVideoUrl: "assets/bg_scrub_mobile.mp4",
  mobileBreakpointPx: 820,
  scrollHeightVh: 1100,
  damping: 7.5,
  startTimeOffsetSec: 3.5,
  desktopSeekEpsilonSec: 1 / 48,
  mobileSeekEpsilonSec: 1 / 24,
};

const MISSION_BEATS = [
  {
    start: 0.0,
    end: 0.072,
    phase: "Standby",
    title: "Orbital Standby",
    tag: "00 / Mission Initialization",
    desc: "Scroll down to drive the 104-second autonomous debris mitigation sequence in real time.",
  },
  {
    start: 0.072,
    end: 0.138,
    phase: "Horizon",
    title: "Low Earth Orbit",
    tag: "01 / Orbital Horizon",
    desc: "Hundreds of thousands of untracked fragments circle the planet at 7.8 km/s, turning active orbital corridors into cascade risks.",
  },
  {
    start: 0.138,
    end: 0.235,
    phase: "Detected",
    title: "Debris Detected",
    tag: "02 / Target Acquired",
    desc: "Optical tracking sweeps the orbit and locks onto a tumbling 0.30 m fragment closing at 240 meters, flagging it for recovery.",
  },
  {
    start: 0.235,
    end: 0.332,
    phase: "Release",
    title: "Capsule Deployment",
    tag: "03 / Mothership Clearance",
    desc: "The central carrier verifies corridor safety, receives release authorization, and fires a single autonomous capture pod from its radial docking bay.",
  },
  {
    start: 0.332,
    end: 0.476,
    phase: "Approach",
    title: "Intercept Approach",
    tag: "04 / Terminal Guidance",
    desc: "Cold-gas RCS thrusters align the capsule nose with the target's spin axis while relative velocity bleeds down for final shroud contact.",
  },
  {
    start: 0.476,
    end: 0.584,
    phase: "Capture",
    title: "Soft-Iris Capture",
    tag: "05 / Containment",
    desc: "A flexible radial bristle aperture closes around the tumbling thermal foil without generating secondary shrapnel.",
  },
  {
    start: 0.584,
    end: 0.68,
    phase: "Return",
    title: "Debris Secured",
    tag: "06 / Return Transit",
    desc: "Containment confirmed. The pod ignites its main thruster, executing a controlled rendezvous burn back toward the mothership.",
  },
  {
    start: 0.68,
    end: 0.774,
    phase: "Docking",
    title: "Docking Confirmed",
    tag: "07 / Final Approach",
    desc: "The returning capsule glides into its open docking cradle. Latches engage and telemetry verifies internal debris stowage.",
  },
  {
    start: 0.774,
    end: 0.834,
    phase: "Cluster",
    title: "High-Density Cluster",
    tag: "08 / Field Assessment",
    desc: "Orbital breakups leave entire clouds drifting together. Next-pass sensors map every fragment for parallel collection.",
  },
  {
    start: 0.834,
    end: 0.935,
    phase: "Swarm",
    title: "Swarm Deployment",
    tag: "09 / Simultaneous Ops",
    desc: "Multiple autonomous pods detach symmetrically from the octagonal carrier, fanning out to sweep the debris field in one orbital pass.",
  },
  {
    start: 0.935,
    end: 1.01,
    phase: "Complete",
    title: "Sequence Complete",
    tag: "10 / Mission Debrief",
    desc: "End of orbital sequence. Scroll back up at any speed to reverse through the maneuver frame by frame.",
  },
];

(() => {
  const isMobile =
    window.matchMedia("(pointer: coarse)").matches ||
    window.innerWidth <= CONFIG.mobileBreakpointPx ||
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
      navigator.userAgent
    );

  const ACTIVE_VIDEO_URL = isMobile
    ? CONFIG.mobileVideoUrl
    : CONFIG.desktopVideoUrl;

  const SEEK_EPSILON = isMobile
    ? CONFIG.mobileSeekEpsilonSec
    : CONFIG.desktopSeekEpsilonSec;

  // Views
  const mainScreen = document.getElementById("mainScreen");
  const videoScreen = document.getElementById("videoScreen");
  const enterProcessBtn = document.getElementById("enterProcessBtn");
  const footerEnterBtn = document.getElementById("footerEnterBtn");
  const backToDocsBtn = document.getElementById("backToDocsBtn");

  // Preload UI on Main Screen
  const enterBtnFill = document.getElementById("enterBtnFill");
  const enterBtnMeta = document.getElementById("enterBtnMeta");

  // Video Screen UI
  const scrollTrack = document.getElementById("scrollTrack");
  const bgVideo = document.getElementById("bgVideo");
  const phaseLabel = document.getElementById("phaseLabel");
  const timeReadout = document.getElementById("timeReadout");
  const streamStatus = document.getElementById("streamStatus");
  const beatTitle = document.getElementById("beatTitle");
  const beatTag = document.getElementById("beatTag");
  const beatDesc = document.getElementById("beatDesc");
  const progressFill = document.getElementById("progressFill");
  const scrollHint = document.getElementById("scrollHint");
  const replayBtn = document.getElementById("replayBtn");

  scrollTrack.style.height = `${CONFIG.scrollHeightVh}vh`;

  // =========================================================
  // 0. Fullscreen Helpers (Desktop + Android + iPad)
  // =========================================================
  function enterFullscreen() {
    const el = document.documentElement;
    try {
      if (el.requestFullscreen) {
        el.requestFullscreen({ navigationUI: "hide" }).catch(() => {
          el.requestFullscreen().catch(() => {});
        });
      } else if (el.webkitRequestFullscreen) {
        el.webkitRequestFullscreen();
      }
    } catch (_) {}
  }

  function exitFullscreen() {
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      } else if (
        document.webkitFullscreenElement &&
        document.webkitExitFullscreen
      ) {
        document.webkitExitFullscreen();
      }
    } catch (_) {}
  }

  // =========================================================
  // 1. Background Blob Preloader (buttons locked until 100%)
  // =========================================================
  let fetchController = null;
  let blobUrl = null;
  let videoAttached = false;
  let videoReady = false;
  let videoUnlocked = false;
  let duration = 0;

  function setButtonsLocked(locked, pctText = "0%") {
    enterProcessBtn.disabled = locked;
    footerEnterBtn.disabled = locked;
    if (locked) {
      enterProcessBtn.title = `Loading orbital sequence (${pctText})`;
      footerEnterBtn.textContent = `Loading Process View (${pctText})`;
    } else {
      enterProcessBtn.removeAttribute("title");
      footerEnterBtn.textContent = "Launch Process View →";
    }
  }

  setButtonsLocked(true, "0%");

  async function startBackgroundPreload() {
    if (blobUrl || videoAttached) return;
    fetchController = new AbortController();

    try {
      const response = await fetch(ACTIVE_VIDEO_URL, {
        signal: fetchController.signal,
      });
      if (!response.ok || !response.body) {
        throw new Error("Stream unavailable");
      }

      const contentLength = Number(response.headers.get("Content-Length")) || 0;
      const reader = response.body.getReader();
      const chunks = [];
      let received = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        received += value.byteLength;

        if (contentLength > 0) {
          const ratio = Math.min(1, received / contentLength);
          const pct = Math.round(ratio * 100);
          enterBtnFill.style.transform = `scaleX(${ratio.toFixed(3)})`;
          if (pct < 100) {
            enterBtnMeta.textContent = `${pct}%`;
            setButtonsLocked(true, `${pct}%`);
          }
        } else {
          const mb = (received / (1024 * 1024)).toFixed(1);
          enterBtnMeta.textContent = `${mb} MB`;
          setButtonsLocked(true, `${mb} MB`);
        }
      }

      const blob = new Blob(chunks, { type: "video/mp4" });
      blobUrl = URL.createObjectURL(blob);
      enterBtnFill.style.transform = "scaleX(1)";
      enterBtnMeta.textContent = "READY";
      enterBtnMeta.classList.add("is-ready");
      setButtonsLocked(false);

      attachVideoSource(blobUrl);
    } catch (err) {
      if (err.name !== "AbortError") {
        enterBtnMeta.textContent = "STREAM";
        setButtonsLocked(false);
      }
    }
  }

  function attachVideoSource(src) {
    if (videoAttached && bgVideo.src === src) return;
    videoAttached = true;
    bgVideo.preload = "auto";
    bgVideo.src = src;
    bgVideo.load();
  }

  function unlockMobileVideo() {
    if (!isMobile || videoUnlocked) return;
    try {
      const p = bgVideo.play();
      if (p && typeof p.then === "function") {
        p.then(() => {
          bgVideo.pause();
          videoUnlocked = true;
          if (videoReady && duration && isProcessActive) {
            lastSeekTarget = -1;
            requestVideoSeek(progressToVideoTime(smoothProgress));
          }
        }).catch(() => {});
      }
    } catch (_) {}
  }

  window.addEventListener("load", () => {
    setTimeout(startBackgroundPreload, 250);
  });

  // =========================================================
  // 2. Scroll Scrubbing Engine
  // =========================================================
  const prefersReducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  ).matches;

  let isProcessActive = false;
  let rafId = null;
  let targetProgress = 0;
  let smoothProgress = 0;
  let lastFrameMs = performance.now();
  let lastSeekTarget = -1;
  let pendingSeekTime = null;
  let activeBeatIdx = -1;

  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function getMaxScroll() {
    return Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  }

  function formatFigmaTime(sec) {
    const safe = Math.max(0, sec);
    const mins = Math.floor(safe / 60);
    const rem = safe - mins * 60;
    const whole = Math.floor(rem);
    const tenths = Math.floor((rem - whole) * 10);
    return `T + ${String(mins).padStart(2, "0")}.${String(whole).padStart(2, "0")}.${tenths}`;
  }

  function progressToVideoTime(p) {
    if (!duration) return 0;
    const start = Math.min(CONFIG.startTimeOffsetSec, Math.max(0, duration - 1));
    return start + clamp01(p) * (duration - start);
  }

  function requestVideoSeek(targetSec) {
    if (!videoReady || !duration) return;
    const clamped = Math.max(0, Math.min(duration - 0.01, targetSec));

    if (bgVideo.seeking) {
      pendingSeekTime = clamped;
      return;
    }

    if (lastSeekTarget >= 0 && Math.abs(clamped - lastSeekTarget) < SEEK_EPSILON) {
      return;
    }

    pendingSeekTime = null;
    lastSeekTarget = clamped;
    bgVideo.currentTime = clamped;
  }

  bgVideo.addEventListener("seeked", () => {
    if (pendingSeekTime !== null) {
      const next = pendingSeekTime;
      pendingSeekTime = null;
      if (Math.abs(next - bgVideo.currentTime) >= SEEK_EPSILON) {
        lastSeekTarget = next;
        bgVideo.currentTime = next;
      }
    }
  });

  function onVideoReady() {
    if (videoReady) return;
    videoReady = true;
    duration = bgVideo.duration || 0;
    streamStatus.hidden = true;
    if (!bgVideo.paused) bgVideo.pause();
    lastSeekTarget = -1;
    if (isProcessActive) {
      requestVideoSeek(progressToVideoTime(smoothProgress));
    }
  }

  bgVideo.addEventListener("loadedmetadata", () => {
    if (bgVideo.duration) duration = bgVideo.duration;
  });
  bgVideo.addEventListener("loadeddata", onVideoReady);
  bgVideo.addEventListener("canplay", onVideoReady);

  function renderBeatForProgress(p) {
    let idx = MISSION_BEATS.length - 1;
    for (let i = 0; i < MISSION_BEATS.length; i++) {
      if (p >= MISSION_BEATS[i].start && p < MISSION_BEATS[i].end) {
        idx = i;
        break;
      }
    }

    if (idx !== activeBeatIdx) {
      activeBeatIdx = idx;
      const b = MISSION_BEATS[idx];
      phaseLabel.textContent = b.phase;
      beatTitle.textContent = b.title;
      beatTag.textContent = b.tag;
      beatDesc.textContent = b.desc;
    }

    scrollHint.hidden = p > 0.04;
    replayBtn.hidden = p < 0.94;
  }

  function updateTargetFromScroll() {
    if (!isProcessActive) return;
    targetProgress = clamp01(window.scrollY / getMaxScroll());
  }

  function tick(nowMs) {
    if (!isProcessActive) return;

    const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
    lastFrameMs = nowMs;

    if (prefersReducedMotion) {
      smoothProgress = targetProgress;
    } else {
      const alpha = 1 - Math.exp(-CONFIG.damping * dt);
      const diff = targetProgress - smoothProgress;
      smoothProgress =
        Math.abs(diff) < 0.00005 ? targetProgress : smoothProgress + diff * alpha;
    }

    if (videoReady && duration) {
      const vt = progressToVideoTime(smoothProgress);
      requestVideoSeek(vt);
      timeReadout.textContent = formatFigmaTime(vt);
    }

    progressFill.style.transform = `scaleX(${smoothProgress.toFixed(5)})`;
    renderBeatForProgress(smoothProgress);

    rafId = requestAnimationFrame(tick);
  }

  // =========================================================
  // 3. View Switching (Main Screen <-> Video Scroll Screen)
  // =========================================================
  function enterVideoScreen(pushHash = true, useFullscreen = true) {
    if (isProcessActive) return;
    isProcessActive = true;

    if (useFullscreen) {
      enterFullscreen();
    }

    if (blobUrl) {
      attachVideoSource(blobUrl);
    } else {
      if (fetchController) {
        fetchController.abort();
        fetchController = null;
      }
      streamStatus.hidden = false;
      attachVideoSource(ACTIVE_VIDEO_URL);
    }

    unlockMobileVideo();

    mainScreen.hidden = true;
    videoScreen.hidden = false;

    window.scrollTo(0, 0);
    targetProgress = 0;
    smoothProgress = 0;
    activeBeatIdx = -1;
    renderBeatForProgress(0);
    progressFill.style.transform = "scaleX(0)";
    timeReadout.textContent = formatFigmaTime(CONFIG.startTimeOffsetSec);

    if (videoReady && duration) {
      lastSeekTarget = -1;
      requestVideoSeek(progressToVideoTime(0));
    }

    if (pushHash && window.location.hash !== "#process") {
      history.pushState({ view: "process" }, "", "#process");
    }

    lastFrameMs = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  function exitVideoScreen(pushHash = true) {
    if (!isProcessActive) return;
    isProcessActive = false;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }

    exitFullscreen();

    videoScreen.hidden = true;
    mainScreen.hidden = false;
    window.scrollTo(0, 0);

    if (pushHash && window.location.hash === "#process") {
      history.pushState({ view: "main" }, "", window.location.pathname);
    }

    if (!blobUrl && !videoReady) {
      videoAttached = false;
      startBackgroundPreload();
    }
  }

  enterProcessBtn.addEventListener("click", () => {
    if (enterProcessBtn.disabled) return;
    enterVideoScreen(true, true);
  });
  footerEnterBtn.addEventListener("click", () => {
    if (footerEnterBtn.disabled) return;
    enterVideoScreen(true, true);
  });
  backToDocsBtn.addEventListener("click", () => exitVideoScreen(true));

  replayBtn.addEventListener("click", () => {
    window.scrollTo({
      top: 0,
      behavior: prefersReducedMotion ? "auto" : "smooth",
    });
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isProcessActive) {
      exitVideoScreen(true);
    }
  });

  window.addEventListener("popstate", () => {
    if (window.location.hash === "#process") {
      enterVideoScreen(false, false);
    } else {
      exitVideoScreen(false);
    }
  });

  window.addEventListener("scroll", updateTargetFromScroll, { passive: true });
  window.addEventListener("resize", updateTargetFromScroll, { passive: true });

  if (window.location.hash === "#process") {
    enterVideoScreen(false, false);
  }
})();