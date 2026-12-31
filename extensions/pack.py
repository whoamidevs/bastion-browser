#!/usr/bin/env python3
"""Собирает расширения Bastion: extensions/<имя>/ → packages/<имя>-<версия>.zip и catalog.json.

    python3 extensions/pack.py          собрать
    python3 extensions/pack.py --check  сверить собранное с исходниками (это же делает CI)

Bastion скачивает catalog.json и пакеты из ветки main, поэтому слияние и есть публикация.
Поменяли расширение — поднимите version в его manifest.json: по ней Bastion предложит обновление.
"""
import base64, hashlib, io, json, re, sys, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PACKAGES = ROOT / "packages"
CATALOG = ROOT / "catalog.json"
# Порядок карточек в Bastion.
ORDER = ["video", "night", "reader", "marker", "draft", "pen", "copy", "tube", "focus", "time", "cat", "sky", "spark"]
# Первая версия Bastion, где расширение работает.
MIN_BASTION = "0.13.0"


def package(slug, manifest):
    """Zip без сжатия и с одной датой: из тех же файлов всегда получается тот же пакет."""
    files = {p.name: p.read_bytes() for p in (ROOT / "shared").iterdir()}
    for path in (ROOT / slug).rglob("*"):
        if path.is_file() and path.name not in ("card.json", "icon.svg"):
            files[path.relative_to(ROOT / slug).as_posix()] = path.read_bytes()
    for name in re.findall(r'"([\w./-]+\.(?:js|html|png))"', json.dumps(manifest)):
        assert name in files, f"{slug}: в manifest.json есть {name}, а файла нет"
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_STORED) as archive:
        for name in sorted(files):
            info = zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, files[name])
    return out.getvalue()


def build():
    items, packages = [], {}
    for slug in ORDER:
        manifest = json.loads((ROOT / slug / "manifest.json").read_text("utf-8"))
        card = json.loads((ROOT / slug / "card.json").read_text("utf-8"))
        assert manifest["manifest_version"] == 3 and re.fullmatch(r"\d+\.\d+\.\d+", manifest["version"])
        assert manifest["description"] == card["about"], f"{slug}: описания в manifest.json и card.json разные"
        data = package(slug, manifest)
        packages[f"{slug}-{manifest['version']}.zip"] = data
        icon = re.sub(r"\s+", " ", (ROOT / slug / "icon.svg").read_text("utf-8")).strip()
        items.append({
            "slug": slug,
            "name": manifest["name"],
            "version": manifest["version"],
            **card,
            "size": len(data),
            "sha256": hashlib.sha256(data).hexdigest(),
            "min_bastion": MIN_BASTION,
            "icon": "data:image/svg+xml;base64," + base64.b64encode(icon.encode()).decode(),
        })
    catalog = json.dumps({"format": 1, "items": items}, ensure_ascii=False, indent=2) + "\n"
    return catalog.encode(), packages


def main():
    catalog, packages = build()
    if "--check" in sys.argv:
        found = {p.name: p.read_bytes() for p in PACKAGES.glob("*")}
        if found != packages or CATALOG.read_bytes() != catalog:
            sys.exit("Пакеты не совпадают с исходниками: поднимите version и запустите extensions/pack.py")
        print("Пакеты совпадают с исходниками")
        return
    PACKAGES.mkdir(exist_ok=True)
    for old in PACKAGES.glob("*.zip"):
        if old.name not in packages:
            old.unlink()
    for name, data in packages.items():
        (PACKAGES / name).write_bytes(data)
        print(f"{name}: {len(data) / 1024:.0f} КБ")
    CATALOG.write_bytes(catalog)


main()
