"""PDF report generation for TerraLens AI using ReportLab."""

from __future__ import annotations

import json
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from config import DATA_DIR


def build_analysis_pdf(analysis_id: str) -> Path:
    """Generate (or return cached) PDF report for a completed analysis."""
    analysis_dir = DATA_DIR / analysis_id
    pdf_path = analysis_dir / "report.pdf"
    if pdf_path.exists():
        return pdf_path

    results = json.loads((analysis_dir / "results.json").read_text(encoding="utf-8"))
    hotspots_data = json.loads((analysis_dir / "hotspots.json").read_text(encoding="utf-8"))
    metrics = results["metrics"]

    doc = SimpleDocTemplate(str(pdf_path), pagesize=A4)
    styles = getSampleStyleSheet()
    story = []

    story.append(Paragraph("TerraLens AI — Land Transformation Report", styles["Title"]))
    story.append(Spacer(1, 10))
    story.append(
        Paragraph(
            f"<b>Analysis ID:</b> {analysis_id} &nbsp;|&nbsp; "
            f"<b>Mode:</b> {results['mode'].upper()} (Synthetic Demonstration Data)",
            styles["Normal"],
        )
    )
    story.append(
        Paragraph(
            f"<b>Location:</b> {results['location']} "
            f"({results['latitude']}, {results['longitude']}) &nbsp;|&nbsp; "
            f"<b>Period:</b> {results['start_year']} - {results['end_year']} &nbsp;|&nbsp; "
            f"<b>Radius:</b> {results['radius_km']} km",
            styles["Normal"],
        )
    )
    story.append(Spacer(1, 12))

    story.append(Paragraph("Executive Summary", styles["Heading2"]))
    story.append(Paragraph(results["summary"], styles["Normal"]))
    story.append(Spacer(1, 12))

    story.append(Paragraph("Area Change Statistics", styles["Heading2"]))
    table_data = [
        ["Metric", "Value"],
        ["Total Area", f"{metrics['total_area_km2']:.4f} km²"],
        ["Valid Analyzed Area", f"{metrics['valid_analyzed_area_km2']:.4f} km²"],
        ["Valid Coverage", f"{metrics['valid_coverage_pct']:.2f}%"],
        ["Total Changed Area (Deduplicated)", f"{metrics['changed_area_km2']:.4f} km²"],
        ["Vegetation Loss", f"{metrics['vegetation_loss_km2']:.4f} km²"],
        ["Vegetation Gain", f"{metrics['vegetation_gain_km2']:.4f} km²"],
        ["Urban Expansion", f"{metrics['urban_expansion_km2']:.4f} km²"],
        ["Agricultural Loss", f"{metrics['agricultural_loss_km2']:.4f} km²"],
        ["Water Loss", f"{metrics['water_loss_km2']:.4f} km²"],
        ["Water Gain", f"{metrics['water_gain_km2']:.4f} km²"],
        ["Bare Ground Changes", f"{metrics['bare_ground_changes_km2']:.4f} km²"],
    ]
    tbl = Table(table_data, colWidths=[240, 180])
    tbl.setStyle(
        TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1e293b")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.whitesmoke, colors.white]),
            ("PADDING", (0, 0), (-1, -1), 6),
        ])
    )
    story.append(tbl)
    story.append(Spacer(1, 14))

    hotspots = hotspots_data.get("hotspots", [])
    if hotspots:
        story.append(Paragraph("Top Environmental Change Hotspots", styles["Heading2"]))
        hs_rows = [["Rank", "ID", "Center (Lat, Lon)", "Changed Area", "Dominant Change"]]
        for hs in hotspots:
            hs_rows.append([
                str(hs["rank"]),
                hs["hotspot_id"],
                f"{hs['center_lat']}, {hs['center_lon']}",
                f"{hs['changed_area_km2']:.4f} km²",
                hs["dominant_change"],
            ])
        hs_tbl = Table(hs_rows, colWidths=[45, 65, 130, 95, 125])
        hs_tbl.setStyle(
            TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0f766e")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
                ("PADDING", (0, 0), (-1, -1), 5),
            ])
        )
        story.append(hs_tbl)
        story.append(Spacer(1, 14))

    story.append(Paragraph("Dataset Limitations", styles["Heading2"]))
    for lim in results.get("dataset_limitations", []):
        story.append(Paragraph(f"• {lim}", styles["Normal"]))

    doc.build(story)
    return pdf_path

