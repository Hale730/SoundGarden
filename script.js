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
const bgNight = document.getElementById("bg-night");
const bgSunrise = document.getElementById("bg-sunrise");

const visualCanvas = document.getElementById("visual-canvas");
const visualCtx = visualCanvas ? visualCanvas.getContext("2d", { alpha: true }) : null;

const bloomLayer = document.getElementById("bloom-layer");
const idleTooltip = document.getElementById("idle-tooltip");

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
  analyserSmoothing: 0.45,
  forwardRate: 0.32,
  reverseRate: 0.09
};

const IDLE_TOOLTIP_DELAY_SEC = 10;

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
  lastVolume: 0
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

const idleHintState = {
  silenceSec: 0,
  isVisible: false
};

let isExperienceRunning = false;

enterBtn.addEventListener("click", startExperience);
window.addEventListener("resize", handleResize);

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
  micLabel.textContent = "Listening";
  idleHintState.silenceSec = 0;
  idleHintState.isVisible = false;
  if (idleTooltip) {
    idleTooltip.classList.remove("is-visible");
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

  if (isAudible) {
    bloomState.progress += audioConfig.forwardRate * deltaSec;
    bloomState.progressVelocity = audioConfig.forwardRate;
  } else {
    bloomState.progress -= audioConfig.reverseRate * deltaSec;
    bloomState.progressVelocity = -audioConfig.reverseRate;
  }
  bloomState.progress = clamp(bloomState.progress, 0, 1);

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

  updateAtmosphere(volume, deltaSec, nowMs);
  drawAbstractOverlay(volume, deltaSec, nowMs);
  updateHud(volume, isAudible, deltaSec, nowMs);
  updateIdleTooltip(isAudible, deltaSec);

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

function updateAtmosphere(volume, deltaSec, nowMs) {
  const activeAmount = clamp((volume - (audioConfig.threshold * 0.58)) / 0.19, 0, 1);
  const riseRate = 1.08 * deltaSec;
  const fallRate = 0.4 * deltaSec;

  if (activeAmount > visualState.blueLift) {
    visualState.blueLift = lerp(visualState.blueLift, activeAmount, riseRate);
  } else {
    visualState.blueLift = lerp(visualState.blueLift, activeAmount, fallRate);
  }

  // Keep palette shifts controlled and cinematic while staying mostly nocturnal.
  visualState.colorPhase += (0.11 + (activeAmount * 0.52)) * deltaSec;
  const hueWave = (Math.sin((nowMs * 0.00028) + visualState.colorPhase) * 0.5) + 0.5;
  const targetHue = 206 + (hueWave * 40);

  visualState.hue = lerp(visualState.hue, targetHue, 0.08 + (activeAmount * 0.08));
  visualState.energy = activeAmount;

  const auraLight = 6 + (activeAmount * 10);
  const sat = 34 + (activeAmount * 26);
  const hueA = Math.round(visualState.hue);

  // Night remains the base. Sunrise layer emerges from the bottom as audio sustains.
  const sunriseLevel = visualState.blueLift;
  const sunriseOpacity = Math.pow(sunriseLevel, 1.18) * 0.58;
  const sunriseScale = 0.6 + (sunriseLevel * 0.7);
  const sunriseRisePercent = 18 - (sunriseLevel * 13);
  const sunriseBrightness = 0.68 + (sunriseLevel * 0.56);

  if (bgSunrise) {
    bgSunrise.style.setProperty("--sunrise-opacity", sunriseOpacity.toFixed(3));
    bgSunrise.style.setProperty("--sunrise-scale", sunriseScale.toFixed(3));
    bgSunrise.style.setProperty("--sunrise-rise", `${sunriseRisePercent.toFixed(2)}%`);
    bgSunrise.style.setProperty("--sunrise-brightness", sunriseBrightness.toFixed(3));
  }

  if (bgNight) {
    // Subtle cool atmospheric lift, but dark mood remains dominant.
    bgNight.style.boxShadow = `inset 0 -170px 220px hsla(${hueA}, ${sat}%, ${auraLight}%, ${0.018 + (activeAmount * 0.072)})`;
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

  const maxBursts = 18;
  if (visualState.bursts.length > maxBursts) {
    visualState.bursts.splice(0, visualState.bursts.length - maxBursts);
  }
}

function drawAbstractOverlay(volume, deltaSec, nowMs) {
  if (!visualCtx) {
    return;
  }

  visualCtx.clearRect(0, 0, visualState.width, visualState.height);
  visualCtx.globalCompositeOperation = "screen";

  // Layer 1: audio aura, subtle and dark-preserving.
  const auraRadius = Math.max(120, visualState.width * (0.16 + (visualState.energy * 0.35)));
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
  auraGradient.addColorStop(0, `hsla(${Math.round((visualState.hue + 20) % 360)}, 95%, 60%, ${0.08 + (visualState.energy * 0.2)})`);
  auraGradient.addColorStop(1, `hsla(${Math.round(visualState.hue)}, 95%, 28%, 0)`);
  visualCtx.fillStyle = auraGradient;
  visualCtx.beginPath();
  visualCtx.arc(auraX, auraY, auraRadius, 0, Math.PI * 2);
  visualCtx.fill();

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

  const audible = volume >= audioConfig.threshold;
  const spawnChance = audible ? (0.1 + (volume * 0.45)) : 0.02;
  if (Math.random() < spawnChance) {
    visualState.streaks.push({
      x: randomRange(0, visualState.width),
      y: randomRange(visualState.height * 0.15, visualState.height * 0.85),
      vx: randomRange(-1.2, 1.2),
      vy: randomRange(-0.32, 0.32),
      life: randomRange(30, 72),
      maxLife: 1,
      hue: (visualState.hue + randomRange(-42, 36) + 360) % 360,
      thickness: randomRange(1, 2.8)
    });
    const newest = visualState.streaks[visualState.streaks.length - 1];
    newest.maxLife = newest.life;
  }

  for (let i = visualState.streaks.length - 1; i >= 0; i -= 1) {
    const streak = visualState.streaks[i];
    streak.x += streak.vx * (deltaSec * 60);
    streak.y += streak.vy * (deltaSec * 60);
    streak.life -= 1.5 * (deltaSec * 60);

    if (streak.life <= 0) {
      visualState.streaks.splice(i, 1);
      continue;
    }

    const alpha = (streak.life / streak.maxLife) * (0.22 + (volume * 0.65));
    visualCtx.strokeStyle = `hsla(${streak.hue}, 85%, 62%, ${alpha})`;
    visualCtx.lineWidth = streak.thickness;
    visualCtx.beginPath();
    visualCtx.moveTo(streak.x - 18, streak.y - 8);
    visualCtx.lineTo(streak.x + 18, streak.y + 8);
    visualCtx.stroke();
  }

  for (const particle of visualState.particles) {
    particle.phase += (0.015 + (volume * 0.02));
    particle.x += particle.vx * (deltaSec * 60);
    particle.y += particle.vy * (deltaSec * 60);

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
    const alpha = (0.04 + (volume * 0.26)) * pulse;
    const hue = (visualState.hue + particle.hueShift + (Math.sin((nowMs * 0.0009) + particle.phase) * 18) + 360) % 360;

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

  visualCtx.globalCompositeOperation = "source-over";
}

function updateHud(volume, isAudible, deltaSec, nowMs) {
  const activity = clamp((volume - (audioConfig.threshold * 0.62)) / 0.2, 0, 1);

  // Living growth behavior: sustained sound climbs gradually, silence relaxes slowly.
  const growthAmount = isAudible ? Math.min(1, deltaSec * 0.95) : Math.min(1, deltaSec * 0.28);
  vineState.growth = lerp(vineState.growth, activity, growthAmount);

  if (vineMeter && vineStem) {
    // Bottom-up growth: low audio keeps a short stem near the base, sustained audio extends upward.
    const maxStemHeightPx = Math.max(220, window.innerHeight - 6);
    const minStemHeightPx = 56;
    const stemHeightPx = minStemHeightPx + (vineState.growth * (maxStemHeightPx - minStemHeightPx));
    const swayDeg = Math.sin((nowMs * 0.00115) + vineState.swayPhase) * (0.8 + (vineState.growth * 2.05));
    const stemGlow = 0.1 + (vineState.growth * 0.5);

    vineMeter.style.setProperty("--vine-height", `${stemHeightPx.toFixed(1)}px`);
    vineMeter.style.setProperty("--vine-sway", `${swayDeg.toFixed(2)}deg`);
    vineMeter.style.setProperty("--vine-glow", stemGlow.toFixed(3));
    vineMeter.style.setProperty("--vine-growth", vineState.growth.toFixed(3));
  }

  for (let i = 0; i < vineLeaves.length; i += 1) {
    const leaf = vineLeaves[i];
    const profile = vineState.leafProfiles[i];
    if (!leaf || !profile) {
      continue;
    }

    // Leaves react independently so they don't feel synchronized like a UI widget.
    const pulse = Math.sin((nowMs * profile.rate) + profile.phase);
    const scale = (0.86 + (vineState.growth * 0.36 * profile.scaleBias)) + (pulse * 0.05);
    const glow = (0.06 + (vineState.growth * 0.34 * profile.glowBias)) + (Math.abs(pulse) * 0.03);
    const nudgePx = (pulse * (0.9 + (vineState.growth * 1.1))) + (profile.nudgeBias * 0.45);

    leaf.style.setProperty("--leaf-scale", scale.toFixed(3));
    leaf.style.setProperty("--leaf-glow", glow.toFixed(3));
    leaf.style.setProperty("--leaf-nudge", `${nudgePx.toFixed(2)}px`);
    leaf.style.opacity = (0.52 + (vineState.growth * 0.4)).toFixed(3);
  }

  const dotScale = 1 + (volume * 1.6);
  micDot.style.transform = `scale(${dotScale.toFixed(3)})`;

  if (isAudible) {
    const activeHue = Math.round((visualState.hue + 14) % 360);
    micDot.style.background = `hsla(${activeHue}, 95%, 70%, 0.92)`;
    micDot.style.boxShadow = `0 0 15px hsla(${activeHue}, 95%, 65%, 0.72)`;
    micLabel.textContent = "Audio detected";
    return;
  }

  micDot.style.background = "rgba(121, 191, 149, 0.68)";
  micDot.style.boxShadow = "0 0 10px rgba(121, 191, 149, 0.4)";
  micLabel.textContent = "Listening";
}

function updateIdleTooltip(isAudible, deltaSec) {
  if (!idleTooltip) {
    return;
  }

  // Reuse audible detection from the core loop; no separate audio analysis system.
  if (isAudible) {
    idleHintState.silenceSec = 0;
    if (idleHintState.isVisible) {
      idleHintState.isVisible = false;
      idleTooltip.classList.remove("is-visible");
    }
    return;
  }

  // Silence timer begins at experience start and after audio drops below threshold.
  idleHintState.silenceSec += deltaSec;
  if (!idleHintState.isVisible && idleHintState.silenceSec >= IDLE_TOOLTIP_DELAY_SEC) {
    idleHintState.isVisible = true;
    idleTooltip.classList.add("is-visible");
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
