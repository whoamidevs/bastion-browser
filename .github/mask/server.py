# Сайт для слепка браузера: страница index.html присылает слепок на /done?<имя>, он
# ложится в <папка>/<имя>.json вместе с заголовками запросов в том порядке, в каком пришли.
# server.py <порт> <папка>
import functools, http.server, json, pathlib, sys

out = pathlib.Path(sys.argv[2])
seen = {}


class Site(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        path = self.path.split("?")[0]
        seen[f"заголовки {path}"] = " | ".join(f"{k}: {v}" for k, v in self.headers.items())
        super().do_GET()

    def end_headers(self):
        self.send_header("Accept-CH", "Sec-CH-UA-Full-Version-List, Sec-CH-UA-Platform-Version, Sec-CH-UA-Arch, Sec-CH-UA-Model, Sec-CH-UA-Bitness, Device-Memory, Sec-CH-Device-Memory, DPR, Sec-CH-DPR, Viewport-Width, Sec-CH-Viewport-Width, RTT, Downlink, ECT, Sec-CH-Prefers-Color-Scheme")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        name = self.path.partition("?")[2] or "x"
        body.update(seen)
        body["заголовки POST"] = " | ".join(f"{k}: {v}" for k, v in self.headers.items())
        (out / f"{name}.json").write_text(json.dumps(body, ensure_ascii=False, indent=0), "utf-8")
        seen.clear()
        self.send_response(204)
        self.end_headers()

    def log_message(self, *_):
        pass


http.server.ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), functools.partial(Site, directory=pathlib.Path(__file__).parent)).serve_forever()
