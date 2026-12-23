"""Live HTTP smoke test for the TerraLens AI backend."""

from __future__ import annotations

import sys
import time
import httpx

BASE_URL = "http://127.0.0.1:8000"


def main() -> int:
    with httpx.Client(base_url=BASE_URL, timeout=15.0, trust_env=False) as client:
        # 1. Health, regions, dates
        r = client.get("/api/health")
        assert r.status_code == 200, f"Health failed: {r.status_code} {r.text}"
        health = r.json()
        print("Health:", health)
        assert health["mode"] in {"simulated", "earthengine"}
        active_mode = health["mode"]

        r = client.get("/api/regions")
        assert r.status_code == 200
        region_names = [reg["name"] for reg in r.json()["regions"]]
        assert {"Visakhapatnam", "Madhurawada", "Rushikonda"}.issubset(set(region_names))
        print("Regions:", region_names)

        r = client.get("/api/dates")
        assert r.status_code == 200
        assert r.json()["years"] == list(range(2019, 2027))
        print("Dates:", r.json()["years"])

        # 2. Submit Madhurawada analysis
        payload = {
            "location": "Madhurawada",
            "latitude": 17.82,
            "longitude": 83.35,
            "start_year": 2019,
            "end_year": 2026,
            "radius_km": 1,
            "geometry": None,
        }
        r = client.post("/api/analyze", json=payload)
        assert r.status_code == 202, f"Analyze failed: {r.status_code} {r.text}"
        analysis_id = r.json()["analysis_id"]
        print("Created analysis_id:", analysis_id)

        # 3. Poll status
        for _ in range(180):
            st = client.get(f"/api/status/{analysis_id}").json()
            if st["status"] == "completed":
                break
            if st["status"] == "failed":
                raise RuntimeError(f"Analysis failed: {st}")
            time.sleep(1.0)
        else:
            raise TimeoutError("Analysis did not complete in time")
        print("Status:", st)

        # 4. Results
        res = client.get(f"/api/results/{analysis_id}")
        assert res.status_code == 200
        results_json = res.json()
        assert results_json["mode"] == active_mode
        print("Metrics:", results_json["metrics"])

        # 5. Layers & PNG accessibility
        layers_res = client.get(f"/api/layers/{analysis_id}")
        assert layers_res.status_code == 200
        layers_json = layers_res.json()
        for key, layer in layers_json["layers"].items():
            img_res = client.get(layer["url"])
            assert img_res.status_code == 200, f"Layer {key} failed: {img_res.status_code}"
            assert img_res.headers.get("content-type", "").startswith("image/png")
        print(f"Verified {len(layers_json['layers'])} layer PNGs")

        # 6. Pixel, hotspots, validation, chat, report
        px = client.get(f"/api/pixel/{analysis_id}", params={"lat": 17.82, "lon": 83.35})
        assert px.status_code == 200
        print("Pixel sample:", px.json()["before_class"], "->", px.json()["after_class"])

        hs = client.get(f"/api/hotspots/{analysis_id}")
        assert hs.status_code == 200
        print("Hotspots count:", len(hs.json()["hotspots"]))

        val = client.get(f"/api/validation/{analysis_id}")
        assert val.status_code == 200
        assert val.json()["status"] == "pending"

        chat = client.post(
            "/api/chat",
            json={"analysis_id": analysis_id, "message": "How much vegetation was lost?"},
        )
        assert chat.status_code == 200
        print("Chat answer:", chat.json()["answer"])

        rep = client.get(f"/api/report/{analysis_id}")
        assert rep.status_code == 200
        assert rep.content.startswith(b"%PDF-"), "Report is not a valid PDF"
        print("PDF report size:", len(rep.content), "bytes")

        # 7. CORS check
        cors = client.options(
            "/api/health",
            headers={
                "Origin": "http://localhost:3000",
                "Access-Control-Request-Method": "GET",
            },
        )
        assert cors.headers.get("access-control-allow-origin") == "http://localhost:3000"
        print("CORS verified for http://localhost:3000")

    print("SMOKE TEST PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(main())
