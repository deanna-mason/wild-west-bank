#!/usr/bin/env python3
"""Post-process docs/diagrams/context.svg to overlap the Customer head circle
onto the Customer rectangle, then re-export to PNG.

Mermaid renders the Head node above the Customer rectangle with a fixed
minimum gap. I wanted the actor shape to read as one unit (circle +
rounded rectangle), so this script shifts the head down until
its bottom edge slightly overlaps the rectangle's top edge.
"""
import re
import subprocess
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
DIAG = REPO / "docs" / "diagrams"
SVG = DIAG / "context.svg"
PNG = DIAG / "context.png"

OVERLAP_PX = 15  # how far the head should overlap the rectangle


def render_svg():
    subprocess.run(
        [
            "npx", "-y", "@mermaid-js/mermaid-cli",
            "-i", str(DIAG / "context.mmd"),
            "-o", str(SVG),
            "-b", "white",
        ],
        check=True,
    )


def overlap_head(svg_text: str) -> str:
    head_m = re.search(
        r'(<g class="node default[^"]*" id="my-svg-flowchart-Head-\d+"[^>]*transform="translate\()([\d.]+),\s*([\d.]+)(\)")',
        svg_text,
    )
    cust_m = re.search(
        r'<g class="node default[^"]*" id="my-svg-flowchart-Customer-\d+"[^>]*transform="translate\(([\d.]+),\s*([\d.]+)\)"',
        svg_text,
    )
    if not head_m or not cust_m:
        raise RuntimeError("Could not locate Head or Customer node in SVG.")

    head_y = float(head_m.group(3))
    cust_y = float(cust_m.group(2))

    radius_m = re.search(r'<circle class="outer-circle"[^>]*r="([\d.]+)"', svg_text)
    rect_m = re.search(
        r'<rect class="basic label-container" style="fill:#113d6d[^"]*"\s+x="-?[\d.]+"\s+y="(-[\d.]+)"',
        svg_text,
    )
    if not radius_m or not rect_m:
        raise RuntimeError("Could not locate Head radius or Customer rect bounds.")

    radius = float(radius_m.group(1))
    rect_top_offset = float(rect_m.group(1))  # negative number

    customer_top = cust_y + rect_top_offset
    target_head_bottom = customer_top + OVERLAP_PX
    new_head_y = target_head_bottom - radius

    new_transform = f"{head_m.group(1)}{head_m.group(2)}, {new_head_y}{head_m.group(4)}"
    return svg_text[:head_m.start()] + new_transform + svg_text[head_m.end():]


CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"


def svg_to_png(svg_path: Path, png_path: Path):
    # Mermaid renders text inside <foreignObject>, which cairosvg/rsvg-convert
    # can't rasterize. Headless Chrome handles foreignObject natively, so wrap
    # the SVG in a tiny HTML page and screenshot it.
    svg_text = svg_path.read_text()
    vb = re.search(r'viewBox="0 0 ([\d.]+) ([\d.]+)"', svg_text)
    if not vb:
        raise RuntimeError("Could not read viewBox from SVG")
    vb_w, vb_h = float(vb.group(1)), float(vb.group(2))
    width = 1200
    height = int(round(width * vb_h / vb_w))

    html = (
        "<!DOCTYPE html><html><head><style>"
        "html,body{margin:0;padding:0;background:white;}"
        f"img{{display:block;width:{width}px;height:{height}px;}}"
        "</style></head><body>"
        f'<img src="file://{svg_path.resolve()}">'
        "</body></html>"
    )
    html_path = svg_path.with_suffix(".html")
    html_path.write_text(html)
    try:
        subprocess.run(
            [
                CHROME,
                "--headless",
                "--disable-gpu",
                "--hide-scrollbars",
                "--default-background-color=FFFFFFFF",
                f"--screenshot={png_path}",
                f"--window-size={width},{height}",
                f"file://{html_path.resolve()}",
            ],
            check=True,
            capture_output=True,
        )
    finally:
        html_path.unlink(missing_ok=True)


def main():
    render_svg()
    text = SVG.read_text()
    fixed = overlap_head(text)
    SVG.write_text(fixed)
    svg_to_png(SVG, PNG)
    print(f"Wrote {PNG.relative_to(REPO)}")


if __name__ == "__main__":
    main()
