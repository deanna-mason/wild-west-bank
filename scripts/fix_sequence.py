#!/usr/bin/env python3
"""Post-process docs/diagrams/sequence.svg so the lifelines are dotted and
the diagram ends about an inch below the last message (no bottom actor row).

Mermaid extends actor lifelines well past the diagram's viewBox and renders
them as solid lines. I wanted classic UML-style sequence lifelines: dashed verticals that stop a short distance after the last call.
"""
import re
import subprocess
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
DIAG = REPO / "docs" / "diagrams"
SVG = DIAG / "sequence.svg"
PNG = DIAG / "sequence.png"
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

TAIL_PX = 80  # extra space below the last message before the lifelines stop


def render_svg():
    subprocess.run(
        [
            "npx", "-y", "@mermaid-js/mermaid-cli",
            "-i", str(DIAG / "sequence.mmd"),
            "-o", str(SVG),
            "-b", "white",
        ],
        check=True,
    )


def fix_lifelines(svg_text: str) -> str:
    # Find the last message line by scanning every <line> with y1==y2 (the
    # message arrows are horizontal). Skip the actor-line verticals.
    last_y = 0.0
    for m in re.finditer(
        r'<line[^>]*?y1="([\d.]+)"[^>]*?y2="([\d.]+)"',
        svg_text,
    ):
        y1, y2 = float(m.group(1)), float(m.group(2))
        if abs(y1 - y2) < 0.5:  # horizontal -> message arrow
            last_y = max(last_y, y1)
    if last_y == 0:
        raise RuntimeError("Could not locate any message lines in SVG.")

    new_end = last_y + TAIL_PX

    # Truncate every actor-line so it stops at new_end and make it dashed.
    def replace_line(match):
        attrs = match.group(0)
        attrs = re.sub(r'y2="[\d.]+"', f'y2="{new_end}"', attrs)
        # If a stroke-dasharray attr already exists, replace it; else add one.
        if "stroke-dasharray" in attrs:
            attrs = re.sub(
                r'stroke-dasharray="[^"]*"', 'stroke-dasharray="4,4"', attrs
            )
        else:
            attrs = attrs[:-2] + ' stroke-dasharray="4,4"/>'
        return attrs

    svg_text = re.sub(
        r'<line[^>]*class="actor-line[^"]*"[^/]*/>',
        replace_line,
        svg_text,
    )

    # Tighten the viewBox vertical range so the page ends shortly after the
    # lifeline tails (preserve the original x range and minY).
    vb_match = re.search(
        r'viewBox="(-?[\d.]+) (-?[\d.]+) ([\d.]+) ([\d.]+)"',
        svg_text,
    )
    if not vb_match:
        raise RuntimeError("Could not parse viewBox.")
    min_x, min_y, vb_w, _ = (
        float(vb_match.group(1)),
        float(vb_match.group(2)),
        float(vb_match.group(3)),
        float(vb_match.group(4)),
    )
    new_vb_h = (new_end - min_y) + 10  # small bottom margin
    new_vb = f'viewBox="{min_x} {min_y} {vb_w} {new_vb_h}"'
    svg_text = svg_text[: vb_match.start()] + new_vb + svg_text[vb_match.end() :]

    # Many mermaid SVGs hard-code a style="max-width: Npx" attribute; that's
    # fine, but also clear any explicit height attribute on <svg> so the
    # viewBox alone controls aspect ratio.
    svg_text = re.sub(
        r'(<svg[^>]*?)\s+height="[\d.]+(?:px)?"', r"\1", svg_text, count=1
    )
    return svg_text


def svg_to_png(svg_path: Path, png_path: Path):
    svg_text = svg_path.read_text()
    vb = re.search(r'viewBox="-?[\d.]+ -?[\d.]+ ([\d.]+) ([\d.]+)"', svg_text)
    vb_w, vb_h = float(vb.group(1)), float(vb.group(2))
    width = 1600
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
    fixed = fix_lifelines(text)
    SVG.write_text(fixed)
    svg_to_png(SVG, PNG)
    print(f"Wrote {PNG.relative_to(REPO)}")


if __name__ == "__main__":
    main()
