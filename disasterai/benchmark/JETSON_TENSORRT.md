# Jetson Orin Nano TensorRT Deployment Guide

This guide covers converting the DisasterAI UAV object detection ONNX model (`person`, `vehicle`, `flooded_building`) to TensorRT engines for real-time onboard inference on **NVIDIA Jetson Orin Nano (8 GB, JetPack 6.x)**.

## 1. Prepare the Jetson Orin Nano

Lock maximum performance clocks before benchmarking or running onboard UAV video analytics:

```bash
sudo nvpmodel -m 0        # MAXN power mode (15W / 25W Super)
sudo jetson_clocks        # Pin CPU, GPU, and EMC frequencies
```

Verify `trtexec` is available:

```bash
/usr/src/tensorrt/bin/trtexec --version
```

## 2. Export ONNX Model from PyTorch / Ultralytics

```bash
yolo export model=weights/disasterai_uav.pt format=onnx imgsz=640 opset=17 simplify=True
```

## 3. Convert ONNX to TensorRT (`trtexec`)

### FP16 Engine (Recommended Default)

```bash
/usr/src/tensorrt/bin/trtexec \
  --onnx=weights/disasterai_uav.onnx \
  --saveEngine=weights/disasterai_uav_fp16.engine \
  --fp16 \
  --shapes=images:1x3x640x640 \
  --memPoolSize=workspace:2048MiB \
  --warmUp=500 \
  --iterations=200
```

### INT8 Engine (Maximum Throughput with Calibration Cache)

1. Prepare a representative 200-frame calibration image folder from Chennai flood UAV footage.
2. Generate or supply an INT8 calibration cache (`calib.cache`) and build the INT8 engine:

```bash
/usr/src/tensorrt/bin/trtexec \
  --onnx=weights/disasterai_uav.onnx \
  --saveEngine=weights/disasterai_uav_int8.engine \
  --int8 \
  --fp16 \
  --calib=weights/calib.cache \
  --shapes=images:1x3x640x640 \
  --memPoolSize=workspace:2048MiB \
  --warmUp=500 \
  --iterations=200
```

## 4. Benchmark & Deploy Onboard

- **TensorRT Engine Verification**:

```bash
/usr/src/tensorrt/bin/trtexec \
  --loadEngine=weights/disasterai_uav_fp16.engine \
  --shapes=images:1x3x640x640 \
  --iterations=200
```

- **CPU Fallback / Host Baseline**:

```bash
python -m disasterai.benchmark.onnx_bench --model weights/disasterai_uav.onnx --iters 50
```

- **Runtime Notes**:
  - Pair TensorRT inference with the Jetson GStreamer hardware decoder (`nvv4l2decoder`) for zero-copy 1080p/720p UAV RTSP or MP4 streams.
  - Feed per-frame detections and DJI `.srt` + NavIC (`IRNSS`) telemetry into `disasterai.georef` and `disasterai.export` to emit GeoJSON/CSV detections below the 10 m positional error target.
