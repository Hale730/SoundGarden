// ---------------------------------------------
// UI references
// ---------------------------------------------
const landingScreen = document.getElementById("landing-screen");
const gardenScreen = document.getElementById("garden-screen");
const startBtn = document.getElementById("start-btn");
const landingStatus = document.getElementById("landing-status");
const micStatus = document.getElementById("mic-status");

const garden = document.getElementById("garden");
const plantLayer = document.getElementById("plant-layer");
const meterFill = document.getElementById("meter-fill");

const plantInfoPanel = document.getElementById("plant-info-panel");
const plantInfoContent = document.getElementById("plant-info-content");
const closeInfoBtn = document.getElementById("close-info-btn");

const atlasPanel = document.getElementById("atlas-panel");
const atlasList = document.getElementById("atlas-list");
const atlasToggleBtn = document.getElementById("atlas-toggle-btn");
const closeAtlasBtn = document.getElementById("close-atlas-btn");

// ---------------------------------------------
// Placeholder plant data
// ---------------------------------------------
const PLANT_LIBRARY = [
  {
    id: "whisper-fern",
    name: "Whisper Fern",
    rarity: "Common",
    value: 8,
    soundType: "Quiet",
    emoji: "\u{1F331}",
    blobColor: "rgba(160, 219, 141, 0.78)",
    description: "A tiny sprout that appears when the garden hears soft sounds."
  },
  {
    id: "echo-bloom",
    name: "Echo Bloom",
    rarity: "Uncommon",
    value: 19,
    soundType: "Medium",
    emoji: "\u{1F33C}",
    blobColor: "rgba(255, 227, 153, 0.78)",
    description: "A bright flower that opens from steady medium volume."
  },
  {
    id: "sun-petal",
    name: "Sun Petal",
    rarity: "Uncommon",
    value: 21,
    soundType: "Medium",
    emoji: "\u{1F338}",
    blobColor: "rgba(255, 198, 184, 0.8)",
    description: "A warm blossom that likes singing and gentle claps."
  },
  {
    id: "mossbell",
    name: "Mossbell",
    rarity: "Rare",
    value: 36,
    soundType: "Loud",
    emoji: "\u{1F333}",
    blobColor: "rgba(122, 193, 116, 0.78)",
    description: "A larger plant that grows when the garden hears louder sounds."
  }
];

const PLANTS_BY_INTENSITY = {
  quiet: [PLANT_LIBRARY[0]],
  medium: [PLANT_LIBRARY[1], PLANT_LIBRARY[2]],
  loud: [PLANT_LIBRARY[3]]
};

// ---------------------------------------------
// Runtime state
// ---------------------------------------------
const state = {
  audioContext: null,
  analyser: null,
  timeDomainData: null,
  isListening: false,
  micStream: null,
  lastSpawnTime: 0,
  spawnCooldownMs: 900,
  discoveredPlantIds: new Set(),
  ml5Classifier: null,
  ml5Ready: false
};

// Thresholds for volume-based spawning
const QUIET_THRESHOLD = 0.03;
const MEDIUM_THRESHOLD = 0.08;
const LOUD_THRESHOLD = 0.14;

// ---------------------------------------------
// Event wiring
// ---------------------------------------------
startBtn.addEventListener("click", startGardenExperience);
closeInfoBtn.addEventListener("click", () => plantInfoPanel.classList.add("hidden"));
atlasToggleBtn.addEventListener("click", () => atlasPanel.classList.toggle("hidden"));
closeAtlasBtn.addEventListener("click", () => atlasPanel.classList.add("hidden"));

// ---------------------------------------------
// Main start flow
// ---------------------------------------------
async function startGardenExperience() {
  startBtn.disabled = true;
  startBtn.textContent = "Starting...";
  landingStatus.textContent = "Requesting microphone permission...";

  try {
    await setupMicrophone();
    showGardenScreen();
    setMicStatus("Listening... (volume mode)");
    startVolumeLoop();
    tryInitMl5Classifier();
  } catch (error) {
    console.error("Microphone setup failed:", error);
    landingStatus.textContent = "Microphone access was denied or unavailable. Please allow it and try again.";
    startBtn.disabled = false;
    startBtn.textContent = "Start Garden";
  }
}

function showGardenScreen() {
  landingScreen.classList.add("hidden");
  gardenScreen.classList.remove("hidden");
  gardenScreen.classList.add("active");
}

// ---------------------------------------------
// Microphone setup + volume analysis
// ---------------------------------------------
async function setupMicrophone() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const AudioCtx = window.AudioContext || window.webkitAudioContext;

  state.audioContext = new AudioCtx();
  state.analyser = state.audioContext.createAnalyser();
  state.analyser.fftSize = 1024;
  state.analyser.smoothingTimeConstant = 0.85;
  state.timeDomainData = new Uint8Array(state.analyser.fftSize);

  const source = state.audioContext.createMediaStreamSource(stream);
  source.connect(state.analyser);

  state.micStream = stream;
  state.isListening = true;
}

function startVolumeLoop() {
  if (!state.isListening || !state.analyser) {
    return;
  }

  state.analyser.getByteTimeDomainData(state.timeDomainData);
  const volume = getRmsVolume(state.timeDomainData);

  updateVolumeMeter(volume);
  spawnByVolume(volume);

  requestAnimationFrame(startVolumeLoop);
}

function getRmsVolume(buffer) {
  let sumSquares = 0;

  for (let i = 0; i < buffer.length; i += 1) {
    const normalized = (buffer[i] - 128) / 128;
    sumSquares += normalized * normalized;
  }

  return Math.sqrt(sumSquares / buffer.length);
}

function updateVolumeMeter(volume) {
  const percent = Math.min(volume / 0.22, 1) * 100;
  meterFill.style.width = `${percent.toFixed(1)}%`;
}

function spawnByVolume(volume) {
  const now = performance.now();
  if (now - state.lastSpawnTime < state.spawnCooldownMs) {
    return;
  }

  if (volume > LOUD_THRESHOLD) {
    createPlantFromSound("loud", volume, "volume");
  } else if (volume > MEDIUM_THRESHOLD) {
    createPlantFromSound("medium", volume, "volume");
  } else if (volume > QUIET_THRESHOLD) {
    createPlantFromSound("quiet", volume, "volume");
  }
}

// ---------------------------------------------
// Optional ml5 classifier hook
// ---------------------------------------------
async function tryInitMl5Classifier() {
  // If ml5 fails, the volume path still handles the full prototype.
  if (!window.ml5 || typeof ml5.soundClassifier !== "function") {
    return;
  }

  try {
    const options = {
      probabilityThreshold: 0.9,
      overlapFactor: 0.5
    };

    const onReady = () => {
      state.ml5Ready = true;
      setMicStatus("Listening... (ml5 + volume fallback)");
    };

    const maybeClassifier = ml5.soundClassifier("SpeechCommands18w", options, onReady);

    // Some ml5 versions return a classifier object directly, others return a Promise.
    if (maybeClassifier && typeof maybeClassifier.then === "function") {
      state.ml5Classifier = await maybeClassifier;
      onReady();
    } else {
      state.ml5Classifier = maybeClassifier;
    }

    if (!state.ml5Classifier) {
      return;
    }

    // Callback-style API (older ml5 versions)
    if (typeof state.ml5Classifier.classify === "function") {
      state.ml5Classifier.classify(handleMl5Results);
      return;
    }

    // Start/stop-style API (newer ml5 versions)
    if (typeof state.ml5Classifier.classifyStart === "function") {
      state.ml5Classifier.classifyStart((results) => {
        handleMl5Results(null, results);
      });
      return;
    }
  } catch (error) {
    console.warn("ml5 classifier not available, using volume-only mode.", error);
  }
}

function handleMl5Results(error, results) {
  if (error || !results || !results[0]) {
    return;
  }

  const best = results[0];
  const label = String(best.label || "").toLowerCase();

  if (label === "background noise" || label === "unknown") {
    return;
  }

  // Keep the mapping intentionally simple for this prototype.
  const intensity = best.confidence > 0.96 ? "loud" : "medium";
  createPlantFromSound(intensity, best.confidence, `ml5:${label}`);
}

// ---------------------------------------------
// Plant creation + interaction
// ---------------------------------------------
function createPlantFromSound(intensity, signalValue, sourceTag) {
  const now = performance.now();
  if (now - state.lastSpawnTime < state.spawnCooldownMs) {
    return;
  }

  const plantType = pickPlantType(intensity);
  const plantEl = document.createElement("button");

  plantEl.className = `plant plant--${intensity}`;
  plantEl.type = "button";
  plantEl.title = `${plantType.name} (${plantType.soundType})`;
  plantEl.style.left = `${randomBetween(8, 92)}%`;
  plantEl.style.top = `${randomBetween(62, 92)}%`;
  plantEl.style.setProperty("--blob", plantType.blobColor);
  plantEl.innerHTML = `<span class="plant-emoji" aria-hidden="true">${plantType.emoji}</span>`;

  plantEl.addEventListener("click", () => {
    showPlantInfo(plantType, intensity, signalValue, sourceTag);
  });

  plantLayer.appendChild(plantEl);
  state.lastSpawnTime = now;

  registerDiscovery(plantType);
}

function pickPlantType(intensity) {
  const bucket = PLANTS_BY_INTENSITY[intensity] || PLANTS_BY_INTENSITY.quiet;
  const randomIndex = Math.floor(Math.random() * bucket.length);
  return bucket[randomIndex];
}

function showPlantInfo(plantType, intensity, signalValue, sourceTag) {
  const reading = typeof signalValue === "number" ? signalValue.toFixed(3) : "n/a";

  plantInfoContent.innerHTML = `
    <div class="fact-row"><strong>Plant</strong><span>${plantType.name}</span></div>
    <div class="fact-row"><strong>Rarity</strong><span>${plantType.rarity}</span></div>
    <div class="fact-row"><strong>Value</strong><span>${plantType.value}</span></div>
    <div class="fact-row"><strong>Sound type</strong><span>${plantType.soundType}</span></div>
    <div class="fact-row"><strong>Trigger</strong><span>${intensity}</span></div>
    <div class="fact-row"><strong>Signal</strong><span>${reading}</span></div>
    <div class="fact-row"><strong>Source</strong><span>${sourceTag}</span></div>
    <p>${plantType.description}</p>
  `;

  plantInfoPanel.classList.remove("hidden");
}

// ---------------------------------------------
// Botanical Atlas logic
// ---------------------------------------------
function registerDiscovery(plantType) {
  if (state.discoveredPlantIds.has(plantType.id)) {
    return;
  }

  state.discoveredPlantIds.add(plantType.id);
  renderAtlas();
}

function renderAtlas() {
  if (state.discoveredPlantIds.size === 0) {
    atlasList.innerHTML = '<li class="empty-state">No plants discovered yet.</li>';
    return;
  }

  const discovered = PLANT_LIBRARY.filter((plant) => state.discoveredPlantIds.has(plant.id));
  atlasList.innerHTML = discovered.map((plant) => {
    return `
      <li class="atlas-item">
        <strong>${plant.emoji} ${plant.name}</strong>
        <span>${plant.description}</span>
        <span class="small-text">Rarity: ${plant.rarity} | Value: ${plant.value}</span>
      </li>
    `;
  }).join("");
}

// ---------------------------------------------
// Helpers
// ---------------------------------------------
function randomBetween(min, max) {
  return Math.random() * (max - min) + min;
}

function setMicStatus(message) {
  micStatus.textContent = message;
}
