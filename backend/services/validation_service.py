"""Manual reference validation workflow: stratified sampling, blind review, and scoring."""

from __future__ import annotations

import csv
import io
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

import numpy as np
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from config import DATA_DIR


def generate_validation_samples_csv(
    analysis_id: str,
    before_cls: np.ndarray,
    after_cls: np.ndarray,
    valid_mask: np.ndarray,
    bounds: dict[str, float],
    target_samples: int = 100,
    seed: int = 42,
    changed_mask: Optional[np.ndarray] = None,
    confident_mask: Optional[np.ndarray] = None,
) -> Path:
    """Create a reproducible stratified reference annotation CSV (labels initially blank).

    Samples strictly from the eligible confident region:
    - changed stratum: final retained changed mask
    - unchanged stratum: confident valid mask AND NOT changed
    Excludes invalid and uncertain pixels. Handles single-stratum AOIs safely.
    """
    analysis_dir = DATA_DIR / analysis_id
    analysis_dir.mkdir(parents=True, exist_ok=True)
    csv_path = analysis_dir / "labels.csv"

    rng = np.random.default_rng(seed)
    eligible = (
        confident_mask.astype(bool) & valid_mask.astype(bool)
        if confident_mask is not None
        else valid_mask.astype(bool)
    )
    retained_changed = (
        changed_mask.astype(bool) & eligible
        if changed_mask is not None
        else eligible & (before_cls != after_cls)
    )
    unchanged = eligible & ~retained_changed

    ch_coords = np.argwhere(retained_changed)
    un_coords = np.argwhere(unchanged)

    n_ch = min(len(ch_coords), target_samples // 2)
    n_un = min(len(un_coords), target_samples - n_ch)
    # If unchanged stratum is smaller than quota, fill remaining from changed if available.
    if n_ch + n_un < target_samples and len(ch_coords) > n_ch:
        n_ch = min(len(ch_coords), target_samples - n_un)

    chosen: list[tuple[int, int]] = []
    if n_ch > 0:
        idx = rng.choice(len(ch_coords), size=n_ch, replace=False)
        chosen.extend((int(ch_coords[i][0]), int(ch_coords[i][1])) for i in idx)
    if n_un > 0:
        idx = rng.choice(len(un_coords), size=n_un, replace=False)
        chosen.extend((int(un_coords[i][0]), int(un_coords[i][1])) for i in idx)

    rng.shuffle(chosen)

    h, w = valid_mask.shape
    west, south, east, north = bounds["west"], bounds["south"], bounds["east"], bounds["north"]

    with csv_path.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.writer(fh)
        writer.writerow([
            "sample_id",
            "row",
            "column",
            "longitude",
            "latitude",
            "reference_before_class",
            "reference_after_class",
            "reference_changed",
            "review_notes",
        ])
        for i, (r, c) in enumerate(chosen, start=1):
            lon = round(west + (c + 0.5) / w * (east - west), 6)
            lat = round(north - (r + 0.5) / h * (north - south), 6)
            writer.writerow([f"S{i:03d}", r, c, lon, lat, "", "", "", ""])

    return csv_path


def load_blind_samples(analysis_id: str) -> dict[str, Any]:
    """Return blind sample coordinates and observation dates without model predictions."""
    analysis_dir = DATA_DIR / analysis_id
    labels_path = analysis_dir / "labels.csv"
    if not labels_path.exists():
        return {"analysis_id": analysis_id, "count": 0, "samples": [], "observation_dates": {}}

    meta_file = analysis_dir / "metadata.json"
    meta = json.loads(meta_file.read_text(encoding="utf-8")) if meta_file.exists() else {}
    obs_dates = {
        "before_start": meta.get("before_period", {}).get("start_date"),
        "before_end": meta.get("before_period", {}).get("end_date_exclusive"),
        "after_start": meta.get("after_period", {}).get("start_date"),
        "after_end": meta.get("after_period", {}).get("end_date_exclusive"),
    }

    samples: list[dict[str, Any]] = []
    with labels_path.open("r", encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            samples.append({
                "sample_id": (row.get("sample_id") or "").strip(),
                "row": int(row["row"]) if row.get("row") not in (None, "") else None,
                "column": int(row["column"]) if row.get("column") not in (None, "") else None,
                "longitude": float(row["longitude"]),
                "latitude": float(row["latitude"]),
                "reference_changed": (row.get("reference_changed") or "").strip(),
                "review_notes": (row.get("review_notes") or "").strip(),
            })

    return {
        "analysis_id": analysis_id,
        "count": len(samples),
        "observation_dates": obs_dates,
        "samples": samples,
        "note": "Model predictions are intentionally omitted for independent blind review.",
    }


def evaluate_reference_csv(
    analysis_id: str,
    csv_text: str,
    mode: str = "simulated",
) -> dict[str, Any]:
    """Validate and score imported reference labels against the final retained change mask."""
    analysis_dir = DATA_DIR / analysis_id
    grid_meta = json.loads((analysis_dir / "grid.json").read_text(encoding="utf-8"))
    bounds = grid_meta["bounds"]
    size = int(grid_meta["grid_size"])
    west, south, east, north = bounds["west"], bounds["south"], bounds["east"], bounds["north"]

    with np.load(analysis_dir / "pixels.npz") as data:
        pred_changed = data["changed"].astype(bool)
        valid_mask = data["valid"].astype(bool)
        uncertain_mask = data["uncertain"].astype(bool) if "uncertain" in data else np.zeros_like(valid_mask)
        eligible_mask = valid_mask & ~uncertain_mask

    reader = csv.DictReader(io.StringIO(csv_text))
    required_cols = {"sample_id", "longitude", "latitude", "reference_changed"}
    if not reader.fieldnames or not required_cols.issubset(set(reader.fieldnames)):
        raise ValueError(f"CSV must include columns: {sorted(required_cols)}")

    seen_ids: set[str] = set()
    errors: list[str] = []
    tp = tn = fp = fn = skipped = 0

    for line_no, row in enumerate(reader, start=2):
        sid = (row.get("sample_id") or "").strip()
        if not sid:
            errors.append(f"Row {line_no}: missing sample_id")
            continue
        if sid in seen_ids:
            errors.append(f"Row {line_no}: duplicate sample_id '{sid}'")
            continue
        seen_ids.add(sid)

        raw_label = (row.get("reference_changed") or "").strip()
        if raw_label == "":
            skipped += 1
            continue
        if raw_label not in {"0", "1"}:
            errors.append(f"Row {line_no}: reference_changed must be 0, 1, or blank (got {raw_label!r})")
            continue

        try:
            lon = float(row["longitude"])
            lat = float(row["latitude"])
        except (TypeError, ValueError):
            errors.append(f"Row {line_no}: invalid longitude/latitude")
            continue

        if not (west <= lon <= east and south <= lat <= north):
            errors.append(f"Row {line_no}: coordinates ({lat}, {lon}) outside analysis bounds")
            continue

        col = min(size - 1, max(0, int((lon - west) / max(east - west, 1e-9) * size)))
        r_idx = min(size - 1, max(0, int((north - lat) / max(north - south, 1e-9) * size)))

        if not eligible_mask[r_idx, col]:
            skipped += 1
            continue

        ref = int(raw_label)
        pred = 1 if pred_changed[r_idx, col] else 0
        if ref == 1 and pred == 1:
            tp += 1
        elif ref == 0 and pred == 0:
            tn += 1
        elif ref == 0 and pred == 1:
            fp += 1
        else:
            fn += 1

    if errors:
        raise ValueError("; ".join(errors[:10]))

    evaluated = tp + tn + fp + fn
    if evaluated == 0:
        previous = analysis_dir / "validation.json"
        if previous.exists() and json.loads(previous.read_text(encoding="utf-8")).get("status") == "completed":
            raise ValueError("No valid labels supplied. Previous validation has been retained.")
        payload = {
            "analysis_id": analysis_id,
            "status": "pending",
            "validation_status": "pending",
            "mode": mode,
            "evaluated_samples": 0,
            "skipped_samples": skipped,
            "accuracy": None,
            "precision": None,
            "recall": None,
            "f1_score": None,
            "iou": None,
            "message": "No labeled eligible reference samples found; validation remains pending.",
        }
        (analysis_dir / "validation.json").write_text(json.dumps(payload, indent=2), encoding="utf-8")
        return payload

    accuracy = (tp + tn) / evaluated
    precision: Optional[float] = round(tp / (tp + fp), 4) if (tp + fp) > 0 else None
    recall: Optional[float] = round(tp / (tp + fn), 4) if (tp + fn) > 0 else None
    f1: Optional[float] = (
        round((2 * precision * recall) / (precision + recall), 4)
        if (precision is not None and recall is not None and (precision + recall) > 0)
        else None
    )
    iou: Optional[float] = round(tp / (tp + fp + fn), 4) if (tp + fp + fn) > 0 else None
    total_rows = evaluated + skipped

    payload = {
        "analysis_id": analysis_id,
        "status": "completed",
        "validation_status": "completed",
        "mode": mode,
        "evaluated_at": datetime.now(timezone.utc).isoformat(),
        "evaluated_samples": evaluated,
        "skipped_samples": skipped,
        "reference_coverage_pct": round((evaluated / total_rows) * 100.0, 2) if total_rows else 0.0,
        "true_positives": tp,
        "true_negatives": tn,
        "false_positives": fp,
        "false_negatives": fn,
        "accuracy": round(accuracy, 4),
        "precision": precision,
        "recall": recall,
        "f1_score": f1,
        "iou": iou,
        "confusion_matrix": {
            "ref_unchanged": {"pred_unchanged": tn, "pred_changed": fp},
            "ref_changed": {"pred_unchanged": fn, "pred_changed": tp},
        },
        "limitations": [
            "Sample-level accuracy reflects only the annotated stratified samples, not a full-AOI census.",
            "Manual interpretation using the same source imagery is subject to visual ambiguity.",
            "Dynamic World predictions are never used as ground-truth reference labels.",
        ],
    }
    (analysis_dir / "validation.json").write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return payload


def submit_reviewed_labels(
    analysis_id: str,
    reviews: list[dict[str, Any]],
    mode: str = "simulated",
) -> dict[str, Any]:
    """Persist in-app blind review labels back into labels.csv and evaluate metrics."""
    analysis_dir = DATA_DIR / analysis_id
    labels_path = analysis_dir / "labels.csv"
    if not labels_path.exists():
        raise ValueError("Reference sample CSV not found for this analysis")

    review_map: dict[str, dict[str, str]] = {}
    for item in reviews:
        sid = str(item.get("sample_id", "")).strip()
        if not sid:
            continue
        label = str(item.get("reference_changed", "")).strip()
        if label not in {"", "0", "1"}:
            raise ValueError(f"Invalid label {label!r} for sample {sid}; must be 0, 1, or blank")
        review_map[sid] = {
            "reference_changed": label,
            "review_notes": str(item.get("review_notes", "")).strip()[:240],
        }

    rows: list[dict[str, str]] = []
    with labels_path.open("r", encoding="utf-8") as fh:
        reader = csv.DictReader(fh)
        fieldnames = list(reader.fieldnames or [])
        for row in reader:
            sid = (row.get("sample_id") or "").strip()
            if sid in review_map:
                row["reference_changed"] = review_map[sid]["reference_changed"]
                row["review_notes"] = review_map[sid]["review_notes"]
            rows.append(row)

    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=fieldnames)
    writer.writeheader()
    writer.writerows(rows)
    csv_text = buf.getvalue()
    result = evaluate_reference_csv(analysis_id, csv_text, mode=mode)
    labels_path.write_text(csv_text, encoding="utf-8")
    return result


def build_blind_review_pdf(analysis_id: str) -> Path:
    """Generate a blind review PDF sheet hiding model predictions from the annotator."""
    analysis_dir = DATA_DIR / analysis_id
    pdf_path = analysis_dir / "blind_review_sheet.pdf"
    labels_path = analysis_dir / "labels.csv"

    doc = SimpleDocTemplate(str(pdf_path), pagesize=A4)
    styles = getSampleStyleSheet()
    story = [
        Paragraph("TVA Lens AI — Blind Reference Review Sheet", styles["Title"]),
        Spacer(1, 8),
        Paragraph(
            f"<b>Analysis ID:</b> {analysis_id} | Model predictions are intentionally hidden during review.",
            styles["Normal"],
        ),
        Paragraph(
            "Instructions: Mark <b>reference_changed</b> as 1 (Changed), 0 (Unchanged), or leave blank (Uncertain).",
            styles["Normal"],
        ),
        Spacer(1, 10),
    ]

    rows = [["Sample", "Row, Col", "Lon, Lat", "Changed (0/1)", "Notes"]]
    if labels_path.exists():
        with labels_path.open("r", encoding="utf-8") as fh:
            for i, row in enumerate(csv.DictReader(fh)):
                if i >= 60:
                    break
                rows.append([
                    row.get("sample_id", ""),
                    f"{row.get('row', '')}, {row.get('column', '')}",
                    f"{row.get('longitude', '')}, {row.get('latitude', '')}",
                    "[   ]",
                    "",
                ])

    tbl = Table(rows, colWidths=[60, 75, 130, 80, 145])
    tbl.setStyle(
        TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0f172a")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
            ("PADDING", (0, 0), (-1, -1), 4),
        ])
    )
    story.append(tbl)
    doc.build(story)
    return pdf_path
