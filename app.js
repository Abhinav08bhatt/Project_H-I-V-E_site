/* ============================================================================
   PROJECT K.I.D.N.A.P: report view, sequence viewer and scroll-scrub engine
   ============================================================================ */
const CONFIG = {
  desktopVideoUrl: "assets/bg_scrub.mp4",
  mobileVideoUrl: "assets/bg_scrub_mobile.mp4",
  mobileBreakpointPx: 820,
  scrollHeightVh: 1100,
  fps: 24,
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
    desc: "Scroll to move through the capture sequence. Scroll back to reverse it.",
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

  const $ = (id) => document.getElementById(id);
  const mainScreen = $("mainScreen");
  const videoScreen = $("videoScreen");
  const viewer = $("viewer");
  const enterProcessBtn = $("enterProcessBtn");
  const enterBtnFill = $("enterBtnFill");
  const enterBtnMeta = $("enterBtnMeta");
  const scrollTrack = $("scrollTrack");
  const bgVideo = $("bgVideo");
  const streamStatus = $("streamStatus");
  const sidewaysBtn = $("sidewaysBtn");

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

  function setButtonsLocked(locked) {
    enterProcessBtn.disabled = locked;
    document.querySelectorAll("#phaseRows button").forEach((b) => (b.disabled = locked));
  }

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
            setButtonsLocked(true);
          }
        } else {
          const mb = (received / (1024 * 1024)).toFixed(1);
          enterBtnMeta.textContent = `${mb} MB`;
          setButtonsLocked(true);
        }
      }

      const blob = new Blob(chunks, { type: "video/mp4" });
      blobUrl = URL.createObjectURL(blob);
      enterBtnFill.style.transform = "scaleX(1)";
      enterBtnMeta.textContent = "Ready";
      setButtonsLocked(false);

      attachVideoSource(blobUrl);
    } catch (err) {
      if (err.name !== "AbortError") {
        enterBtnMeta.textContent = "Will stream";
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

  function formatTime(sec) {
    const t = Math.max(0, Math.round(sec * 10));
    const mm = String(Math.floor(t / 600)).padStart(2, "0");
    const ss = String(Math.floor(t / 10) % 60).padStart(2, "0");
    return `${mm}:${ss}.${t % 10}`;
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

  // Length of the scrubbed footage (used before metadata has loaded)
  const SPAN = 103.875 - CONFIG.startTimeOffsetSec;
  const LAST = MISSION_BEATS.length - 1;

  const segmentButtons = MISSION_BEATS.map((b, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = i;
    btn.title = b.title;
    btn.setAttribute("aria-label", `Go to phase ${i}: ${b.title}`);
    btn.style.flex = `${Math.min(1, b.end) - b.start} 1 0`;
    btn.addEventListener("click", () => goToBeat(i));
    $("segments").appendChild(btn);

    const row = $("phaseRows").insertRow();
    row.insertCell().textContent = i;
    const open = document.createElement("button");
    open.type = "button";
    open.textContent = b.title;
    open.disabled = enterProcessBtn.disabled;
    open.addEventListener("click", () => {
      enterVideoScreen(true, true);
      goToBeat(i);
    });
    row.insertCell().appendChild(open);
    row.insertCell().textContent = formatTime(b.start * SPAN);
    return btn;
  });

  for (let s = 0; s < SPAN; s += 10) {
    const tick = document.createElement("span");
    tick.textContent = `${s} s`;
    tick.style.left = `${(s / SPAN) * 100}%`;
    $("scale").appendChild(tick);
  }

  function goToBeat(i) {
    const b = MISSION_BEATS[Math.max(0, Math.min(LAST, i))];
    const p = b.start === 0 ? 0 : b.start + 0.004;
    window.scrollTo(0, p * getMaxScroll());
    updateTargetFromScroll();
  }

  function beatIndex(p) {
    const i = MISSION_BEATS.findIndex((b) => p >= b.start && p < b.end);
    return i < 0 ? LAST : i;
  }

  function render(p) {
    const idx = beatIndex(p);
    if (idx !== activeBeatIdx) {
      activeBeatIdx = idx;
      $("beatTitle").textContent = MISSION_BEATS[idx].title;
      $("beatDesc").textContent = MISSION_BEATS[idx].desc;
      $("phaseReadout").textContent = `${idx} of ${LAST}`;
      segmentButtons.forEach((btn, i) =>
        i === idx ? btn.setAttribute("aria-current", "step") : btn.removeAttribute("aria-current")
      );
      $("prevBtn").disabled = idx === 0;
      $("nextBtn").disabled = idx === LAST;
    }

    const vt = duration ? progressToVideoTime(p) : CONFIG.startTimeOffsetSec + p * SPAN;
    $("timeReadout").textContent = formatTime(vt - CONFIG.startTimeOffsetSec);
    $("frameReadout").textContent = Math.floor(vt * CONFIG.fps);
    $("pctReadout").textContent = `${Math.round(p * 100)}%`;
    $("playhead").style.transform = `translateX(${(p * 100).toFixed(3)}%)`;
    $("scrollHint").style.visibility = p > 0.04 ? "hidden" : "visible";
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
      requestVideoSeek(progressToVideoTime(smoothProgress));
    }
    render(smoothProgress);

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
    updateLayout();
    render(0);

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
    setSideways(false);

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

  // =========================================================
  // 4. Layout: compact (landscape phone) and sideways view
  // =========================================================
  let sideways = false;

  function updateLayout() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (sideways && w > h) sideways = false; // the phone itself has rotated
    const compact = sideways || (w > h && h <= 520);
    viewer.classList.toggle("sideways", sideways);
    viewer.classList.toggle("compact", compact);
    viewer.style.setProperty("--view-w", `${sideways ? h : w}px`);
    viewer.style.setProperty("--view-h", `${sideways ? w : h}px`);
    sidewaysBtn.textContent = sideways ? "Upright view" : "Sideways view";
    sidewaysBtn.setAttribute("aria-pressed", String(sideways));
  }

  function setSideways(on) {
    sideways = on;
    updateLayout();
  }

  sidewaysBtn.addEventListener("click", () => setSideways(!sideways));

  // When turned, the reader's "swipe up" is a horizontal swipe on the screen
  let touchX = null;
  viewer.addEventListener("touchstart", (e) => (touchX = e.touches[0].clientX), { passive: true });
  viewer.addEventListener("touchmove", (e) => {
    if (!sideways || touchX === null) return;
    const x = e.touches[0].clientX;
    window.scrollBy(0, (x - touchX) * 4);
    touchX = x;
  }, { passive: true });

  // =========================================================
  // 5. Theme
  // =========================================================
  const themeButtons = document.querySelectorAll(".theme-btn");
  function setTheme(theme) {
    document.documentElement.dataset.theme = theme;
    themeButtons.forEach((b) => (b.textContent = theme === "dark" ? "Light mode" : "Dark mode"));
    try { localStorage.setItem("kdn-theme", theme); } catch (_) {}
  }
  let savedTheme = "light";
  try { savedTheme = localStorage.getItem("kdn-theme") || "light"; } catch (_) {}
  setTheme(savedTheme);
  themeButtons.forEach((b) =>
    b.addEventListener("click", () =>
      setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark")
    )
  );

  enterProcessBtn.addEventListener("click", () => enterVideoScreen(true, true));
  $("backToDocsBtn").addEventListener("click", () => exitVideoScreen(true));
  $("prevBtn").addEventListener("click", () => goToBeat(beatIndex(targetProgress) - 1));
  $("nextBtn").addEventListener("click", () => goToBeat(beatIndex(targetProgress) + 1));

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
  // Rotating or resizing changes the page height, so keep the same moment on screen
  window.addEventListener("resize", () => {
    updateLayout();
    if (isProcessActive) window.scrollTo(0, targetProgress * getMaxScroll());
  });

  if (window.location.hash === "#process") {
    enterVideoScreen(false, false);
  }
})();