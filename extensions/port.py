#!/usr/bin/env python3
"""Пересобирает популярные расширения, переделанные для Bastion, из исходников их авторов.

    python3 extensions/port.py dark styles      пересобрать эти
    python3 extensions/port.py --source ПАПКА dark   взять уже скачанные исходники

В папке расширения лежат upstream.json (откуда и какой коммит, как собрать, что поменять в
manifest.json), bastion.patch (правки кода), files/ (свои файлы поверх собранных), LICENSE автора,
card.json и icon.svg. Готовый пакет кладётся в packages/, дальше нужен pack.py.
Нужны git, node с npm и pnpm, а из Python ещё Pillow.
"""
import io, json, re, shutil, subprocess, sys, tempfile, zipfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent
SHIM = ROOT.parent / "src/app/extensions/current_tab.js"


def run(command, cwd):
    print(f"  {command}", flush=True)
    done = subprocess.run(command, shell=True, cwd=cwd, text=True, capture_output=True)
    if done.returncode:
        sys.exit(done.stdout[-3000:] + done.stderr[-3000:])


def merge(target, changes):
    """Правки manifest.json: null убирает ключ, вложенные объекты сливаются."""
    for key, value in changes.items():
        if value is None:
            target.pop(key, None)
        elif isinstance(value, dict) and isinstance(target.get(key), dict):
            merge(target[key], value)
        else:
            target[key] = value


def fetch(up, source, work):
    tree = work / "source"
    if source:
        # Чистая копия того же коммита: правки возьмутся только из bastion.patch.
        run(f"git clone -q --no-hardlinks {source} {tree} && git -C {tree} checkout -q {up['commit']}", work)
        modules = source / "node_modules"
        if modules.is_dir():
            (tree / "node_modules").symlink_to(modules)
    else:
        run(f"git init -q {tree} && git -C {tree} fetch -q --depth 1 {up['repo']} {up['commit']} && git -C {tree} checkout -q FETCH_HEAD", work)
    for path, sub in up.get("submodules", {}).items():
        part = work / "part"
        run(f"git init -q {part} && git -C {part} fetch -q --depth 1 {sub['repo']} {sub['commit']} && git -C {part} checkout -q FETCH_HEAD", work)
        shutil.copytree(part, tree / path, dirs_exist_ok=True, ignore=shutil.ignore_patterns(".git"))
    return tree


def shim(files, manifest):
    """Фон расширения под окошком видит вкладку, а не само окошко: то же, что делает
    src/app/extensions/background.rs с расширениями из магазинов."""
    worker = manifest.get("background", {}).get("service_worker")
    if not worker:
        return
    folder, _, name = worker.rpartition("/")
    moved = f"{folder}/bastion-original-{name}" if folder else f"bastion-original-{name}"
    files[moved] = files.pop(worker)
    files["bastion-current-tab.js"] = SHIM.read_text("utf-8").replace("__BASTION_PAGE__", "null").encode()
    paths = ["/bastion-current-tab.js", f"/{moved}"]
    module = manifest["background"].get("type") == "module"
    body = "".join(f"import {json.dumps(p)};\n" for p in paths) if module else f"importScripts({', '.join(map(json.dumps, paths))});\n"
    files[worker] = ("// Bastion: сначала прослойка Bastion, затем фон расширения.\n" + body).encode()


def icon(path, size):
    out = io.BytesIO()
    with Image.open(path) as image:
        image.resize((size, size), Image.LANCZOS).save(out, "PNG", optimize=True)
    return out.getvalue()


def port(slug, source):
    folder = ROOT / slug
    up = json.loads((folder / "upstream.json").read_text("utf-8"))
    print(f"{slug}: {up['name']} {up['version']}")
    with tempfile.TemporaryDirectory() as temp:
        work = Path(temp)
        tree = fetch(up, source, work)
        patch = folder / "bastion.patch"
        if patch.exists():
            run(f"git apply --whitespace=nowarn {patch}", tree)
        for command in up.get("build", []):
            if source and re.search(r" (ci|install)\b", command) and (tree / "node_modules").exists():
                continue
            run(command, tree)
        dist = tree / up.get("dist", ".")
        files = {p.relative_to(dist).as_posix(): p.read_bytes() for p in dist.rglob("*")
                 if p.is_file() and not p.relative_to(dist).as_posix().startswith((".git/", "node_modules/"))}
    keep, drop = re.compile("|".join(up.get("only", [""]))), re.compile("|".join(up.get("drop", ["$^"])))
    english = json.loads(files.get("_locales/en/messages.json", b"{}"))
    files = {n: d for n, d in files.items() if keep.match(n) and not drop.match(n) and not re.match(r"_locales/(?!ru/)", n)}
    for path, parts in up.get("cut", {}).items():
        text = files[path].decode()
        files[path] = "".join(text[text.index(start):text.index(end)] for start, end in parts).encode()
    manifest = json.loads(re.sub(r"(?m)^\s*//.*$|(?<=,)\s+//.*$", "", files["manifest.json"].decode()).replace(",\n  }", "\n  }"))
    merge(manifest, up["manifest"])
    icons = manifest.get("icons", {})
    card = json.loads((folder / "card.json").read_text("utf-8"))
    manifest |= {
        "name": up["title"],
        "description": card["about"],
        "version": up["version"],
        "icons": {"32": "icon-32.png", "128": "icon-128.png"},
        "homepage_url": "https://github.com/whoamidevs/bastion-browser/tree/main/extensions",
    }
    if up.get("own_icons"):
        manifest["icons"] = icons
    for key in ("key", "update_url", "author", "minimum_chrome_version", "short_name"):
        manifest.pop(key, None)
    if "action" in manifest:
        manifest["action"]["default_title"] = up["title"]
        # Фон Stylus читает из manifest.json все размеры значка: там картинки заменяет "icons".
        if not up.get("own_icons"):
            manifest["action"]["default_icon"] = {"32": "icon-32.png"}
    if any(n.startswith("_locales/") for n in files):
        manifest["default_locale"] = "ru"
        # Чего нет по-русски, берётся из английского.
        messages = english | json.loads(files["_locales/ru/messages.json"])
        for key, text in up.get("messages", {}).items():
            messages[key] = {**messages.get(key, {}), "message": text}
        for message in messages.values():
            for old, new in up.get("words", {}).items():
                message["message"] = message["message"].replace(old, new)
        files["_locales/ru/messages.json"] = json.dumps(messages, ensure_ascii=False, indent=1).encode()
    else:
        manifest.pop("default_locale", None)
    for path in up.get("icons", []):
        files[path] = icon(folder / "icon-128.png", int(re.findall(r"\d+", path)[-1]))
    shared = {p.name: p.read_bytes() for p in (ROOT / "shared").iterdir()} if up.get("shared", True) else {}
    own = {p.relative_to(folder / "files").as_posix(): p.read_bytes() for p in (folder / "files").rglob("*") if p.is_file()} if (folder / "files").exists() else {}
    files |= shared | own
    for name in ("icon-32.png", "icon-128.png"):
        files[name] = (folder / name).read_bytes()
    shim(files, manifest)
    files["manifest.json"] = json.dumps(manifest, ensure_ascii=False, indent=2).encode()
    files["LICENSE"] = (folder / "LICENSE").read_bytes()
    files["BASTION.txt"] = (
        f"{up['title']} — изменённая для Bastion версия {up['name']}, лицензия {up['license']} (файл LICENSE).\n"
        f"Исходники автора: {up['repo']}, коммит {up['commit']}.\n"
        f"Правки Bastion и сборка: https://github.com/whoamidevs/bastion-browser/tree/main/extensions/{slug}\n"
    ).encode()
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for name in sorted(files):
            info = zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0))
            info.compress_type, info.create_system, info.external_attr = zipfile.ZIP_DEFLATED, 3, 0o100644 << 16
            archive.writestr(info, files[name])
    for old in (ROOT / "packages").glob(f"{slug}-*.zip"):
        old.unlink()
    target = ROOT / "packages" / f"{slug}-{up['version']}.zip"
    target.write_bytes(out.getvalue())
    print(f"  {target.name}: {len(out.getvalue()) / 1024:.0f} КБ")


def main():
    args = sys.argv[1:]
    source = None
    if args[:1] == ["--source"]:
        source, args = Path(args[1]).resolve(), args[2:]
    for slug in args or sorted(p.parent.name for p in ROOT.glob("*/upstream.json")):
        port(slug, source)


main()
