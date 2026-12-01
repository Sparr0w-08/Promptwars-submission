python -m disasterai.demo.generate_chennai_mission --out-dir demo_mission/
python -m disasterai.agents.cli --detections demo_mission/detections.geojson --flood demo_mission/flood_extent.geojson --context demo_mission/context --resources demo_mission/resources.json --out-dir demo_mission/out/
Copy-Item demo_mission\detections.geojson, demo_mission\flood_extent.geojson, demo_mission\out\recommendations.json, demo_mission\out\evaluate.json, demo_mission\mission.mp4 frontend\public\data\ -Force
