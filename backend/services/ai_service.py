"""AI Environmental Assistant with optional Gemini SDK and deterministic local fallback."""

from __future__ import annotations

import json
import logging
from typing import Any

import config
from config import DATA_DIR

logger = logging.getLogger("terralens.ai")


def _local_statistics_answer(results: dict[str, Any], hotspots: list[dict[str, Any]], message: str) -> str:
    m = results["metrics"]
    loc = results["location"]
    period = f"{results['start_year']}-{results['end_year']}"
    mode_tag = results["mode"]
    q = message.lower()

    if "tree" in q or "forest" in q or "deforest" in q:
        return (
            f"In {loc} ({period}), tree cover loss was {m.get('tree_loss_km2', m['vegetation_loss_km2']):.4f} km^2 "
            f"and tree cover gain was {m.get('tree_gain_km2', m['vegetation_gain_km2']):.4f} km^2 "
            f"(data mode: {mode_tag})."
        )
    if "vegetation" in q or "green" in q:
        return (
            f"In {loc} ({period}), vegetation loss was {m['vegetation_loss_km2']:.4f} km^2 and "
            f"vegetation gain was {m['vegetation_gain_km2']:.4f} km^2 (data mode: {mode_tag})."
        )
    if "urban" in q or "built" in q or "city" in q or "construct" in q:
        return (
            f"Urban expansion in {loc} ({period}) covered {m['urban_expansion_km2']:.4f} km^2 "
            f"out of {m['changed_area_km2']:.4f} km^2 of unique changed area (data mode: {mode_tag})."
        )
    if "water" in q or "lake" in q or "river" in q:
        return (
            f"In {loc} ({period}), water loss was {m['water_loss_km2']:.4f} km^2 and "
            f"water gain was {m['water_gain_km2']:.4f} km^2 (data mode: {mode_tag})."
        )
    if "agri" in q or "crop" in q or "farm" in q:
        st = results.get("specific_transitions_km2", {})
        c2b = st.get("crops_to_built")
        extra = f" Specific crops-to-built-up conversion: {c2b:.4f} km^2." if c2b is not None else ""
        return (
            f"Agricultural loss in {loc} ({period}) was {m['agricultural_loss_km2']:.4f} km^2.{extra} "
            f"(data mode: {mode_tag})."
        )
    if "hotspot" in q or "where" in q or "most" in q or "investigate" in q or "region" in q:
        if hotspots:
            top = hotspots[0]
            return (
                f"Top change hotspot {top['hotspot_id']} is centered at "
                f"({top['center_lat']}, {top['center_lon']}) with {top['changed_area_km2']:.4f} km^2 "
                f"changed, driven primarily by {top['dominant_change']}. Field verification is recommended "
                f"(data mode: {mode_tag})."
            )
        return f"No significant change hotspots were detected in {loc} ({mode_tag})."
    if "accura" in q or "valid" in q or "f1" in q or "iou" in q:
        val_status = results.get("validation_status", "pending")
        return (
            f"Validation status for {loc} ({period}) is '{val_status}'. "
            "Model probabilities are not ground-truth accuracy; import labeled samples via "
            "POST /api/validation/{id}/import to measure accuracy, precision, recall, F1, and IoU."
        )
    if "limit" in q or "uncertain" in q or "caveat" in q:
        lims = "; ".join(results.get("dataset_limitations", []))
        return f"Key dataset limitations for {loc} ({mode_tag}): {lims}"
    return results["summary"]


def answer_question(analysis_id: str, message: str) -> dict[str, Any]:
    """Answer user question using Gemini when configured, else deterministic local statistics."""
    analysis_dir = DATA_DIR / analysis_id
    results = json.loads((analysis_dir / "results.json").read_text(encoding="utf-8"))
    hotspots_file = analysis_dir / "hotspots.json"
    hotspots = json.loads(hotspots_file.read_text(encoding="utf-8")).get("hotspots", []) if hotspots_file.exists() else []
    m = results["metrics"]

    engine = "local_statistics"
    answer: str | None = None

    if config.GEMINI_API_KEY and config.GEMINI_MODEL:
        try:
            from google import genai  # type: ignore

            client = genai.Client(api_key=config.GEMINI_API_KEY)
            context_payload = {
                "location": results["location"],
                "period": f"{results['start_year']}-{results['end_year']}",
                "mode": results["mode"],
                "metrics": m,
                "validation_status": results.get("validation_status", "pending"),
                "top_hotspots": hotspots[:3],
                "limitations": results.get("dataset_limitations", []),
            }
            system_prompt = (
                "You are TerraLens AI's grounded environmental analysis assistant. "
                "Answer ONLY from the provided measured JSON context. Never invent numbers, "
                "never claim illegal construction, and always mention the data mode."
            )
            prompt = f"{system_prompt}\n\nCONTEXT:\n{json.dumps(context_payload)}\n\nQUESTION: {message}"
            response = client.models.generate_content(model=config.GEMINI_MODEL, contents=prompt)
            text = getattr(response, "text", None)
            if text and text.strip():
                answer = text.strip()
                engine = "gemini"
        except Exception as exc:
            logger.warning("Gemini request failed, falling back to local_statistics: %s", exc)

    if answer is None:
        answer = _local_statistics_answer(results, hotspots, message)
        engine = "local_statistics"

    return {
        "analysis_id": analysis_id,
        "mode": results["mode"],
        "engine": engine,
        "answer": answer,
        "referenced_metrics": {
            "total_area_km2": m["total_area_km2"],
            "valid_analyzed_area_km2": m["valid_analyzed_area_km2"],
            "changed_area_km2": m["changed_area_km2"],
            "vegetation_loss_km2": m["vegetation_loss_km2"],
            "urban_expansion_km2": m["urban_expansion_km2"],
        },
    }

