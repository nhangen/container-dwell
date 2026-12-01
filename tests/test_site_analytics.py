import re
from pathlib import Path

REPO_DIR = Path(__file__).resolve().parent.parent
NEW_ID = "G-L0FLF1BM8N"


def test_dedicated_ga4_measurement_id():
    for path in (REPO_DIR / "app" / "index.html", REPO_DIR / "README.md"):
        text = path.read_text(encoding="utf-8")
        assert set(re.findall(r"G-[A-Z0-9]+", text)) == {NEW_ID}


def test_social_meta_and_assets():
    html = (REPO_DIR / "app" / "index.html").read_text(encoding="utf-8")
    assert 'property="og:image" content="https://container-dwell.pages.dev/demo/og-image.png"' in html
    assert 'name="twitter:image" content="https://container-dwell.pages.dev/demo/og-image.png"' in html
    assert 'rel="canonical" href="https://container-dwell.pages.dev/demo/"' in html
    for asset in ("og-image.png", "favicon.svg", "apple-touch-icon.png"):
        assert (REPO_DIR / "app" / "public" / asset).is_file()
