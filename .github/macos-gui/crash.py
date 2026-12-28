"""Коротко о падениях: crash.py <файлы .ips> — причина и стек упавшего потока."""
import json
import sys

for path in sys.argv[1:]:
    body = json.loads(open(path, encoding="utf-8").read().split("\n", 1)[1])
    images = [i.get("name", "?") for i in body["usedImages"]]
    print("ПАДЕНИЕ", path.rsplit("/", 1)[-1], body.get("exception"), body.get("termination", {}).get("indicator"))
    for name, lines in body.get("asi", {}).items():
        print("  ", name, lines)
    for label, frames in (("бросили", body.get("lastExceptionBacktrace", [])), ("поток", body["threads"][body["faultingThread"]]["frames"])):
        for f in frames[:45]:
            print("  ", label, images[f["imageIndex"]], f.get("symbol", hex(f["imageOffset"])), f.get("sourceFile", ""), f.get("sourceLine", ""))
