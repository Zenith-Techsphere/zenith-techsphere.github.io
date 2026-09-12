#!/usr/bin/env python3
"""Stage only the public GitHub Pages files."""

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
)
AXIOM_FILES = ("index.html", "axiom.css")
IMAGE_SUFFIXES = {".svg", ".png", ".jpg", ".jpeg", ".webp", ".ico"}


# New public pages/assets must be added here deliberately; binaries stay private.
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

        axiom = require_directory(root, Path("axiom"))
        axiom_entries = {entry.name for entry in axiom.iterdir()}
        if axiom_entries != set(AXIOM_FILES):
            raise RuntimeError("axiom/ must contain only index.html and axiom.css")
        for name in AXIOM_FILES:
            copy_file(root, stage, Path("axiom") / name)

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
