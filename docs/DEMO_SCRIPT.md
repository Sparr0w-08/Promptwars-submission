# DisasterAI — 3-Minute Live Demo Script & Deliverable Mapping

**Target Scenario:** Urban Flood Response in **Velachery / Pallikaranai, Chennai (~12.97°N, 80.22°E)**  
**Alignment:** PromptWars × TechSpark — *Agentic AI-Powered Disaster Assessment and Emergency Response System* (ISRO DMSP & NavIC)

---

## 3-Minute Live Demo Script for Judges

### 0:00 – 1:00 | ISRO SAR + NavIC + UAV Multimodal Fusion
1. **Hook (0:00–0:15):** Open on the Velachery / Pallikaranai flood corridor (`demo_mission/aoi.geojson`). Explain that cloud cover blocks optical satellites during cyclones, so Stage 1 uses **Sentinel-1 C-band SAR** (`COPERNICUS/S1_GRD`, IW/VV) with speckle filtering, dB change detection, JRC permanent water masking (>80%), and SRTM slope masking (>5°).
2. **Context & Telemetry (0:15–0:40):** Show Stage 2's flood-masked **OSM drive road graph** (`road_graph.graphml` with `impassable=True` edges), **Chennai critical facilities** (*Velachery Govt Hospital*, *Pallikaranai Relief Camp*, *Guindy Fire Station*), and **WorldPop 100 m** population cells (`-99999` nodata masked).
3. **NavIC Advantage (0:40–1:00):** Highlight `flight.srt` + `gnss_profile.json` using **ISRO NavIC (7 IRNSS satellites, L5+S-band dual-frequency ionospheric correction)** alongside GPS, tightening UAV GNSS noise from `5.0 m` to `1.8 m`.

```bash
python -m disasterai.demo.generate_chennai_mission --out-dir demo_mission/
```

---

### 1:00 – 2:00 | <= 10 m Georeferencing & Agentic Prioritization / Routing
1. **<= 10 m Accuracy Proof (1:00–1:25):** Open `demo_mission/out/evaluate.json` and `detections.geojson`. Show pinhole ray-plane georeferencing (`disasterai/georef`) projecting detected `person`, `vehicle`, and `flooded_building` boxes into real-world coordinates with **NavIC+GPS mean positional error well below the 10 m target**.
2. **Deterministic Agentic AI (1:25–2:00):** Walk through Stage 3 (`disasterai/agents/`):
   - **Assessor:** Aggregates detections into **H3 resolution-9** hex cells in **EPSG:32644 (UTM Zone 44N)** with IST timestamps.
   - **Prioritizer:** Computes deterministic weighted priority (`w1*people + w2*pop_at_risk + w3*flood_fraction + w4*facilities - w5*accessibility`)—**zero LLM math**.
   - **Logistics:** Runs `networkx` shortest path avoiding `impassable=True` edges; disconnected zones automatically switch to `access_mode="boat_or_air"` and greedily receive NDRF boats, 108 ambulances, and rescue teams.

---

### 2:00 – 3:00 | Google Maps + Gemini Dashboard & Jetson Edge Benchmark
1. **Explainable Response Plan (2:00–2:30):** Open `demo_mission/out/recommendations.md` and `recommendations.json` (and the map dashboard). Show **Gemini (`gemini-3.8-flash`)** generating 2–3 sentence NDMA/TNSDMA/NDRF justifications strictly grounded in the computed JSON numbers, with a deterministic template fallback offline.
2. **Edge GPU Readiness (2:30–3:00):** Run the live ONNX Runtime CPU benchmark and reference `disasterai/benchmark/JETSON_TENSORRT.md` for **NVIDIA Jetson Orin Nano** FP16/INT8 `trtexec` deployment:

```bash
python -m disasterai.benchmark.onnx_bench --iters 50
```

---

## Slide Outline: Feature-to-Deliverable Mapping

| Slide | PromptWars × TechSpark Expected Deliverable | Implemented Feature & File |
| :---: | :--- | :--- |
| **1** | **Working prototype of combined disaster assessment & response system** | End-to-end 4-stage pipeline (`satellite` -> `context` -> `agents` -> `demo`) orchestrated via [generate_chennai_mission.py](file:///c:/Users/Jai/Documents/Promptwars/disasterai/demo/generate_chennai_mission.py) & [schemas.py](file:///c:/Users/Jai/Documents/Promptwars/disasterai/schemas.py) |
| **2** | **AI models for object detection & disaster damage assessment (Satellite + UAV)** | Stage 1 SAR + optional S2 NDWI flood extent in [gee_flood.py](file:///c:/Users/Jai/Documents/Promptwars/disasterai/satellite/gee_flood.py); UAV object classes (`person`, `vehicle`, `flooded_building`) & H3 damage scoring in [assessor.py](file:///c:/Users/Jai/Documents/Promptwars/disasterai/agents/assessor.py) |
| **3** | **Edge-optimised video processing pipeline for embedded GPU** | ONNX Runtime CPU benchmark in [onnx_bench.py](file:///c:/Users/Jai/Documents/Promptwars/disasterai/benchmark/onnx_bench.py) & Jetson Orin Nano FP16/INT8 `trtexec` guide in [JETSON_TENSORRT.md](file:///c:/Users/Jai/Documents/Promptwars/disasterai/benchmark/JETSON_TENSORRT.md) |
| **4** | **Georeferenced detection records (class, bbox, location, timestamp in GeoJSON/CSV)** | DJI SRT + NavIC parser in [telemetry](file:///c:/Users/Jai/Documents/Promptwars/disasterai/telemetry/__init__.py), pinhole projection in [georef](file:///c:/Users/Jai/Documents/Promptwars/disasterai/georef/__init__.py), GeoJSON/CSV exporters in [export.py](file:///c:/Users/Jai/Documents/Promptwars/disasterai/export.py) |
| **5** | **Annotated UAV video & map-based view of detected objects and affected locations** | Synthetic annotated `mission.mp4`, `detections.geojson`, `flood_extent.geojson`, and `facilities.geojson` generated in `demo_mission/` |
| **6** | **Agentic AI decision-support system (damage, accessibility, priority areas)** | LangGraph workflow ([graph.py](file:///c:/Users/Jai/Documents/Promptwars/disasterai/agents/graph.py)) combining [assessor.py](file:///c:/Users/Jai/Documents/Promptwars/disasterai/agents/assessor.py), [prioritizer.py](file:///c:/Users/Jai/Documents/Promptwars/disasterai/agents/prioritizer.py), and grounded [explainer.py](file:///c:/Users/Jai/Documents/Promptwars/disasterai/agents/explainer.py) |
| **7** | **Resource planning module (response locations, routes, resource deployment)** | Flood-masked `networkx` routing & greedy NDRF/SDRF/108 allocation in [logistics.py](file:///c:/Users/Jai/Documents/Promptwars/disasterai/agents/logistics.py) outputting `recommendations.json` & `recommendations.md` |
| **8** | **Evaluation of georeferencing accuracy against <= 10 m target** | GPS (`5.0 m`) vs. NavIC+GPS (`1.8 m`) evaluation in [evaluate.py](file:///c:/Users/Jai/Documents/Promptwars/disasterai/evaluate.py) producing `out/evaluate.json` |
