/*
 * script.js: Layered multi-flower sequence renderer.
 * - Dark, audio-reactive experience with lazy bloom sequence loading.
 * - Bloom frames are black-keyed on demand and cached with LRU limits.
 * - About 15 total instances per load (Blue/Daisy/Mystic: 4 each, Yellow: 3).
 * - Large tiers sit behind small tiers.
 * - Same-size tiers are spaced apart to avoid clumping.
 * - Audio drives sequence progress + palette-shifted atmosphere + layered abstract motion.
 */

const menuScreen = document.getElementById("menu-screen");
const experienceScreen = document.getElementById("experience-screen");
const enterBtn = document.getElementById("enter-btn");
const menuStatus = document.getElementById("menu-status");
const menuFlowerLayer = document.getElementById("menu-flower-layer");
const bgNight = document.getElementById("bg-night");
const bgSunrise = document.getElementById("bg-sunrise");

const visualCanvas = document.getElementById("visual-canvas");
const visualCtx = visualCanvas ? visualCanvas.getContext("2d", { alpha: true }) : null;

const bloomLayer = document.getElementById("bloom-layer");
const idleTooltip = document.getElementById("idle-tooltip");
const relaxationTextLayer = document.getElementById("relaxation-text-layer");

const vineMeter = document.getElementById("vine-meter");
const vineStem = document.getElementById("vine-stem");
const vineLeaves = Array.from(document.querySelectorAll(".vine-leaf"));
const micDot = document.getElementById("mic-dot");
const micLabel = document.getElementById("mic-label");

const RENDER_CONFIG = {
  maxFrameScan: 700,
  blackKeyHardThreshold: 14,
  blackKeySoftThreshold: 48,
  baseMaxWidthRatio: 0.3,
  baseMaxHeightRatio: 0.84,
  maxCachedFramesPerSequence: 24,
  initialPrimeFrameCount: 2,
  prefetchIntervalMs: 90
};

const LAYOUT_CONFIG = {
  minInstancesPerType: 3,
  maxInstancesPerType: 4,
  targetTotalInstances: 15,
  // Giant / large / medium / small. Big tiers are intentionally dramatic.
  sizeTiers: [
    { name: "giant", scale: 2.05, zIndex: 1 },
    { name: "large", scale: 1.45, zIndex: 2 },
    { name: "medium", scale: 1.05, zIndex: 3 },
    { name: "small", scale: 0.72, zIndex: 4 }
  ],
  forestXMinPercent: 6,
  forestXMaxPercent: 94,
  minSameTierDistancePercent: 16,
  minLargeTierDistancePercent: 11,
  minSimilarScaleDistancePercent: 10,
  minSameFlowerBaseDistancePercent: 24,
  sameFlowerScaleDistanceMultiplier: 9
};

const SEQUENCE_CONFIGS = [
  {
    label: "Daisy Sequence",
    basePath: "assets/blooms/Daisy Sequence/",
    minInstances: 4,
    maxInstances: 4,
    patterns: [
      { label: "daisy###.png", prefix: "daisy", start: 0, pad: 3, suffix: ".png" },
      { label: "daisy_####.png (1-based)", prefix: "daisy_", start: 1, pad: 4, suffix: ".png" },
      { label: "frame_####.png (1-based)", prefix: "frame_", start: 1, pad: 4, suffix: ".png" },
      { label: "frame_####.png (0-based)", prefix: "frame_", start: 0, pad: 4, suffix: ".png" }
    ]
  },
  {
    label: "Blue Rose Sequence",
    basePath: "assets/blooms/Blue Rose Sequence/",
    minInstances: 4,
    maxInstances: 4,
    patterns: [
      { label: "BlueRose###.png", prefix: "BlueRose", start: 0, pad: 3, suffix: ".png" },
      { label: "blue_rose###.png", prefix: "blue_rose", start: 0, pad: 3, suffix: ".png" },
      { label: "blue_rose_####.png (1-based)", prefix: "blue_rose_", start: 1, pad: 4, suffix: ".png" },
      { label: "frame_####.png (1-based)", prefix: "frame_", start: 1, pad: 4, suffix: ".png" },
      { label: "frame_####.png (0-based)", prefix: "frame_", start: 0, pad: 4, suffix: ".png" }
    ]
  },
  {
    label: "Mystic Rose Sequence",
    basePath: "assets/blooms/Mystic Rose Sequence/",
    minInstances: 4,
    maxInstances: 4,
    patterns: [
      { label: "mystic_rose###.png", prefix: "mystic_rose", start: 0, pad: 3, suffix: ".png" },
      { label: "mystic_rose_####.png (1-based)", prefix: "mystic_rose_", start: 1, pad: 4, suffix: ".png" },
      { label: "frame_####.png (1-based)", prefix: "frame_", start: 1, pad: 4, suffix: ".png" },
      { label: "frame_####.png (0-based)", prefix: "frame_", start: 0, pad: 4, suffix: ".png" }
    ]
  },
  {
    label: "Yellow Rose Sequence",
    basePath: "assets/blooms/Yellow Rose Sequence/",
    minInstances: 3,
    maxInstances: 4,
    patterns: [
      { label: "YellowRose###.png", prefix: "YellowRose", start: 0, pad: 3, suffix: ".png" },
      { label: "yellow_rose###.png", prefix: "yellow_rose", start: 0, pad: 3, suffix: ".png" },
      { label: "yellow_rose_####.png (1-based)", prefix: "yellow_rose_", start: 1, pad: 4, suffix: ".png" },
      { label: "frame_####.png (1-based)", prefix: "frame_", start: 1, pad: 4, suffix: ".png" },
      { label: "frame_####.png (0-based)", prefix: "frame_", start: 0, pad: 4, suffix: ".png" }
    ]
  }
];

const audioConfig = {
  gainMultiplier: 1.9,
  threshold: 0.015,
  analyserSmoothing: 0.45
};

const IDLE_TOOLTIP_DELAY_SEC = 10;
const RELAX_BUILD_TRIGGER_SEC = 10;
const RELAX_HOLD_SEC = 15;
const RELAX_STATES = Object.freeze({
  BASE: "BASE",
  BUILDING: "BUILDING",
  MAX: "MAX_RELAXATION"
});
const IDLE_GUIDANCE_LINE = "Use your voice to bring it to life.";
const BUILD_GUIDANCE_LINES = [
  "hold your voice...",
  "stay with the sound",
  "let it build"
];
const BUILD_GUIDANCE_TRIGGER_SEC = 0.22;
const BUILD_GUIDANCE_VISIBLE_SEC = 3.2;
const MAX_RELAX_CUE_LINE = "You've arrived";
const MAX_RELAX_CUE_VISIBLE_SEC = 2.2;
const MAX_RELAX_FLASH_DECAY_PER_SEC = 0.78;

const MENU_FLOWER_SOURCES = [
  "assets/blooms/Blue Rose Sequence/BlueRose191.png",
  "assets/blooms/Yellow Rose Sequence/YellowRose191.png",
  "assets/blooms/Daisy Sequence/daisy120.png",
  "assets/blooms/Mystic Rose Sequence/mystic_rose120.png"
];

const MENU_FLOWER_EDGE_CONFIG = Object.freeze({
  horizontalSpacingPx: 280,
  verticalSpacingPx: 340,
  widthMinPx: 150,
  widthMaxPx: 220,
  verticalHeightMinPx: 170,
  verticalHeightMaxPx: 250,
  horizontalStartT: 0.05,
  horizontalEndT: 0.95,
  verticalStartT: 0.12,
  verticalEndT: 0.88,
  edgeInsetPx: 0
});

const audioState = {
  audioContext: null,
  analyser: null,
  waveformData: null,
  isListening: false,
  smoothedVolume: 0
};

const bloomState = {
  progress: 0,
  progressVelocity: 0,
  sequences: SEQUENCE_CONFIGS.map((config) => {
    return {
      label: config.label,
      basePath: config.basePath,
      minInstances: config.minInstances,
      maxInstances: config.maxInstances,
      patterns: config.patterns,
      frameCount: 0,
      patternLabel: null,
      selectedPattern: null,
      frameCache: new Map(),
      frameLoadPromises: new Map(),
      failedFrameIndexes: new Set(),
      lastFrameIndex: 0,
      lastFrame: null,
      lastPrefetchMs: 0
    };
  }),
  instances: []
};

const visualState = {
  width: window.innerWidth,
  height: window.innerHeight,
  dpr: Math.max(1, Math.min(window.devicePixelRatio || 1, 2)),
  blueLift: 0,
  colorPhase: 0,
  hue: 208,
  energy: 0,
  particles: [],
  streaks: [],
  bursts: [],
  lastVolume: 0,
  maxCueFlash: 0
};

const vineState = {
  growth: 0,
  swayPhase: Math.random() * Math.PI * 2,
  leafProfiles: vineLeaves.map((_, index) => {
    return {
      phase: (index * 0.82) + randomRange(0, 0.55),
      scaleBias: randomRange(0.88, 1.14),
      glowBias: randomRange(0.85, 1.2),
      nudgeBias: randomRange(-1, 1),
      rate: randomRange(0.0009, 0.00145)
    };
  })
};

const guidanceState = {
  silenceSec: 0,
  isVisible: false,
  holdSec: 0,
  buildCueLocked: false,
  buildCueIndex: 0,
  maxCueSec: 0,
  maxCueActive: false
};

const relaxationState = {
  mode: RELAX_STATES.BASE,
  sustainedAudioSec: 0,
  holdRemainingSec: 0,
  visualMix: 0,
  textMix: 0
};

const menuFlowerState = {
  loadingPromise: null,
  keyedFrames: [],
  orientedFrames: {
    bottom: [],
    top: [],
    left: [],
    right: []
  }
};

let isExperienceRunning = false;

enterBtn.addEventListener("click", startExperience);
window.addEventListener("resize", handleResize);

initializeMenuFlowers();
handleResize();

async function startExperience() {
  if (isExperienceRunning) {
    return;
  }

  if (!bloomLayer) {
    menuStatus.textContent = "Bloom layer is unavailable.";
    return;
  }

  if (!visualCanvas || !visualCtx) {
    menuStatus.textContent = "Visual canvas is unavailable.";
    return;
  }

  enterBtn.disabled = true;
  menuStatus.textContent = "Requesting microphone and preparing blooms...";

  try {
    await Promise.all([
      setupMicrophone(),
      bootstrapBloomSequences()
    ]);
    initializeBloomInstances();
    initializeVisualOverlay();
  } catch (error) {
    console.error("Startup failed:", error);
    menuStatus.textContent = "Could not start. Check microphone permission and sequence files.";
    enterBtn.disabled = false;
    return;
  }

  menuScreen.classList.add("hidden");
  experienceScreen.classList.remove("hidden");

  isExperienceRunning = true;
  micLabel.textContent = "Microphone";
  guidanceState.silenceSec = 0;
  guidanceState.isVisible = false;
  guidanceState.holdSec = 0;
  guidanceState.buildCueLocked = false;
  guidanceState.maxCueSec = 0;
  guidanceState.maxCueActive = false;
  relaxationState.mode = RELAX_STATES.BASE;
  relaxationState.sustainedAudioSec = 0;
  relaxationState.holdRemainingSec = 0;
  relaxationState.visualMix = 0;
  relaxationState.textMix = 0;
  if (idleTooltip) {
    idleTooltip.textContent = IDLE_GUIDANCE_LINE;
    idleTooltip.classList.remove("is-visible");
    idleTooltip.classList.remove("is-max-cue");
  }
  if (relaxationTextLayer) {
    relaxationTextLayer.style.setProperty("--relax-text-opacity", "0");
  }
  kickoffLazyFrameWarmup();
  requestAnimationFrame(frameLoop);
}

async function setupMicrophone() {
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
    throw new Error("getUserMedia unavailable");
  }

  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) {
    throw new Error("Web Audio API unavailable");
  }

  audioState.audioContext = new AudioContextClass();
  audioState.analyser = audioState.audioContext.createAnalyser();
  audioState.analyser.fftSize = 2048;
  audioState.analyser.smoothingTimeConstant = audioConfig.analyserSmoothing;
  audioState.waveformData = new Uint8Array(audioState.analyser.fftSize);

  const source = audioState.audioContext.createMediaStreamSource(stream);
  source.connect(audioState.analyser);

  if (audioState.audioContext.state === "suspended") {
    await audioState.audioContext.resume();
  }

  audioState.isListening = true;
}

async function bootstrapBloomSequences() {
  const summary = await Promise.all(bloomState.sequences.map(async (sequence) => {
    const detection = await detectSequencePattern(sequence);
    sequence.selectedPattern = detection.pattern;
    sequence.frameCount = detection.frameCount;
    sequence.patternLabel = detection.patternLabel;

    if (sequence.frameCount === 0) {
      throw new Error(`No frames loaded for ${sequence.label}`);
    }

    // Prime only the first few frames so entry is fast.
    const primeCount = Math.min(RENDER_CONFIG.initialPrimeFrameCount, sequence.frameCount);
    const primeTasks = [];
    for (let i = 0; i < primeCount; i += 1) {
      primeTasks.push(ensureFrameCached(sequence, i));
    }
    await Promise.all(primeTasks);

    return `${sequence.label}: ${sequence.frameCount}`;
  }));

  menuStatus.textContent = `Ready (${summary.join(" | ")})`;
}

async function detectSequencePattern(sequence) {
  for (const pattern of sequence.patterns) {
    const frameCount = await countFramesForPattern(sequence.basePath, pattern);
    if (frameCount > 0) {
      return {
        pattern,
        frameCount,
        patternLabel: pattern.label
      };
    }
  }

  throw new Error(`No supported frame naming pattern found for ${sequence.label}`);
}

async function countFramesForPattern(basePath, pattern) {
  const maxOffset = RENDER_CONFIG.maxFrameScan - 1;
  if (maxOffset < 0) {
    return 0;
  }

  const existsAtStart = await doesFrameExist(basePath, pattern, pattern.start);
  if (!existsAtStart) {
    return 0;
  }

  // Exponential search for upper bound.
  let lastGoodOffset = 0;
  let probeOffset = 1;
  while (probeOffset <= maxOffset) {
    const frameNumber = pattern.start + probeOffset;
    const exists = await doesFrameExist(basePath, pattern, frameNumber);
    if (!exists) {
      break;
    }
    lastGoodOffset = probeOffset;
    probeOffset *= 2;
  }

  // Binary search within [lastGoodOffset + 1, probeOffset - 1].
  let left = lastGoodOffset + 1;
  let right = Math.min(maxOffset, probeOffset - 1);
  while (left <= right) {
    const mid = Math.floor((left + right) / 2);
    const frameNumber = pattern.start + mid;
    const exists = await doesFrameExist(basePath, pattern, frameNumber);
    if (exists) {
      lastGoodOffset = mid;
      left = mid + 1;
    } else {
      right = mid - 1;
    }
  }

  return lastGoodOffset + 1;
}

async function doesFrameExist(basePath, pattern, frameNumber) {
  try {
    await loadImageFrame(buildFrameSource(basePath, pattern, frameNumber));
    return true;
  } catch (error) {
    return false;
  }
}

function buildFrameSource(basePath, pattern, frameNumber) {
  const fileName = `${pattern.prefix}${String(frameNumber).padStart(pattern.pad, "0")}${pattern.suffix}`;
  return `${basePath}${fileName}`;
}

function loadImageFrame(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    image.addEventListener("load", () => resolve(image), { once: true });
    image.addEventListener("error", () => reject(new Error(`Failed to load ${src}`)), { once: true });
    image.src = src;
  });
}

function createBlackKeyedFrame(image) {
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;

  const frameCanvas = document.createElement("canvas");
  frameCanvas.width = width;
  frameCanvas.height = height;

  const frameCtx = frameCanvas.getContext("2d", { willReadFrequently: true });
  if (!frameCtx) {
    return frameCanvas;
  }

  frameCtx.clearRect(0, 0, width, height);
  frameCtx.drawImage(image, 0, 0, width, height);

  // Black-key removal:
  // hard threshold -> fully transparent; soft band -> smooth alpha falloff.
  const frameData = frameCtx.getImageData(0, 0, width, height);
  const pixels = frameData.data;
  const hard = RENDER_CONFIG.blackKeyHardThreshold;
  const soft = RENDER_CONFIG.blackKeySoftThreshold;

  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    const brightness = Math.max(r, g, b);

    if (brightness <= hard) {
      pixels[i + 3] = 0;
      continue;
    }

    if (brightness < soft) {
      const alphaFactor = (brightness - hard) / (soft - hard);
      pixels[i + 3] = Math.round(pixels[i + 3] * alphaFactor);
    }
  }

  frameCtx.putImageData(frameData, 0, 0);
  return frameCanvas;
}

function trimTransparentCanvas(sourceCanvas, alphaThreshold = 6) {
  const sourceCtx = sourceCanvas.getContext("2d", { willReadFrequently: true });
  if (!sourceCtx) {
    return sourceCanvas;
  }

  const width = sourceCanvas.width;
  const height = sourceCanvas.height;
  const pixels = sourceCtx.getImageData(0, 0, width, height).data;

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const alpha = pixels[((y * width) + x) * 4 + 3];
      if (alpha <= alphaThreshold) {
        continue;
      }

      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }

  // Keep original frame if everything is transparent or already tight.
  if (maxX < minX || maxY < minY) {
    return sourceCanvas;
  }
  if (minX === 0 && minY === 0 && maxX === width - 1 && maxY === height - 1) {
    return sourceCanvas;
  }

  const trimWidth = (maxX - minX) + 1;
  const trimHeight = (maxY - minY) + 1;
  const trimmedCanvas = document.createElement("canvas");
  trimmedCanvas.width = trimWidth;
  trimmedCanvas.height = trimHeight;

  const trimmedCtx = trimmedCanvas.getContext("2d", { alpha: true });
  if (!trimmedCtx) {
    return sourceCanvas;
  }
  trimmedCtx.clearRect(0, 0, trimWidth, trimHeight);
  trimmedCtx.drawImage(
    sourceCanvas,
    minX,
    minY,
    trimWidth,
    trimHeight,
    0,
    0,
    trimWidth,
    trimHeight
  );

  return trimmedCanvas;
}

function rotateCanvas(sourceCanvas, degrees) {
  const radians = (degrees * Math.PI) / 180;
  const absCos = Math.abs(Math.cos(radians));
  const absSin = Math.abs(Math.sin(radians));
  const sourceWidth = sourceCanvas.width;
  const sourceHeight = sourceCanvas.height;

  const outputWidth = Math.max(1, Math.ceil((sourceWidth * absCos) + (sourceHeight * absSin)));
  const outputHeight = Math.max(1, Math.ceil((sourceWidth * absSin) + (sourceHeight * absCos)));

  const rotatedCanvas = document.createElement("canvas");
  rotatedCanvas.width = outputWidth;
  rotatedCanvas.height = outputHeight;

  const rotatedCtx = rotatedCanvas.getContext("2d", { alpha: true });
  if (!rotatedCtx) {
    return sourceCanvas;
  }

  rotatedCtx.clearRect(0, 0, outputWidth, outputHeight);
  rotatedCtx.translate(outputWidth / 2, outputHeight / 2);
  rotatedCtx.rotate(radians);
  rotatedCtx.drawImage(sourceCanvas, -sourceWidth / 2, -sourceHeight / 2);

  return rotatedCanvas;
}

function initializeMenuFlowers() {
  if (!menuFlowerLayer || menuFlowerState.loadingPromise) {
    return;
  }

  menuFlowerState.loadingPromise = Promise.all(
    MENU_FLOWER_SOURCES.map((src) => {
      return loadImageFrame(src)
        .then((image) => createBlackKeyedFrame(image))
        .catch(() => null);
    })
  ).then((frames) => {
    menuFlowerState.keyedFrames = frames
      .filter(Boolean)
      .map((frame) => trimTransparentCanvas(frame));

    menuFlowerState.orientedFrames.bottom = menuFlowerState.keyedFrames;
    menuFlowerState.orientedFrames.top = menuFlowerState.keyedFrames.map((frame) => {
      return trimTransparentCanvas(rotateCanvas(frame, 180));
    });
    menuFlowerState.orientedFrames.left = menuFlowerState.keyedFrames.map((frame) => {
      return trimTransparentCanvas(rotateCanvas(frame, 90));
    });
    menuFlowerState.orientedFrames.right = menuFlowerState.keyedFrames.map((frame) => {
      return trimTransparentCanvas(rotateCanvas(frame, -90));
    });

    layoutMenuFlowers();
  });
}

function layoutMenuFlowers() {
  if (!menuFlowerLayer) {
    return;
  }

  menuFlowerLayer.innerHTML = "";

  if (menuFlowerState.keyedFrames.length === 0) {
    return;
  }

  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const edgeInset = MENU_FLOWER_EDGE_CONFIG.edgeInsetPx;

  const horizontalCount = Math.max(
    5,
    Math.ceil(viewportWidth / MENU_FLOWER_EDGE_CONFIG.horizontalSpacingPx) + 1
  );
  const verticalCount = Math.max(
    3,
    Math.ceil(viewportHeight / MENU_FLOWER_EDGE_CONFIG.verticalSpacingPx) + 1
  );

  const placeEdgeFlowers = (edge, count, edgeSeed) => {
    const pool = menuFlowerState.orientedFrames[edge];
    if (!pool || pool.length === 0) {
      return;
    }

    const verticalEdge = edge === "left" || edge === "right";
    const startT = verticalEdge
      ? MENU_FLOWER_EDGE_CONFIG.verticalStartT
      : MENU_FLOWER_EDGE_CONFIG.horizontalStartT;
    const endT = verticalEdge
      ? MENU_FLOWER_EDGE_CONFIG.verticalEndT
      : MENU_FLOWER_EDGE_CONFIG.horizontalEndT;
    const spanPx = verticalEdge
      ? (viewportHeight * (endT - startT))
      : (viewportWidth * (endT - startT));
    const stepPx = count <= 1 ? spanPx : (spanPx / (count - 1));

    for (let i = 0; i < count; i += 1) {
      const baseT = count <= 1 ? 0.5 : (i / (count - 1));
      const t = lerp(startT, endT, baseT);
      const source = pool[(i + edgeSeed) % pool.length];
      if (!source) {
        continue;
      }

      const seed = Math.abs(Math.sin((i + 1) * (edgeSeed + 1) * 12.9898));
      const ratio = source.height / source.width;
      let flowerWidth = MENU_FLOWER_EDGE_CONFIG.widthMinPx + (
        (MENU_FLOWER_EDGE_CONFIG.widthMaxPx - MENU_FLOWER_EDGE_CONFIG.widthMinPx) * seed
      );
      let flowerHeight = flowerWidth * ratio;

      if (verticalEdge) {
        const targetHeight = MENU_FLOWER_EDGE_CONFIG.verticalHeightMinPx + (
          (MENU_FLOWER_EDGE_CONFIG.verticalHeightMaxPx - MENU_FLOWER_EDGE_CONFIG.verticalHeightMinPx) * seed
        );
        const cappedHeight = Math.min(targetHeight, stepPx * 0.88);
        flowerHeight = Math.max(120, cappedHeight);
        flowerWidth = flowerHeight / Math.max(0.001, ratio);
      } else {
        const cappedWidth = Math.min(flowerWidth, stepPx * 0.9);
        flowerWidth = Math.max(120, cappedWidth);
        flowerHeight = flowerWidth * ratio;
      }

      const canvas = document.createElement("canvas");
      canvas.className = "menu-flower-canvas";
      canvas.width = source.width;
      canvas.height = source.height;

      const ctx = canvas.getContext("2d", { alpha: true });
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      }

      canvas.style.width = `${flowerWidth.toFixed(1)}px`;
      canvas.style.height = `${flowerHeight.toFixed(1)}px`;

      if (edge === "bottom") {
        const x = t * viewportWidth;
        canvas.style.left = `${x.toFixed(1)}px`;
        canvas.style.bottom = `${edgeInset.toFixed(1)}px`;
        canvas.style.transform = "translate(-50%, 0)";
      } else if (edge === "top") {
        const x = t * viewportWidth;
        canvas.style.left = `${x.toFixed(1)}px`;
        canvas.style.top = `${edgeInset.toFixed(1)}px`;
        canvas.style.transform = "translate(-50%, 0)";
      } else if (edge === "left") {
        const y = t * viewportHeight;
        canvas.style.left = `${edgeInset.toFixed(1)}px`;
        canvas.style.top = `${y.toFixed(1)}px`;
        canvas.style.transform = "translate(0, -50%)";
      } else {
        const y = t * viewportHeight;
        canvas.style.right = `${edgeInset.toFixed(1)}px`;
        canvas.style.top = `${y.toFixed(1)}px`;
        canvas.style.transform = "translate(0, -50%)";
      }

      menuFlowerLayer.appendChild(canvas);
    }
  };

  // Line every edge with repeated flower frames.
  placeEdgeFlowers("bottom", horizontalCount, 1);
  placeEdgeFlowers("top", horizontalCount, 2);
  placeEdgeFlowers("left", verticalCount, 3);
  placeEdgeFlowers("right", verticalCount, 4);
}

function getSequenceFrameIndex(sequence, progress) {
  if (!sequence || sequence.frameCount <= 1) {
    return 0;
  }

  const clampedProgress = clamp(progress, 0, 1);
  return Math.round(clampedProgress * (sequence.frameCount - 1));
}

function getRenderableFrame(sequence, frameIndex, nowMs) {
  if (!sequence || sequence.frameCount === 0) {
    return null;
  }

  const clampedIndex = Math.round(clamp(frameIndex, 0, Math.max(0, sequence.frameCount - 1)));
  const exactFrame = sequence.frameCache.get(clampedIndex);
  if (exactFrame) {
    sequence.lastFrameIndex = clampedIndex;
    sequence.lastFrame = exactFrame;
    touchSequenceCache(sequence, clampedIndex);
    scheduleSequencePrefetch(sequence, clampedIndex, nowMs);
    return exactFrame;
  }

  ensureFrameCached(sequence, clampedIndex);
  scheduleSequencePrefetch(sequence, clampedIndex, nowMs);

  const fallback = pickNearestCachedFrame(sequence, clampedIndex) || sequence.lastFrame;
  return fallback || null;
}

function ensureFrameCached(sequence, frameIndex) {
  if (!sequence || sequence.frameCount === 0 || !sequence.selectedPattern) {
    return Promise.resolve(null);
  }

  const clampedIndex = Math.round(clamp(frameIndex, 0, Math.max(0, sequence.frameCount - 1)));

  if (sequence.failedFrameIndexes.has(clampedIndex)) {
    return Promise.resolve(null);
  }

  const cached = sequence.frameCache.get(clampedIndex);
  if (cached) {
    touchSequenceCache(sequence, clampedIndex);
    return Promise.resolve(cached);
  }

  const existingPromise = sequence.frameLoadPromises.get(clampedIndex);
  if (existingPromise) {
    return existingPromise;
  }

  const frameNumber = sequence.selectedPattern.start + clampedIndex;
  const src = buildFrameSource(sequence.basePath, sequence.selectedPattern, frameNumber);

  const loadPromise = loadImageFrame(src)
    .then((image) => createBlackKeyedFrame(image))
    .then((keyedFrame) => {
      sequence.frameCache.set(clampedIndex, keyedFrame);
      touchSequenceCache(sequence, clampedIndex);
      enforceSequenceCacheLimit(sequence);
      return keyedFrame;
    })
    .catch(() => {
      sequence.failedFrameIndexes.add(clampedIndex);
      return null;
    })
    .finally(() => {
      sequence.frameLoadPromises.delete(clampedIndex);
    });

  sequence.frameLoadPromises.set(clampedIndex, loadPromise);
  return loadPromise;
}

function touchSequenceCache(sequence, frameIndex) {
  if (!sequence.frameCache.has(frameIndex)) {
    return;
  }

  const frame = sequence.frameCache.get(frameIndex);
  sequence.frameCache.delete(frameIndex);
  sequence.frameCache.set(frameIndex, frame);
}

function enforceSequenceCacheLimit(sequence) {
  while (sequence.frameCache.size > RENDER_CONFIG.maxCachedFramesPerSequence) {
    const oldestIndex = sequence.frameCache.keys().next().value;
    if (oldestIndex === undefined) {
      break;
    }

    // Keep first frame as a stable fallback during reverse/silence.
    if (oldestIndex === 0 && sequence.frameCache.size > 1) {
      const firstFrame = sequence.frameCache.get(0);
      sequence.frameCache.delete(0);
      sequence.frameCache.set(0, firstFrame);
      continue;
    }

    sequence.frameCache.delete(oldestIndex);
  }
}

function pickNearestCachedFrame(sequence, targetIndex) {
  if (!sequence || sequence.frameCache.size === 0) {
    return null;
  }

  let nearestFrame = null;
  let nearestDistance = Infinity;

  for (const [cachedIndex, frame] of sequence.frameCache.entries()) {
    const distance = Math.abs(cachedIndex - targetIndex);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearestFrame = frame;
    }
  }

  return nearestFrame;
}

function scheduleSequencePrefetch(sequence, frameIndex, nowMs) {
  const timestamp = typeof nowMs === "number" ? nowMs : performance.now();
  if ((timestamp - sequence.lastPrefetchMs) < RENDER_CONFIG.prefetchIntervalMs) {
    return;
  }

  sequence.lastPrefetchMs = timestamp;

  const direction = bloomState.progressVelocity >= 0 ? 1 : -1;
  const offsets = direction >= 0
    ? [1, 2, 3, 5, -1]
    : [-1, -2, -3, -5, 1];

  for (const offset of offsets) {
    const candidateIndex = frameIndex + offset;
    if (candidateIndex >= 0 && candidateIndex < sequence.frameCount) {
      ensureFrameCached(sequence, candidateIndex);
    }
  }
}

function initializeBloomInstances() {
  clearDynamicCanvases();
  bloomState.instances = [];

  const placedInstances = [];
  const instanceSpecs = [];
  const countsBySequence = distributeInstanceCounts();

  // Build all required instances first (configured per flower type), then shuffle so
  // the forest doesn't follow a predictable left/center/right grouping.
  for (let sequenceIndex = 0; sequenceIndex < bloomState.sequences.length; sequenceIndex += 1) {
    const sequenceInstanceCount = countsBySequence[sequenceIndex];

    for (let tierIndex = 0; tierIndex < sequenceInstanceCount; tierIndex += 1) {
      const tier = LAYOUT_CONFIG.sizeTiers[Math.min(tierIndex, LAYOUT_CONFIG.sizeTiers.length - 1)];
      const sizeScale = tier.scale + randomRange(-0.08, 0.08);
      instanceSpecs.push({
        sequenceIndex,
        tierIndex,
        sizeScale,
        estimatedWidthPercent: estimateInstanceWidthPercent(sequenceIndex, sizeScale),
        zIndex: tier.zIndex
      });
    }
  }

  shuffleInPlace(instanceSpecs);

  for (let i = 0; i < instanceSpecs.length; i += 1) {
    const spec = instanceSpecs[i];
    const canvas = createDynamicCanvas();
    const xPercent = pickForestXPercent(
      spec.sequenceIndex,
      spec.tierIndex,
      spec.sizeScale,
      spec.estimatedWidthPercent,
      placedInstances
    );

    const instance = {
      sequenceIndex: spec.sequenceIndex,
      tierIndex: spec.tierIndex,
      sizeScale: spec.sizeScale,
      estimatedWidthPercent: spec.estimatedWidthPercent,
      xPercent,
      bottomPx: 0,
      zIndex: spec.zIndex,
      canvas,
      ctx: null
    };

    attachInstanceStyle(instance);
    bloomState.instances.push(instance);
    placedInstances.push({
      xPercent: instance.xPercent,
      tierIndex: instance.tierIndex,
      sizeScale: instance.sizeScale,
      estimatedWidthPercent: instance.estimatedWidthPercent,
      sequenceIndex: instance.sequenceIndex
    });
  }

  for (const instance of bloomState.instances) {
    const sequence = bloomState.sequences[instance.sequenceIndex];
    if (sequence && sequence.frameCount > 0) {
      const initialFrame = getRenderableFrame(sequence, 0);
      if (initialFrame) {
        layoutInstanceCanvas(instance, initialFrame);
      }
      renderInstanceFrame(instance, sequence);
    }
  }
}

function pickForestXPercent(sequenceIndex, tierIndex, sizeScale, estimatedWidthPercent, placedInstances) {
  const min = LAYOUT_CONFIG.forestXMinPercent;
  const max = LAYOUT_CONFIG.forestXMaxPercent;

  for (let attempt = 0; attempt < 220; attempt += 1) {
    const candidate = randomRange(min, max);
    if (isXPlacementValid(candidate, sequenceIndex, tierIndex, sizeScale, estimatedWidthPercent, placedInstances)) {
      return candidate;
    }
  }

  // Fallback: keep same-flower spacing as a hard rule and pick the best
  // available position by score, so identical sequences do not stack.
  let bestCandidate = null;
  let bestScore = -Infinity;

  for (let attempt = 0; attempt < 320; attempt += 1) {
    const candidate = randomRange(min, max);
    if (!isSameFlowerSpacingValid(candidate, sequenceIndex, sizeScale, estimatedWidthPercent, placedInstances)) {
      continue;
    }

    const score = getPlacementScore(
      candidate,
      sequenceIndex,
      tierIndex,
      sizeScale,
      estimatedWidthPercent,
      placedInstances
    );
    if (score > bestScore) {
      bestScore = score;
      bestCandidate = candidate;
    }
  }

  if (bestCandidate !== null) {
    return bestCandidate;
  }

  // Last resort: maximize distance from same sequence slots.
  return pickFarthestFromSameFlower(sequenceIndex, placedInstances, min, max);
}

function isXPlacementValid(candidateX, sequenceIndex, tierIndex, sizeScale, estimatedWidthPercent, placedInstances) {
  for (const placed of placedInstances) {
    const distance = Math.abs(candidateX - placed.xPercent);
    const sameTier = tierIndex === placed.tierIndex;
    const bothLarge = tierIndex <= 1 && placed.tierIndex <= 1;
    const similarScale = Math.abs(sizeScale - placed.sizeScale) < 0.08;
    const sameFlowerType = sequenceIndex === placed.sequenceIndex;

    if (sameTier && distance < LAYOUT_CONFIG.minSameTierDistancePercent) {
      return false;
    }

    if (bothLarge && distance < LAYOUT_CONFIG.minLargeTierDistancePercent) {
      return false;
    }

    if (similarScale && distance < LAYOUT_CONFIG.minSimilarScaleDistancePercent) {
      return false;
    }

    if (sameFlowerType && distance < getSameFlowerDistance(
      sizeScale,
      placed.sizeScale,
      estimatedWidthPercent,
      placed.estimatedWidthPercent
    )) {
      return false;
    }
  }

  return true;
}

function isSameFlowerSpacingValid(candidateX, sequenceIndex, sizeScale, estimatedWidthPercent, placedInstances) {
  for (const placed of placedInstances) {
    if (sequenceIndex !== placed.sequenceIndex) {
      continue;
    }

    const distance = Math.abs(candidateX - placed.xPercent);
    if (distance < getSameFlowerDistance(
      sizeScale,
      placed.sizeScale,
      estimatedWidthPercent,
      placed.estimatedWidthPercent
    )) {
      return false;
    }
  }

  return true;
}

function getPlacementScore(candidateX, sequenceIndex, tierIndex, sizeScale, estimatedWidthPercent, placedInstances) {
  let score = 0;

  for (const placed of placedInstances) {
    const distance = Math.abs(candidateX - placed.xPercent);
    const sameTier = tierIndex === placed.tierIndex;
    const bothLarge = tierIndex <= 1 && placed.tierIndex <= 1;
    const similarScale = Math.abs(sizeScale - placed.sizeScale) < 0.08;
    const sameFlowerType = sequenceIndex === placed.sequenceIndex;

    if (sameFlowerType) {
      const required = getSameFlowerDistance(
        sizeScale,
        placed.sizeScale,
        estimatedWidthPercent,
        placed.estimatedWidthPercent
      );
      score += distance >= required ? 2 : -8;
      continue;
    }

    if (sameTier) {
      score += distance >= LAYOUT_CONFIG.minSameTierDistancePercent ? 1.2 : -2;
    }

    if (bothLarge) {
      score += distance >= LAYOUT_CONFIG.minLargeTierDistancePercent ? 0.9 : -1.6;
    }

    if (similarScale) {
      score += distance >= LAYOUT_CONFIG.minSimilarScaleDistancePercent ? 0.6 : -1.2;
    }

    score += Math.min(distance / 14, 1.4) * 0.35;
  }

  return score;
}

function pickFarthestFromSameFlower(sequenceIndex, placedInstances, min, max) {
  const sameFlower = placedInstances.filter((placed) => placed.sequenceIndex === sequenceIndex);
  if (sameFlower.length === 0) {
    return randomRange(min, max);
  }

  let bestX = min;
  let bestDistance = -Infinity;
  const steps = 260;

  for (let i = 0; i <= steps; i += 1) {
    const candidate = min + ((max - min) * (i / steps));
    let nearest = Infinity;

    for (const placed of sameFlower) {
      nearest = Math.min(nearest, Math.abs(candidate - placed.xPercent));
    }

    if (nearest > bestDistance) {
      bestDistance = nearest;
      bestX = candidate;
    }
  }

  return bestX;
}

function getSameFlowerDistance(sizeScaleA, sizeScaleB, widthPercentA, widthPercentB) {
  const widthBased = ((widthPercentA + widthPercentB) * 0.5) + 2;
  return Math.max(
    LAYOUT_CONFIG.minSameFlowerBaseDistancePercent,
    (sizeScaleA + sizeScaleB) * LAYOUT_CONFIG.sameFlowerScaleDistanceMultiplier,
    widthBased
  );
}

function estimateInstanceWidthPercent(sequenceIndex, sizeScale) {
  const sequence = bloomState.sequences[sequenceIndex];
  const frame = sequence && sequence.frameCache ? sequence.frameCache.get(0) : null;

  if (!frame || !window.innerWidth || !window.innerHeight) {
    return 18;
  }

  const maxWidth = window.innerWidth * RENDER_CONFIG.baseMaxWidthRatio * sizeScale;
  const maxHeight = window.innerHeight * RENDER_CONFIG.baseMaxHeightRatio * sizeScale;
  const scale = Math.min(maxWidth / frame.width, maxHeight / frame.height);
  const displayWidth = Math.max(100, Math.floor(frame.width * scale));
  return (displayWidth / window.innerWidth) * 100;
}

function createDynamicCanvas() {
  const canvas = document.createElement("canvas");
  canvas.className = "bloom-sequence-canvas bloom-sequence-canvas--dynamic";
  bloomLayer.appendChild(canvas);
  return canvas;
}

function clearDynamicCanvases() {
  const oldDynamicCanvases = bloomLayer.querySelectorAll(".bloom-sequence-canvas--dynamic");
  for (const dynamicCanvas of oldDynamicCanvases) {
    dynamicCanvas.remove();
  }
}

function attachInstanceStyle(instance) {
  instance.ctx = instance.canvas.getContext("2d", { alpha: true });
  instance.canvas.style.left = `${instance.xPercent}%`;
  instance.canvas.style.bottom = `${instance.bottomPx}px`;
  instance.canvas.style.transform = "translateX(-50%)";
  instance.canvas.style.zIndex = String(instance.zIndex);
  instance.canvas.style.opacity = "0";
}

function initializeVisualOverlay() {
  visualState.particles = [];
  visualState.streaks = [];
  visualState.bursts = [];
  visualState.lastVolume = 0;
  visualState.energy = 0;
  visualState.hue = 208;
  visualState.maxCueFlash = 0;

  const particleCount = 22;
  for (let i = 0; i < particleCount; i += 1) {
    visualState.particles.push({
      x: randomRange(0, visualState.width),
      y: randomRange(0, visualState.height),
      vx: randomRange(-0.28, 0.28),
      vy: randomRange(-0.2, 0.2),
      radius: randomRange(16, 42),
      hueShift: randomRange(-12, 12),
      phase: Math.random() * Math.PI * 2
    });
  }
}

function kickoffLazyFrameWarmup() {
  // Staggered warmup: front-load early bloom motion without blocking startup.
  bloomState.sequences.forEach((sequence, sequenceIndex) => {
    let nextIndex = RENDER_CONFIG.initialPrimeFrameCount;
    const maxWarmFrame = Math.min(sequence.frameCount - 1, 28);

    const warmStep = () => {
      if (!isExperienceRunning || nextIndex > maxWarmFrame) {
        return;
      }

      ensureFrameCached(sequence, nextIndex);
      nextIndex += 1;
      setTimeout(warmStep, 42);
    };

    setTimeout(warmStep, 40 + (sequenceIndex * 70));
  });
}

function handleResize() {
  layoutMenuFlowers();
  resizeVisualCanvas();

  for (const instance of bloomState.instances) {
    const sequence = bloomState.sequences[instance.sequenceIndex];
    if (sequence && sequence.frameCount > 0) {
      const currentFrameIndex = getSequenceFrameIndex(sequence, bloomState.progress);
      const referenceFrame = getRenderableFrame(sequence, currentFrameIndex);
      if (!referenceFrame) {
        continue;
      }
      layoutInstanceCanvas(instance, referenceFrame);
      renderInstanceFrame(instance, sequence);
    }
  }
}

function resizeVisualCanvas() {
  if (!visualCanvas || !visualCtx) {
    return;
  }

  visualState.width = window.innerWidth;
  visualState.height = window.innerHeight;
  visualState.dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));

  visualCanvas.width = Math.floor(visualState.width * visualState.dpr);
  visualCanvas.height = Math.floor(visualState.height * visualState.dpr);
  visualCanvas.style.width = `${visualState.width}px`;
  visualCanvas.style.height = `${visualState.height}px`;
  visualCtx.setTransform(visualState.dpr, 0, 0, visualState.dpr, 0, 0);
}

function frameLoop(nowMs) {
  if (!isExperienceRunning) {
    return;
  }

  const deltaMs = frameLoop.lastMs ? Math.min(40, nowMs - frameLoop.lastMs) : 16.67;
  frameLoop.lastMs = nowMs;
  const deltaSec = deltaMs / 1000;

  const volume = sampleAudioVolume();
  const isAudible = volume >= audioConfig.threshold;
  const volumeDelta = volume - visualState.lastVolume;
  visualState.lastVolume = volume;
  updateRelaxationState(isAudible, deltaSec);
  if (visualState.maxCueFlash > 0) {
    visualState.maxCueFlash = Math.max(
      0,
      visualState.maxCueFlash - (deltaSec * MAX_RELAX_FLASH_DECAY_PER_SEC)
    );
  }

  const previousBloomProgress = bloomState.progress;
  const buildProgress = clamp(relaxationState.sustainedAudioSec / RELAX_BUILD_TRIGGER_SEC, 0, 1);

  if (relaxationState.mode === RELAX_STATES.MAX) {
    // Hold full bloom for the entire locked reward window (15s), regardless of live input.
    bloomState.progress = 1;
  } else {
    // Match bloom opening to the relaxation build arc so full bloom aligns with peak arrival.
    const targetProgress = buildProgress;
    const followRate = isAudible ? Math.min(1, deltaSec * 1.12) : Math.min(1, deltaSec * 0.2);
    bloomState.progress = lerp(bloomState.progress, targetProgress, followRate);
  }
  bloomState.progress = clamp(bloomState.progress, 0, 1);
  bloomState.progressVelocity = (bloomState.progress - previousBloomProgress) / Math.max(0.0001, deltaSec);

  if (volumeDelta > 0.018) {
    spawnAudioBurst(volume, volumeDelta);
  }

  const renderFrameBySequence = new Map();
  for (let sequenceIndex = 0; sequenceIndex < bloomState.sequences.length; sequenceIndex += 1) {
    const sequence = bloomState.sequences[sequenceIndex];
    if (!sequence || sequence.frameCount === 0) {
      continue;
    }

    const frameIndex = getSequenceFrameIndex(sequence, bloomState.progress);
    const renderFrame = getRenderableFrame(sequence, frameIndex, nowMs);
    renderFrameBySequence.set(sequenceIndex, renderFrame || sequence.lastFrame || null);
  }

  for (const instance of bloomState.instances) {
    const sequence = bloomState.sequences[instance.sequenceIndex];
    const precomputedFrame = renderFrameBySequence.get(instance.sequenceIndex) || null;
    renderInstanceFrame(instance, sequence, nowMs, precomputedFrame);
  }

  updateAtmosphere(volume, deltaSec, nowMs, relaxationState.visualMix);
  drawAbstractOverlay(volume, deltaSec, nowMs, relaxationState.visualMix);
  updateHud(volume, isAudible, deltaSec, nowMs, relaxationState.visualMix);
  updateGuidanceText(isAudible, deltaSec);

  requestAnimationFrame(frameLoop);
}

function sampleAudioVolume() {
  if (!audioState.isListening || !audioState.analyser || !audioState.waveformData) {
    return 0;
  }

  audioState.analyser.getByteTimeDomainData(audioState.waveformData);
  const rawVolume = getRmsVolume(audioState.waveformData);
  const boostedVolume = Math.min(rawVolume * audioConfig.gainMultiplier, 1);
  audioState.smoothedVolume = lerp(audioState.smoothedVolume, boostedVolume, 0.22);
  return audioState.smoothedVolume;
}

function updateRelaxationState(isAudible, deltaSec) {
  const previousMode = relaxationState.mode;

  if (relaxationState.mode === RELAX_STATES.MAX) {
    // Lock MAX_RELAXATION for a fixed hold window, regardless of live audio.
    relaxationState.holdRemainingSec = Math.max(0, relaxationState.holdRemainingSec - deltaSec);
    if (relaxationState.holdRemainingSec <= 0.0001) {
      relaxationState.mode = RELAX_STATES.BASE;
      relaxationState.sustainedAudioSec = 0;
    }
  } else if (isAudible) {
    relaxationState.sustainedAudioSec = Math.min(
      RELAX_BUILD_TRIGGER_SEC,
      relaxationState.sustainedAudioSec + deltaSec
    );
    relaxationState.mode = RELAX_STATES.BUILDING;

    if (relaxationState.sustainedAudioSec >= RELAX_BUILD_TRIGGER_SEC) {
      relaxationState.mode = RELAX_STATES.MAX;
      relaxationState.holdRemainingSec = RELAX_HOLD_SEC;
      relaxationState.sustainedAudioSec = 0;
    }
  } else {
    // Softly decay build progress so short pauses feel natural.
    relaxationState.sustainedAudioSec = Math.max(0, relaxationState.sustainedAudioSec - (deltaSec * 0.75));
    if (relaxationState.sustainedAudioSec <= 0.001) {
      relaxationState.mode = RELAX_STATES.BASE;
      relaxationState.sustainedAudioSec = 0;
    } else {
      relaxationState.mode = RELAX_STATES.BUILDING;
    }
  }

  const buildRatio = clamp(relaxationState.sustainedAudioSec / RELAX_BUILD_TRIGGER_SEC, 0, 1);
  let targetVisualMix = 0;
  if (relaxationState.mode === RELAX_STATES.MAX) {
    targetVisualMix = 1;
  } else if (relaxationState.mode === RELAX_STATES.BUILDING) {
    targetVisualMix = buildRatio * 0.42;
  }

  const visualLerpRate = relaxationState.mode === RELAX_STATES.MAX ? 0.9 : 0.5;
  relaxationState.visualMix = lerp(
    relaxationState.visualMix,
    targetVisualMix,
    Math.min(1, deltaSec * visualLerpRate)
  );

  const targetTextMix = relaxationState.mode === RELAX_STATES.MAX ? 0.46 : 0;
  relaxationState.textMix = lerp(relaxationState.textMix, targetTextMix, Math.min(1, deltaSec * 0.9));
  if (relaxationTextLayer) {
    relaxationTextLayer.style.setProperty("--relax-text-opacity", relaxationState.textMix.toFixed(3));
  }

  if (previousMode !== RELAX_STATES.MAX && relaxationState.mode === RELAX_STATES.MAX) {
    guidanceState.maxCueActive = true;
    guidanceState.maxCueSec = MAX_RELAX_CUE_VISIBLE_SEC;
    visualState.maxCueFlash = 1;
  }
}

function renderInstanceFrame(instance, sequence, nowMs, precomputedFrame = null) {
  if (!sequence || sequence.frameCount === 0 || !instance.canvas || !instance.ctx) {
    return;
  }

  const frameIndex = getSequenceFrameIndex(sequence, bloomState.progress);
  const frame = precomputedFrame || getRenderableFrame(sequence, frameIndex, nowMs);
  if (!frame) {
    return;
  }

  if (instance.canvas.width !== frame.width || instance.canvas.height !== frame.height) {
    instance.canvas.width = frame.width;
    instance.canvas.height = frame.height;
    layoutInstanceCanvas(instance, frame);
  }

  instance.ctx.clearRect(0, 0, instance.canvas.width, instance.canvas.height);
  instance.ctx.drawImage(frame, 0, 0, instance.canvas.width, instance.canvas.height);
  instance.canvas.style.opacity = bloomState.progress <= 0.001 ? "0" : "1";
}

function layoutInstanceCanvas(instance, referenceFrame) {
  if (!instance.canvas || !referenceFrame) {
    return;
  }

  const frameWidth = referenceFrame.width;
  const frameHeight = referenceFrame.height;

  const maxWidth = window.innerWidth * RENDER_CONFIG.baseMaxWidthRatio * instance.sizeScale;
  const maxHeight = window.innerHeight * RENDER_CONFIG.baseMaxHeightRatio * instance.sizeScale;
  const scale = Math.min(maxWidth / frameWidth, maxHeight / frameHeight);

  const displayWidth = Math.floor(frameWidth * scale);
  const displayHeight = Math.floor(frameHeight * scale);

  instance.canvas.style.width = `${Math.max(100, displayWidth)}px`;
  instance.canvas.style.height = `${Math.max(100, displayHeight)}px`;
}

function updateAtmosphere(volume, deltaSec, nowMs, relaxMix = 0) {
  const relaxationMix = clamp(relaxMix, 0, 1);
  const buildProgress = clamp(relaxationState.sustainedAudioSec / RELAX_BUILD_TRIGGER_SEC, 0, 1);
  const activeAmount = clamp((volume - (audioConfig.threshold * 0.58)) / 0.19, 0, 1);
  const targetDawn = clamp(
    (activeAmount * 0.58) + (buildProgress * 0.34) + (relaxationMix * 0.94),
    0,
    1.25
  );
  const riseRate = 1.06 * deltaSec;
  const fallRate = 0.38 * deltaSec;

  if (targetDawn > visualState.blueLift) {
    visualState.blueLift = lerp(visualState.blueLift, targetDawn, riseRate);
  } else {
    visualState.blueLift = lerp(visualState.blueLift, targetDawn, fallRate);
  }

  // Palette arc:
  // base -> navy/indigo, build -> violet/magenta, max relaxation -> coral/peach/gold warmth.
  visualState.colorPhase += (0.08 + (activeAmount * 0.44) + (buildProgress * 0.18)) * deltaSec;
  const hueWave = (Math.sin((nowMs * 0.00024) + visualState.colorPhase) * 0.5) + 0.5;
  const nightHue = 222 + (hueWave * 14);
  const buildHue = 286 + (hueWave * 24); // richer violet/magenta during build
  const rewardHue = 14 + (hueWave * 28); // warmer orange/gold at peak
  const preRewardHue = lerp(nightHue, buildHue, clamp(buildProgress * 0.9, 0, 0.9));
  const targetHue = lerp(preRewardHue, rewardHue, clamp(Math.pow(relaxationMix, 0.82), 0, 1));

  visualState.hue = lerp(visualState.hue, targetHue, 0.08 + (activeAmount * 0.08));
  visualState.energy = clamp(
    (activeAmount * 0.72) + (buildProgress * 0.3) + (relaxationMix * 0.72),
    0,
    1.45
  );
  if (relaxationState.mode === RELAX_STATES.MAX) {
    visualState.energy = Math.max(visualState.energy, 1.25);
  }

  const nightAuraLight = 5.4 + (activeAmount * 7.4) + (buildProgress * 3.8);
  const nightAuraSat = 30 + (activeAmount * 16) + (buildProgress * 16) + (relaxationMix * 18);
  const nightAuraHue = Math.round(
    lerp(226, 292, clamp((buildProgress * 0.88) + (relaxationMix * 0.22), 0, 1))
  );

  // Night remains the base. Sunrise layer emerges from the bottom as audio sustains.
  const sunriseLevel = clamp(
    (visualState.blueLift * 0.94) + (buildProgress * 0.24) + (relaxationMix * 0.94),
    0,
    1.45
  );
  const sunriseOpacity = clamp(
    Math.pow(sunriseLevel, 1.08) * (0.44 + (relaxationMix * 0.36)),
    0,
    0.96
  );
  const sunriseScale = clamp(
    0.58 + (sunriseLevel * 0.62) + (relaxationMix * 0.38),
    0.58,
    1.78
  );
  const sunriseRisePercent = clamp(20 - (sunriseLevel * 12.6) - (relaxationMix * 7.8), -6, 20);
  const sunriseBrightness = clamp(
    0.68 + (sunriseLevel * 0.62) + (relaxationMix * 0.48),
    0.68,
    1.92
  );

  if (bgSunrise) {
    bgSunrise.style.setProperty("--sunrise-opacity", sunriseOpacity.toFixed(3));
    bgSunrise.style.setProperty("--sunrise-scale", sunriseScale.toFixed(3));
    bgSunrise.style.setProperty("--sunrise-rise", `${sunriseRisePercent.toFixed(2)}%`);
    bgSunrise.style.setProperty("--sunrise-brightness", sunriseBrightness.toFixed(3));
  }

  if (bgNight) {
    // Keep the foundation dark while introducing subtle indigo/violet energy during build.
    bgNight.style.boxShadow = `inset 0 -180px 230px hsla(${nightAuraHue}, ${nightAuraSat}%, ${nightAuraLight}%, ${0.02 + (activeAmount * 0.06) + (relaxationMix * 0.045)})`;
  }

  // Maintain a dark foundation in case layered elements are unavailable.
  experienceScreen.style.backgroundColor = "rgb(0, 0, 0)";
}

function spawnAudioBurst(volume, volumeDelta) {
  const intensity = clamp((volume + (volumeDelta * 4)) / 0.45, 0.15, 1);
  const hueJitter = randomRange(-28, 28);
  const centerBias = randomRange(0.18, 0.82);

  visualState.bursts.push({
    x: visualState.width * centerBias,
    y: randomRange(visualState.height * 0.5, visualState.height * 0.84),
    radius: randomRange(20, 70),
    growth: randomRange(180, 360) * intensity,
    life: randomRange(0.42, 0.82),
    maxLife: 1,
    hue: (visualState.hue + hueJitter + 360) % 360,
    intensity
  });

  const maxBursts = 18 + Math.round(relaxationState.visualMix * 8);
  if (visualState.bursts.length > maxBursts) {
    visualState.bursts.splice(0, visualState.bursts.length - maxBursts);
  }
}

function drawAbstractOverlay(volume, deltaSec, nowMs, relaxMix = 0) {
  if (!visualCtx) {
    return;
  }
  const relaxationMix = clamp(relaxMix, 0, 1);
  const audible = volume >= audioConfig.threshold;
  const activeMotion = audible
    ? clamp((volume - (audioConfig.threshold * 0.48)) / 0.22, 0, 1)
    : 0;
  const paletteMotion = clamp((activeMotion * 0.74) + (relaxationMix * 0.42), 0, 1);
  const auraPulse = (((Math.sin(nowMs * 0.0032) * 0.5) + 0.5) * paletteMotion);
  const warmHue = (visualState.hue + 8 + (Math.sin(nowMs * 0.00037) * 9) + 360) % 360;
  const pinkHue = (336 + (Math.sin(nowMs * 0.00031) * 14) + 360) % 360;
  const purpleHue = (286 + (Math.cos(nowMs * 0.00029) * 16) + 360) % 360;
  const pickReactiveHue = () => {
    const roll = Math.random();
    if (roll < (0.36 + (paletteMotion * 0.08))) {
      return warmHue;
    }
    if (roll < (0.7 + (paletteMotion * 0.12))) {
      return pinkHue;
    }
    return purpleHue;
  };

  visualCtx.clearRect(0, 0, visualState.width, visualState.height);
  visualCtx.globalCompositeOperation = "screen";

  // Layer 1: audio aura, subtle and dark-preserving.
  const auraRadius = Math.max(
    120,
    visualState.width * (0.16 + (visualState.energy * 0.35) + (relaxationMix * 0.08) + (auraPulse * 0.07))
  );
  const auraX = visualState.width * (0.5 + (Math.sin(nowMs * 0.00023) * 0.08));
  const auraY = visualState.height * 0.88;
  const auraGradient = visualCtx.createRadialGradient(
    auraX,
    auraY,
    0,
    auraX,
    auraY,
    auraRadius
  );
  auraGradient.addColorStop(0, `hsla(${Math.round(warmHue)}, 95%, 60%, ${0.08 + (visualState.energy * 0.2) + (relaxationMix * 0.11) + (auraPulse * 0.13)})`);
  auraGradient.addColorStop(1, `hsla(${Math.round(purpleHue)}, 95%, 28%, 0)`);
  visualCtx.fillStyle = auraGradient;
  visualCtx.beginPath();
  visualCtx.arc(auraX, auraY, auraRadius, 0, Math.PI * 2);
  visualCtx.fill();

  if (activeMotion > 0.06) {
    const secondaryRadius = auraRadius * (0.66 + (activeMotion * 0.28));
    const secondaryGradient = visualCtx.createRadialGradient(
      auraX,
      auraY,
      0,
      auraX,
      auraY,
      secondaryRadius
    );
    secondaryGradient.addColorStop(
      0,
      `hsla(${Math.round(pinkHue)}, 95%, 64%, ${0.04 + (paletteMotion * 0.11)})`
    );
    secondaryGradient.addColorStop(1, `hsla(${Math.round(purpleHue)}, 95%, 30%, 0)`);
    visualCtx.fillStyle = secondaryGradient;
    visualCtx.beginPath();
    visualCtx.arc(auraX, auraY, secondaryRadius, 0, Math.PI * 2);
    visualCtx.fill();
  }

  // Layer 2: transient bursts from audio attacks.
  for (let i = visualState.bursts.length - 1; i >= 0; i -= 1) {
    const burst = visualState.bursts[i];
    burst.life -= deltaSec;
    burst.radius += burst.growth * deltaSec;

    if (burst.life <= 0) {
      visualState.bursts.splice(i, 1);
      continue;
    }

    const lifeAlpha = clamp(burst.life / burst.maxLife, 0, 1);
    const ringAlpha = lifeAlpha * (0.22 + (burst.intensity * 0.5));
    const ringWidth = 1.2 + (burst.intensity * 2.8);

    visualCtx.strokeStyle = `hsla(${Math.round(burst.hue)}, 90%, 62%, ${ringAlpha})`;
    visualCtx.lineWidth = ringWidth;
    visualCtx.beginPath();
    visualCtx.arc(burst.x, burst.y, burst.radius, 0, Math.PI * 2);
    visualCtx.stroke();
  }

  const spawnChance = audible
    ? (0.14 + (volume * 0.56) + (relaxationMix * 0.1))
    : (0.02 + (relaxationMix * 0.06));
  if (Math.random() < spawnChance) {
    const streakBoost = 1 + (activeMotion * 0.42);
    const streakHueBase = pickReactiveHue();
    visualState.streaks.push({
      x: randomRange(0, visualState.width),
      y: randomRange(visualState.height * 0.15, visualState.height * 0.85),
      vx: randomRange(-1.25, 1.25) * streakBoost,
      vy: randomRange(-0.34, 0.34) * streakBoost,
      life: randomRange(32, 74) + (activeMotion * 14),
      maxLife: 1,
      hue: (streakHueBase + randomRange(-16, 16) + 360) % 360,
      thickness: randomRange(1, 2.8 + (activeMotion * 0.9))
    });
    const newest = visualState.streaks[visualState.streaks.length - 1];
    newest.maxLife = newest.life;
  }

  for (let i = visualState.streaks.length - 1; i >= 0; i -= 1) {
    const streak = visualState.streaks[i];
    streak.x += streak.vx * (deltaSec * 60);
    streak.y += streak.vy * (deltaSec * 60);
    const streakDecay = audible
      ? (1.34 - (activeMotion * 0.16))
      : (1.48 - (relaxationMix * 0.22));
    streak.life -= streakDecay * (deltaSec * 60);

    if (streak.life <= 0) {
      visualState.streaks.splice(i, 1);
      continue;
    }

    const alpha = (streak.life / streak.maxLife) * (0.22 + (volume * 0.65) + (relaxationMix * 0.14));
    visualCtx.strokeStyle = `hsla(${streak.hue}, 85%, 62%, ${alpha})`;
    visualCtx.lineWidth = streak.thickness;
    visualCtx.beginPath();
    visualCtx.moveTo(streak.x - 18, streak.y - 8);
    visualCtx.lineTo(streak.x + 18, streak.y + 8);
    visualCtx.stroke();
  }

  const particleMotionBoost = 1 + (activeMotion * 0.68) + (relaxationMix * 0.28);
  for (const particle of visualState.particles) {
    particle.phase += (0.015 + (volume * 0.024) + (activeMotion * 0.014));
    particle.x += particle.vx * (deltaSec * 60) * particleMotionBoost;
    particle.y += particle.vy * (deltaSec * 60) * particleMotionBoost;

    if (particle.x < -60) {
      particle.x = visualState.width + 60;
    } else if (particle.x > visualState.width + 60) {
      particle.x = -60;
    }

    if (particle.y < -60) {
      particle.y = visualState.height + 60;
    } else if (particle.y > visualState.height + 60) {
      particle.y = -60;
    }

    const pulse = 0.65 + (Math.sin(nowMs * 0.001 + particle.phase) * 0.35);
    const radius = particle.radius * (0.58 + (pulse * 0.75));
    const alpha = (0.04 + (volume * 0.26) + (relaxationMix * 0.2) + (activeMotion * 0.09)) * pulse;
    const hueSelector = (Math.sin((nowMs * 0.00082) + particle.phase) * 0.5) + 0.5;
    let paletteHue = warmHue;
    if (hueSelector < 0.34) {
      paletteHue = purpleHue;
    } else if (hueSelector < 0.67) {
      paletteHue = pinkHue;
    }
    const hue = (paletteHue + particle.hueShift + (Math.sin((nowMs * 0.0009) + particle.phase) * 10) + 360) % 360;

    const gradient = visualCtx.createRadialGradient(
      particle.x,
      particle.y,
      0,
      particle.x,
      particle.y,
      radius
    );
    gradient.addColorStop(0, `hsla(${hue}, 92%, 62%, ${alpha})`);
    gradient.addColorStop(1, `hsla(${hue}, 92%, 28%, 0)`);

    visualCtx.fillStyle = gradient;
    visualCtx.beginPath();
    visualCtx.arc(particle.x, particle.y, radius, 0, Math.PI * 2);
    visualCtx.fill();
  }

  // Short warm payoff flash when MAX_RELAXATION starts.
  if (visualState.maxCueFlash > 0.001) {
    const flashStrength = Math.pow(visualState.maxCueFlash, 1.18);
    const flashRadius = Math.max(visualState.width, visualState.height) * (0.36 + ((1 - flashStrength) * 0.28));
    const flashX = visualState.width * 0.5;
    const flashY = visualState.height * 0.74;
    const flashGradient = visualCtx.createRadialGradient(
      flashX,
      flashY,
      0,
      flashX,
      flashY,
      flashRadius
    );
    flashGradient.addColorStop(0, `hsla(28, 96%, 66%, ${0.06 + (flashStrength * 0.24)})`);
    flashGradient.addColorStop(0.36, `hsla(16, 92%, 64%, ${0.04 + (flashStrength * 0.16)})`);
    flashGradient.addColorStop(1, "hsla(12, 88%, 48%, 0)");
    visualCtx.fillStyle = flashGradient;
    visualCtx.beginPath();
    visualCtx.arc(flashX, flashY, flashRadius, 0, Math.PI * 2);
    visualCtx.fill();
  }

  visualCtx.globalCompositeOperation = "source-over";
}

function updateHud(volume, isAudible, deltaSec, nowMs, relaxMix = 0) {
  const relaxationMix = clamp(relaxMix, 0, 1);
  const relaxProgress = relaxationState.mode === RELAX_STATES.MAX
    ? 1
    : clamp(relaxationState.sustainedAudioSec / RELAX_BUILD_TRIGGER_SEC, 0, 1);

  // Vine maps to relaxation build progress (0..10s), not raw mic amplitude.
  // Silence falls back gradually because sustainedAudioSec decays over time.
  const growthBlend = relaxProgress > vineState.growth
    ? Math.min(1, deltaSec * 1.08)
    : Math.min(1, deltaSec * 0.34);
  if (relaxationState.mode === RELAX_STATES.MAX) {
    vineState.growth = 1;
  } else {
    vineState.growth = lerp(vineState.growth, relaxProgress, growthBlend);
  }

  const renderedGrowth = relaxationState.mode === RELAX_STATES.MAX
    ? 1
    : clamp(vineState.growth, 0, 1);

  if (vineMeter && vineStem) {
    // Bottom-up growth: low relaxation progress keeps a short stem, sustained voice extends upward.
    const maxStemHeightPx = Math.max(220, window.innerHeight - 6);
    const minStemHeightPx = 56;
    const stemHeightPx = minStemHeightPx + (renderedGrowth * (maxStemHeightPx - minStemHeightPx));
    const swayDeg = Math.sin((nowMs * 0.00115) + vineState.swayPhase) * (0.8 + (renderedGrowth * 2.05));
    const stemGlow = 0.12 + (renderedGrowth * 0.6) + (relaxationMix * 0.1);

    vineMeter.style.setProperty("--vine-height", `${stemHeightPx.toFixed(1)}px`);
    vineMeter.style.setProperty("--vine-sway", `${swayDeg.toFixed(2)}deg`);
    vineMeter.style.setProperty("--vine-glow", stemGlow.toFixed(3));
    vineMeter.style.setProperty("--vine-growth", renderedGrowth.toFixed(3));
  }

  for (let i = 0; i < vineLeaves.length; i += 1) {
    const leaf = vineLeaves[i];
    const profile = vineState.leafProfiles[i];
    if (!leaf || !profile) {
      continue;
    }

    // Leaves react independently so they don't feel synchronized like a UI widget.
    const pulse = Math.sin((nowMs * profile.rate) + profile.phase);
    const scale = (0.86 + (renderedGrowth * 0.36 * profile.scaleBias)) + (pulse * 0.05);
    const glow = (0.06 + (renderedGrowth * 0.34 * profile.glowBias) + (relaxationMix * 0.06)) + (Math.abs(pulse) * 0.03);
    const nudgePx = (pulse * (0.9 + (renderedGrowth * 1.1))) + (profile.nudgeBias * 0.45);

    leaf.style.setProperty("--leaf-scale", scale.toFixed(3));
    leaf.style.setProperty("--leaf-glow", glow.toFixed(3));
    leaf.style.setProperty("--leaf-nudge", `${nudgePx.toFixed(2)}px`);
    leaf.style.opacity = (0.52 + (renderedGrowth * 0.4)).toFixed(3);
  }

  const dotScale = 1 + (volume * 1.6);
  micDot.style.transform = `scale(${dotScale.toFixed(3)})`;

  if (isAudible) {
    const activeHue = Math.round((visualState.hue + 14) % 360);
    micDot.style.background = `hsla(${activeHue}, 92%, 72%, 0.9)`;
    micDot.style.boxShadow = `0 0 15px hsla(${activeHue}, 92%, 68%, 0.68)`;
    micLabel.textContent = "Microphone";
    return;
  }

  micDot.style.background = "rgba(145, 176, 225, 0.68)";
  micDot.style.boxShadow = "0 0 10px rgba(133, 171, 227, 0.38)";
  micLabel.textContent = "Microphone";
}

function showGuidanceText(text, holdSec = 0, variant = "default") {
  if (!idleTooltip) {
    return;
  }

  if (idleTooltip.textContent !== text) {
    idleTooltip.textContent = text;
  }
  guidanceState.holdSec = Math.max(guidanceState.holdSec, holdSec);

  if (!guidanceState.isVisible) {
    guidanceState.isVisible = true;
    idleTooltip.classList.add("is-visible");
  }

  if (variant === "max") {
    idleTooltip.classList.add("is-max-cue");
  } else {
    idleTooltip.classList.remove("is-max-cue");
  }
}

function hideGuidanceText() {
  if (!idleTooltip) {
    return;
  }

  guidanceState.isVisible = false;
  guidanceState.holdSec = 0;
  idleTooltip.classList.remove("is-visible");
  idleTooltip.classList.remove("is-max-cue");
}

function updateGuidanceText(isAudible, deltaSec) {
  if (!idleTooltip) {
    return;
  }

  if (guidanceState.holdSec > 0) {
    guidanceState.holdSec = Math.max(0, guidanceState.holdSec - deltaSec);
  }
  if (guidanceState.maxCueActive) {
    guidanceState.maxCueSec = Math.max(0, guidanceState.maxCueSec - deltaSec);
  }

  // During reward, show a short atmospheric arrival cue, then clear text.
  if (relaxationState.mode === RELAX_STATES.MAX) {
    guidanceState.silenceSec = 0;
    if (guidanceState.maxCueActive) {
      showGuidanceText(MAX_RELAX_CUE_LINE, 0, "max");
      if (guidanceState.maxCueSec <= 0) {
        guidanceState.maxCueActive = false;
        hideGuidanceText();
      }
    } else if (guidanceState.isVisible) {
      hideGuidanceText();
    }
    return;
  }

  if (guidanceState.maxCueActive && guidanceState.maxCueSec <= 0) {
    guidanceState.maxCueActive = false;
  }

  // Subtle central guidance appears when sustained sound begins building.
  if (isAudible && relaxationState.mode === RELAX_STATES.BUILDING) {
    guidanceState.silenceSec = 0;

    if (!guidanceState.buildCueLocked && relaxationState.sustainedAudioSec >= BUILD_GUIDANCE_TRIGGER_SEC) {
      const line = BUILD_GUIDANCE_LINES[guidanceState.buildCueIndex % BUILD_GUIDANCE_LINES.length];
      guidanceState.buildCueIndex += 1;
      guidanceState.buildCueLocked = true;
      showGuidanceText(line, BUILD_GUIDANCE_VISIBLE_SEC);
      return;
    }

    if (guidanceState.holdSec <= 0 && guidanceState.isVisible) {
      hideGuidanceText();
    }
    return;
  }

  if (isAudible) {
    guidanceState.silenceSec = 0;
    if (guidanceState.holdSec <= 0 && guidanceState.isVisible) {
      hideGuidanceText();
    }
    return;
  }

  // Reset build guidance once the user has returned to quiet baseline.
  guidanceState.silenceSec += deltaSec;
  if (
    relaxationState.mode === RELAX_STATES.BASE
    && relaxationState.sustainedAudioSec <= 0.001
    && guidanceState.silenceSec >= 0.7
  ) {
    guidanceState.buildCueLocked = false;
  }

  // Keep the prior idle affordance, now as centered ambient text.
  if (guidanceState.silenceSec >= IDLE_TOOLTIP_DELAY_SEC) {
    showGuidanceText(IDLE_GUIDANCE_LINE);
  } else if (guidanceState.holdSec <= 0 && guidanceState.isVisible) {
    hideGuidanceText();
  }
}

function getRmsVolume(buffer) {
  let sumSquares = 0;

  for (let i = 0; i < buffer.length; i += 1) {
    const normalized = (buffer[i] - 128) / 128;
    sumSquares += normalized * normalized;
  }

  return Math.sqrt(sumSquares / buffer.length);
}

function randomRange(min, max) {
  return (Math.random() * (max - min)) + min;
}

function lerp(from, to, amount) {
  return from + ((to - from) * amount);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function distributeInstanceCounts() {
  const sequenceCount = bloomState.sequences.length;
  const perSequenceMins = bloomState.sequences.map((sequence) => {
    return typeof sequence.minInstances === "number"
      ? sequence.minInstances
      : LAYOUT_CONFIG.minInstancesPerType;
  });
  const perSequenceMaxes = bloomState.sequences.map((sequence) => {
    return typeof sequence.maxInstances === "number"
      ? sequence.maxInstances
      : LAYOUT_CONFIG.maxInstancesPerType;
  });
  const counts = perSequenceMins.slice();
  const minTotal = perSequenceMins.reduce((sum, value) => sum + value, 0);
  const maxTotal = perSequenceMaxes.reduce((sum, value) => sum + value, 0);
  const desiredTotal = clamp(LAYOUT_CONFIG.targetTotalInstances, minTotal, maxTotal);

  let remaining = desiredTotal - minTotal;
  const availableIndexes = Array.from({ length: sequenceCount }, (_, index) => index)
    .filter((index) => counts[index] < perSequenceMaxes[index]);

  while (remaining > 0 && availableIndexes.length > 0) {
    const pickIndex = Math.floor(Math.random() * availableIndexes.length);
    const sequenceIndex = availableIndexes[pickIndex];

    counts[sequenceIndex] += 1;
    remaining -= 1;

    if (counts[sequenceIndex] >= perSequenceMaxes[sequenceIndex]) {
      availableIndexes.splice(pickIndex, 1);
    }
  }

  return counts;
}

function shuffleInPlace(items) {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const temp = items[i];
    items[i] = items[j];
    items[j] = temp;
  }
}
