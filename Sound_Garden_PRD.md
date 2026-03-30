# The Sound Garden
An Audio-Driven Interactive Experience

---

## 1. Overview

The Sound Garden is a browser-based interactive experience where users grow plants using sound input from their microphone.

The experience is centered around:
- relaxing interaction
- discovery through experimentation
- collecting plant species in a Botanical Atlas

This is NOT a full game. It is a focused interactive system with a clear loop.

---

## 2. Core Experience

User loop:

1. User enters site and enables microphone
2. User makes sounds (clap, hum, speak, etc.)
3. System evaluates sound characteristics
4. A plant begins growing in one of 6 garden plots
5. Repeating similar sounds progresses plant growth
6. Fully grown plants can be clicked to harvest
7. Harvest triggers animation → plant added to Atlas
8. Atlas fills as user discovers new plant types

---

## 3. Key Systems

### 3.1 Garden Layout
- Fixed grid of **6 plots (2x3 or similar)**
- Each plot can contain one plant
- Maximum 6 active plants at a time

---

### 3.2 Plant Rules
- Only **one instance of each plant type** can exist at a time
- Plants grow through **multiple stages** (e.g. 0 → 1 → 2)
- Growth requires **repeated matching sound input**

---

### 3.3 Sound System (MVP)
- Uses microphone input (ml5.js or fallback)
- Does NOT require perfect classification
- Uses **simple scoring system based on:**
  - volume (quiet / medium / loud)
  - duration (short vs sustained)

System maps sound → plant preference match

---

### 3.4 Plant Matching
- Each plant has:
  - type (behavior group)
  - rarity
  - preference rules (hidden)
- System selects plant with highest score
- If no strong match → fallback plant is used

---

### 3.5 Fallback System
- 4 "common" plants
- Always available
- Used when no strong match is found

---

### 3.6 Growth System
Each plant tracks:
- growth_stage
- progress

Repeated correct sound:
→ increases progress  
→ advances stage when threshold reached  

---

### 3.7 Harvest System
When plant is fully grown:
- clicking plant:
  - removes it from plot
  - moves it to center
  - shows collection popup
- closing popup:
  - plant animates to atlas (top right)
  - disappears
  - plot becomes empty
  - plant added to Atlas

---

### 3.8 Botanical Atlas
- Accessible via icon (top-right)
- Contains **~25 plant slots**
- All slots visible from start

#### Undiscovered:
- silhouette / placeholder
- no details

#### Discovered:
- name
- simple visual
- hint text (NOT exact instructions)
- count of times collected

---

### 3.9 Progression System
Based on **unique plants discovered**

#### Tier 1 (Common)
- available immediately

#### Tier 2 (Uncommon)
- unlock at 3 unique plants

#### Tier 3 (Rare)
- unlock at 6 unique plants

#### Tier 4 (Ultra Rare)
- unlock at 10 unique plants

Lower-tier plants remain available at all times.

---

## 4. Content Strategy

- ~25 total plants
- Only **6–8 base behavior types**
- Remaining plants are **visual/name variations**

Each plant includes:
- name
- rarity
- preference hint
- color/style variation

---

## 5. Design Guidelines

### Tone
- relaxing
- calm
- slightly whimsical
- NOT stressful or punishing

---

### Visuals
- simple placeholder graphics
- no pixel art
- no complex assets initially
- use basic shapes or minimal SVGs

---

### UI
- clean and minimal
- soft colors (greens, blues)
- rounded elements
- readable text

---

### Feedback
- immediate visual response to sound
- subtle animations (scale, fade, glow)
- no heavy effects or particles required

---

## 6. Animations (MVP Scope)

Allowed:
- scale up/down
- fade in/out
- simple movement (translate)

Avoid:
- physics-based animation
- particle systems
- complex easing

---

## 7. Technical Stack

- HTML, CSS, JavaScript
- ml5.js (optional / replaceable)
- Web Audio API (fallback)
- No frameworks (React, etc.)

---

## 8. Hosting

- Deploy on **Cloudflare Pages**
- Must run as static site
- No backend required

---

## 9. What We DO NOT Want

- No complex game systems
- No economy / currency
- No save system (localStorage optional only if easy)
- No multiplayer
- No heavy ML training
- No perfect sound classification requirement
- No over-engineered architecture
- No excessive UI screens

---

## 10. What We DO Want

- Fast load time
- Clear interaction loop
- Immediate feedback from sound
- Satisfying plant growth
- Strong collection motivation
- Clean, understandable code
- Easy to iterate

---

## 11. Development Rules (CRITICAL)

- Always prioritize **working functionality over visuals**
- Build incrementally — do NOT rewrite entire systems
- Keep code simple and readable
- Comment key logic clearly
- Avoid unnecessary abstractions

---

## 12. MVP Definition (DONE WHEN)

The project is complete when:

- microphone input works
- plants spawn and grow based on sound
- 6 plot system works
- plant progression works
- plants can be harvested
- atlas updates correctly
- progression unlocks new plants
- basic UI is usable

No polish required beyond this.

---

## 13. Future (DO NOT BUILD NOW)

- better sound classification
- improved visuals / art
- animation polish
- saving progress
- advanced plant relationships