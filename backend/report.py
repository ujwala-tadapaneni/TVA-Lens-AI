"""Professional ReportLab PDF environmental assessment report generator for TerraLens AI."""

from __future__ import annotations

import json
from html import escape
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.platypus import Image as RLImage, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from config import DATA_DIR

NAVY = colors.HexColor("#0f172a")
EMERALD = colors.HexColor("#059669")
CYAN = colors.HexColor("#0891b2")
SLATE = colors.HexColor("#475569")


def _footer(canvas, doc) -> None:
    canvas.saveState()
    canvas.setFont("Helvetica", 8)
    canvas.setFillColor(SLATE)
    canvas.drawString(40, 24, "TVA Lens AI — Every Pixel Tells a Story | IGNITE 2026")
    canvas.drawRightString(A4[0] - 40, 24, f"Page {doc.page}")
    canvas.restoreState()


def build_analysis_pdf(analysis_id: str, force_rebuild: bool = False) -> Path:
    """Generate (or return cached) polished PDF report for a completed analysis."""
    analysis_dir = DATA_DIR / analysis_id
    pdf_path = analysis_dir / "report.pdf"
    if pdf_path.exists() and not force_rebuild:
        return pdf_path

    results = json.loads((analysis_dir / "results.json").read_text(encoding="utf-8"))
    hotspots_data = json.loads((analysis_dir / "hotspots.json").read_text(encoding="utf-8"))
    val_file = analysis_dir / "validation.json"
    validation = json.loads(val_file.read_text(encoding="utf-8")) if val_file.exists() else {"status": "pending"}
    metrics = results["metrics"]
    is_sim = results["mode"] == "simulated"
    selection = results.get("analysis_selection", {})
    selection_label = (
        f"Polygon AOI ({metrics['total_area_km2']:.4f} km²)"
        if selection.get("mode") == "polygon"
        else (
            f"{selection.get('radius_km', results.get('radius_km'))} km radius "
            f"({metrics['total_area_km2']:.4f} km² selected)"
        )
    )

    doc = SimpleDocTemplate(str(pdf_path), pagesize=A4, leftMargin=40, rightMargin=40, topMargin=38, bottomMargin=40)
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle("TLTitle", parent=styles["Title"], textColor=NAVY, fontSize=20, spaceAfter=4)
    h2_style = ParagraphStyle("TLH2", parent=styles["Heading2"], textColor=EMERALD, fontSize=13, spaceBefore=10, spaceAfter=5)
    body_style = ParagraphStyle("TLBody", parent=styles["Normal"], fontSize=9.5, leading=13)
    badge_color = "#b45309" if is_sim else "#059669"
    badge_label = "SIMULATED DEMONSTRATION" if is_sim else "GOOGLE EARTH ENGINE SATELLITE DATA"

    story = [
        Paragraph("TVA Lens AI — Land Transformation Report", title_style),
        Paragraph(
            f"<font color='{badge_color}'><b>{badge_label}</b></font> &nbsp;|&nbsp; "
            f"<b>Analysis ID:</b> {analysis_id}",
            body_style,
        ),
        Spacer(1, 4),
        Paragraph(
            f"<b>Analyzed AOI:</b> {escape(results['location'])} ({results['latitude']}, {results['longitude']}) "
            f"&nbsp;|&nbsp; <b>Selection:</b> {selection_label} "
            f"&nbsp;|&nbsp; <b>Period:</b> {results['start_year']} – {results['end_year']}",
            body_style,
        ),
        Spacer(1, 10),
        Paragraph("Executive Summary", h2_style),
        Paragraph(escape(results["summary"]), body_style),
        Spacer(1, 10),
    ]

    # Embed before / after / change maps if available
    img_row = []
    label_row = []
    for fname, caption in (("before.png", f"Before ({results['start_year']})"), ("after.png", f"After ({results['end_year']})"), ("changed.png", "Unique Changes")):
        p = analysis_dir / fname
        if p.exists():
            img_row.append(RLImage(str(p), width=155, height=155))
            label_row.append(caption)
    if img_row:
        story.append(Paragraph("Satellite & Change Detection Visuals", h2_style))
        vis_tbl = Table([img_row, label_row], colWidths=[170] * len(img_row))
        vis_tbl.setStyle(TableStyle([
            ("ALIGN", (0, 0), (-1, -1), "CENTER"),
            ("FONTSIZE", (0, 1), (-1, 1), 8.5),
            ("TEXTCOLOR", (0, 1), (-1, 1), SLATE),
            ("PADDING", (0, 0), (-1, -1), 4),
        ]))
        story.append(vis_tbl)
        story.append(Spacer(1, 8))

    story.append(Paragraph("Area Change Statistics", h2_style))
    stat_rows = [
        ["Metric", "Area (km²)", "Area (ha)"],
        ["Total Selected Area", f"{metrics['total_area_km2']:.4f}", f"{metrics.get('total_area_ha', metrics['total_area_km2']*100):.2f}"],
        ["Valid Analyzed Area", f"{metrics['valid_area_km2']:.4f}", f"{metrics.get('valid_area_ha', metrics['valid_area_km2']*100):.2f}"],
        ["Unique Changed Area (Deduplicated)", f"{metrics['changed_area_km2']:.4f}", f"{metrics.get('changed_area_ha', metrics['changed_area_km2']*100):.2f}"],
        ["Tree Cover Loss", f"{metrics.get('tree_loss_km2', 0.0):.4f}", f"{metrics.get('tree_loss_km2', 0.0)*100:.2f}"],
        ["Vegetation Loss", f"{metrics['vegetation_loss_km2']:.4f}", f"{metrics['vegetation_loss_km2']*100:.2f}"],
        ["Vegetation Gain", f"{metrics['vegetation_gain_km2']:.4f}", f"{metrics['vegetation_gain_km2']*100:.2f}"],
        ["Urban Expansion", f"{metrics['urban_expansion_km2']:.4f}", f"{metrics['urban_expansion_km2']*100:.2f}"],
        ["Agricultural Loss", f"{metrics['agricultural_loss_km2']:.4f}", f"{metrics['agricultural_loss_km2']*100:.2f}"],
        ["Water Loss", f"{metrics['water_loss_km2']:.4f}", f"{metrics['water_loss_km2']*100:.2f}"],
        ["Water Gain", f"{metrics['water_gain_km2']:.4f}", f"{metrics['water_gain_km2']*100:.2f}"],
        ["Bare Land Change", f"{metrics.get('bare_change_km2', metrics.get('bare_ground_changes_km2', 0.0)):.4f}", f"{metrics.get('bare_change_km2', metrics.get('bare_ground_changes_km2', 0.0))*100:.2f}"],
        ["Uncertain Area", f"{metrics.get('uncertain_area_km2', 0.0):.4f}", f"{metrics.get('uncertain_area_km2', 0.0)*100:.2f}"],
    ]
    tbl = Table(stat_rows, colWidths=[255, 130, 125])
    tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), NAVY),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.grey),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.HexColor("#f8fafc"), colors.white]),
        ("PADDING", (0, 0), (-1, -1), 5),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
    ]))
    story.append(tbl)
    story.append(Spacer(1, 8))

    # Land-Cover Before vs After Distribution
    lc_before = results.get("land_cover_before") or results.get("land_cover_distribution", {}).get("before", {})
    lc_after = results.get("land_cover_after") or results.get("land_cover_distribution", {}).get("after", {})
    if lc_before and lc_after:
        story.append(Paragraph("Land-Cover Distribution (Before vs After)", h2_style))
        lc_rows = [["Class", f"{results['start_year']} (km²)", f"{results['start_year']} (%)", f"{results['end_year']} (km²)", f"{results['end_year']} (%)", "Delta (km²)"]]
        for cls_name in lc_before.keys():
            b = lc_before.get(cls_name, {})
            a = lc_after.get(cls_name, {})
            b_km2 = float(b.get("area_km2", 0.0))
            a_km2 = float(a.get("area_km2", 0.0))
            lc_rows.append([
                cls_name.replace("_", " ").title(),
                f"{b_km2:.4f}",
                f"{float(b.get('percentage', 0.0)):.2f}%",
                f"{a_km2:.4f}",
                f"{float(a.get('percentage', 0.0)):.2f}%",
                f"{(a_km2 - b_km2):+.4f}",
            ])
        lc_tbl = Table(lc_rows, colWidths=[135, 75, 65, 75, 65, 95])
        lc_tbl.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), EMERALD),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("GRID", (0, 0), (-1, -1), 0.4, colors.grey),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.HexColor("#f0fdf4"), colors.white]),
            ("PADDING", (0, 0), (-1, -1), 4),
            ("FONTSIZE", (0, 0), (-1, -1), 8.2),
        ]))
        story.append(lc_tbl)
        story.append(Spacer(1, 8))

    # Spectral Indices Summary
    spec = results.get("spectral_summary", {})
    if spec:
        story.append(Paragraph("Spectral Index Diagnostics", h2_style))
        sp_rows = [["Index", f"{results['start_year']} Mean", f"{results['end_year']} Mean", "Std Dev (Recent)", "Valid Pixels"]]
        for idx_key in ("ndvi", "ndwi", "ndbi", "mndwi", "bsi"):
            s = spec.get(idx_key, {})
            sb = s.get("before", {})
            sa = s.get("after", {})
            if sb.get("mean") is None and sa.get("mean") is None:
                continue
            sp_rows.append([
                idx_key.upper(),
                f"{sb['mean']:.4f}" if sb.get("mean") is not None else "N/A",
                f"{sa['mean']:.4f}" if sa.get("mean") is not None else "N/A",
                f"{sa['std']:.4f}" if sa.get("std") is not None else "N/A",
                str(sa.get("valid_count", 0)),
            ])
        if len(sp_rows) > 1:
            sp_tbl = Table(sp_rows, colWidths=[80, 110, 110, 110, 100])
            sp_tbl.setStyle(TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), NAVY),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.grey),
                ("PADDING", (0, 0), (-1, -1), 4),
                ("FONTSIZE", (0, 0), (-1, -1), 8.5),
            ]))
            story.append(sp_tbl)
            story.append(Spacer(1, 8))

    # Key Specific Transitions
    spec_trans = results.get("specific_transitions_km2", {})
    if spec_trans:
        nonzero = [(k, v) for k, v in spec_trans.items() if v and v > 0]
        if nonzero:
            story.append(Paragraph("Specific Land-Cover Transitions", h2_style))
            for k, v in nonzero:
                story.append(Paragraph(f"• <b>{k.replace('_', ' ').title()}:</b> {v:.4f} km² ({v*100:.2f} ha)", body_style))
            story.append(Spacer(1, 6))

    hotspots = hotspots_data.get("hotspots", [])
    if hotspots:
        story.append(Paragraph("Top Environmental Change Hotspots (5×5 Grid)", h2_style))
        hs_rows = [["Rank", "ID", "Center (Lat, Lon)", "Changed km²", "Dominant Change"]]
        for hs in hotspots[:8]:
            hs_rows.append([
                str(hs["rank"]),
                hs["hotspot_id"],
                f"{hs['center_lat']}, {hs['center_lon']}",
                f"{hs['changed_area_km2']:.4f}",
                hs["dominant_change"],
            ])
        hs_tbl = Table(hs_rows, colWidths=[45, 60, 150, 95, 160])
        hs_tbl.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), CYAN),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("GRID", (0, 0), (-1, -1), 0.4, colors.grey),
            ("PADDING", (0, 0), (-1, -1), 4),
            ("FONTSIZE", (0, 0), (-1, -1), 8.5),
        ]))
        story.append(hs_tbl)

    # Environmental Implications & Recommended Actions
    env_assess = results.get("environmental_assessment", {})
    if env_assess:
        story.append(Paragraph("Environmental Implications & Recommendations", h2_style))
        for imp in env_assess.get("potential_implications", []):
            story.append(Paragraph(f"• <b>Implication:</b> {imp}", body_style))
        for rec in env_assess.get("recommended_investigations", []):
            story.append(Paragraph(f"• <b>Recommended Action:</b> {rec}", body_style))

    story.append(Paragraph("Validation Status", h2_style))
    if validation.get("status") == "completed":
        story.append(Paragraph(
            f"Evaluated: {validation['evaluated_samples']} samples | "
            f"Accuracy: {validation['accuracy']:.4f} | Precision: {validation['precision']:.4f} | "
            f"Recall: {validation['recall']:.4f} | F1: {validation['f1_score']:.4f} | IoU: {validation['iou']:.4f}",
            body_style,
        ))
    else:
        story.append(Paragraph("Status: pending — manual reference annotation has not been imported yet.", body_style))

    story.append(Paragraph("Methodology & Limitations", h2_style))
    story.append(Paragraph(
        f"Data Source: {results.get('source', results['mode'])}. Dynamic World V1 probabilities are aggregated per seasonal "
        "window and filtered by confidence thresholds. Unique changed area counts each changed pixel once.",
        body_style,
    ))
    for lim in results.get("dataset_limitations", []):
        story.append(Paragraph(f"• {lim}", body_style))

    doc.build(story, onFirstPage=_footer, onLaterPages=_footer)
    return pdf_path
