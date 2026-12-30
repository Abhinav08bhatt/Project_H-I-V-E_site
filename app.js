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

// Phase times. start/end are fractions of the scrubbed footage:
// (video seconds - 3.5) / 100.375
const MISSION_BEATS = [
  { start: 0.0, end: 0.105, phase: "Orbit", title: "Low Earth orbit", desc: "About 400 km up, loose pieces of old hardware drift past. Each circles Earth at several kilometres every second." }, // video 3.5s
  { start: 0.105, end: 0.164, phase: "Scanning", title: "Scanning the orbit", desc: "The carrier spacecraft searches the space around it for debris that is close enough to collect." }, // video 14.0s
  { start: 0.164, end: 0.201, phase: "Detected", title: "Debris detected", desc: "A fragment about 0.30 m across is found 240 m away. It becomes the target." }, // video 20.0s
  { start: 0.201, end: 0.24, phase: "Clearance", title: "Ground clearance", desc: "Nothing is released yet. The carrier asks the ground team for permission first." }, // video 23.7s
  { start: 0.24, end: 0.311, phase: "Deploy", title: "Pod deployment", desc: "Permission is granted. One pod leaves its docking bay and fires its engine to move away." }, // video 27.6s
  { start: 0.311, end: 0.463, phase: "Approach", title: "Intercept approach", desc: "The pod closes in on a tumbling piece of gold thermal foil, lining its open mouth up with it." }, // video 34.7s
  { start: 0.463, end: 0.563, phase: "Capture", title: "Capture", desc: "The doors open, the foil drifts into a chamber lined with soft bristles, and the doors close behind it." }, // video 50.0s
  { start: 0.563, end: 0.66, phase: "Return", title: "Return to carrier", desc: "With the debris inside, small thrusters turn the pod around and the main engine takes it back." }, // video 60.0s
  { start: 0.66, end: 0.78, phase: "Docking", title: "Docking", desc: "The pod slows for its final approach, latches into its bay, and the debris is stored." }, // video 69.7s
  { start: 0.78, end: 0.85, phase: "Field", title: "A debris field", desc: "Some places hold many fragments close together. One pod at a time would be too slow." }, // video 81.8s
  { start: 0.85, end: 0.941, phase: "Swarm", title: "Swarm deployment", desc: "Several pods leave at once, each heading for a different fragment." }, // video 88.8s
  { start: 0.941, end: 1.01, phase: "End", title: "Project K.I.D.N.A.P", desc: "End of the sequence. Scroll back up to replay any part of it." }, // video 98.0s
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