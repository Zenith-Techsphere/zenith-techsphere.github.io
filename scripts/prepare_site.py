#!/usr/bin/env python3
"""Stage only the public GitHub Pages files."""

import hashlib
import json
import os
import shutil
import stat
import tempfile
from pathlib import Path


ROOT_FILES = (
    "index.html",
    "styles.css",
    "sitemap.xml",
    "robots.txt",
    "CNAME",
    "site.webmanifest",
    "favicon-32x32.png",
    "apple-touch-icon.png",
    "zenith-logo.svg",
    "homoeonote/index.html",
    "homoeonote/homoeonote.css",
    "homoeonote/feature-graphic.png",
    "homoeonote/01-Today.png",
    "homoeonote/02-Timeline.png",
    "homoeonote/03-Consultation.png",
    "homoeonote/04-Prescription.png",
    "homoeonote/privacy/index.html",
    "homoeonote/ccrh-case-taking-guide/index.html",
    "homoeonote/migrate-paper-registers-csv/index.html",
    "homoeonote/offline-kent-repertory-guide/index.html",
    "homoeonote/boericke-materia-medica-reference/index.html",
    "pharma/index.html",
    "pharma/pharma.css",
    "pharma/qrcodegen.js",
    "privacy/index.html",
    "prune/index.html",
    "prune/prune-scan.png",
    "prune/downloads/Prune-1.1.2.zip",
    "refund/index.html",
    "scripts/copy-code.js",
    "terms/index.html",
)
AXIOM_FILES = (
    "index.html",
    "axiom.css",
    "axiom-canvas.png",
    "axiom-report.png",
    "axiom-results.png",
)
AXIOM_DOWNLOADS = Path("downloads")
AXIOM_GUIDE_DIRS = ("pls-sem-r-replication-guide",)
AXIOM_DOWNLOAD_FILES = ("axiom-research.exe", "axiom-research.dmg")
AXIOM_RESEARCH_BINARIES = {
    "axiom-research.exe": (
        18_588_160,
        "690cb3fc1e0b8fb6084525f74ba241551492dc3e22cd058c06c26587a4f91dbc",
    ),
    "axiom-research.dmg": (
        7_518_396,
        "82961015a7fbcdc2b73d4db73b9961544405538f4feeccefaaa8cf88fbbd6792",
    ),
}
IMAGE_SUFFIXES = {".svg", ".png", ".jpg", ".jpeg", ".webp", ".ico"}
GROWTH_OFFER_PAGE = Path("solutions/whatsapp-crm-workflow/index.html")
GROWTH_PRIVACY_PAGE = GROWTH_OFFER_PAGE.parent / "privacy/index.html"
GROWTH_STATIC_FILES = {
    Path("growth-platform/public/offer.html"): GROWTH_OFFER_PAGE,
    Path("growth-platform/public/privacy.html"): GROWTH_PRIVACY_PAGE,
    Path("growth-platform/public/offer.css"): Path("growth/offer.css"),
    Path("growth-platform/public/offer.js"): Path("growth/offer.js"),
}


def verify_axiom_research_binary(path: Path) -> None:
    expected_size, expected_sha = AXIOM_RESEARCH_BINARIES[path.name]
    if path.stat().st_size != expected_size:
        raise RuntimeError(f"Unexpected Axiom Research binary size for {path.name}")

    with path.open("rb") as binary:
        digest = hashlib.file_digest(binary, "sha256").hexdigest()
    if digest != expected_sha:
        raise RuntimeError(f"Unexpected Axiom Research binary checksum for {path.name}")


def require_regular_file(root: Path, relative: Path) -> Path:
    source = root
    for part in relative.parts:
        source /= part
        if source.is_symlink():
            raise RuntimeError(f"Refusing symlinked public path: {relative}")
    if not source.exists():
        raise RuntimeError(f"Missing required public file: {relative}")
    if not stat.S_ISREG(source.stat().st_mode):
        raise RuntimeError(f"Expected a regular public file: {relative}")
    return source


def require_directory(root: Path, relative: Path) -> Path:
    source = root
    for part in relative.parts:
        source /= part
        if source.is_symlink():
            raise RuntimeError(f"Refusing symlinked public path: {relative}")
    if not source.exists():
        raise RuntimeError(f"Missing required public directory: {relative}")
    if not stat.S_ISDIR(source.stat().st_mode):
        raise RuntimeError(f"Expected a public directory: {relative}")
    return source


def copy_file(root: Path, stage: Path, relative: Path) -> None:
    source = require_regular_file(root, relative)
    destination = stage / relative
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source, destination)


def main() -> None:
    script = Path(__file__).absolute()
    scripts = script.parent
    root = scripts.parent
    if script.is_symlink() or scripts.is_symlink() or root.is_symlink():
        raise RuntimeError("Refusing a symlinked staging script or source root")

    site = root / "_site"
    if os.path.lexists(site) and site.is_symlink():
        raise RuntimeError("Refusing a symlinked _site directory")
    if site.exists() and not stat.S_ISDIR(site.stat().st_mode):
        raise RuntimeError("Expected _site to be a directory")

    stage = Path(tempfile.mkdtemp(prefix=".prepare-site-", dir=root))
    try:
        for name in ROOT_FILES:
            copy_file(root, stage, Path(name))

        for source_relative, destination_relative in GROWTH_STATIC_FILES.items():
            source = require_regular_file(root, source_relative)
            destination = stage / destination_relative
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, destination)

        api_origin = os.environ.get(
            "ZENITH_GROWTH_API_ORIGIN", "https://automation.zenith-techsphere.com"
        ).rstrip("/")
        if not api_origin.startswith("https://"):
            raise RuntimeError("ZENITH_GROWTH_API_ORIGIN must be an HTTPS origin")
        growth_config = {
            "apiOrigin": api_origin,
            "turnstileSiteKey": os.environ.get("ZENITH_TURNSTILE_SITE_KEY", ""),
        }
        (stage / "growth" / "growth-config.js").write_text(
            "window.ZENITH_GROWTH_CONFIG = Object.freeze("
            + json.dumps(growth_config, separators=(",", ":"))
            + ");\n",
            encoding="utf-8",
        )

        growth_assets = (
            Path("growth/offer.css"),
            Path("growth/offer.js"),
            Path("growth/growth-config.js"),
        )
        versioned_growth_assets = {
            f"/{asset.as_posix()}": (
                f"/{asset.as_posix()}?v="
                + hashlib.sha256((stage / asset).read_bytes()).hexdigest()[:12]
            )
            for asset in growth_assets
        }
        for page in (GROWTH_OFFER_PAGE, GROWTH_PRIVACY_PAGE):
            contents = (stage / page).read_text(encoding="utf-8")
            for unversioned, versioned in versioned_growth_assets.items():
                contents = contents.replace(unversioned, versioned)
            if page == GROWTH_OFFER_PAGE:
                # The Growth server still serves its notice at /privacy/.
                contents = contents.replace('href="/privacy/"', 'href="privacy/"')
            (stage / page).write_text(contents, encoding="utf-8")

        axiom = require_directory(root, Path("axiom"))
        axiom_entries = {entry.name for entry in axiom.iterdir()}
        expected_axiom_entries = {*AXIOM_FILES, AXIOM_DOWNLOADS.name, *AXIOM_GUIDE_DIRS}
        if axiom_entries != expected_axiom_entries:
            raise RuntimeError(
                "axiom/ must contain only "
                + ", ".join(sorted(expected_axiom_entries))
            )
        for name in AXIOM_FILES:
            copy_file(root, stage, Path("axiom") / name)
        for guide_dir in AXIOM_GUIDE_DIRS:
            copy_file(root, stage, Path("axiom") / guide_dir / "index.html")

        downloads = require_directory(root, Path("axiom") / AXIOM_DOWNLOADS)
        download_entries = {entry.name for entry in downloads.iterdir()}
        if download_entries != set(AXIOM_DOWNLOAD_FILES):
            raise RuntimeError(
                "axiom/downloads/ must contain only axiom-research.exe and axiom-research.dmg"
            )
        for name in AXIOM_DOWNLOAD_FILES:
            relative = Path("axiom") / AXIOM_DOWNLOADS / name
            copy_file(root, stage, relative)
            verify_axiom_research_binary(stage / relative)

        logo = require_directory(root, Path("logo"))
        logo_entries = sorted(logo.iterdir(), key=lambda entry: entry.name)
        for entry in logo_entries:
            if entry.name.startswith(".") or entry.is_symlink():
                raise RuntimeError(f"Refusing unexpected logo entry: {entry.name}")
            if not stat.S_ISREG(entry.stat().st_mode) or entry.suffix not in IMAGE_SUFFIXES:
                raise RuntimeError(f"Refusing non-image logo entry: {entry.name}")
            copy_file(root, stage, Path("logo") / entry.name)

        (stage / ".nojekyll").touch()
        if site.exists():
            shutil.rmtree(site)
        os.replace(stage, site)
    except BaseException:
        shutil.rmtree(stage, ignore_errors=True)
        raise


if __name__ == "__main__":
    main()
