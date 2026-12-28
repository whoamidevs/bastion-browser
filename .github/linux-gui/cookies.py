# Сайт для проверки удаления cookie: /login ставит cookie всех видов, остальные страницы
# ничего не ставят. Какие cookie пришли с запросом, — в журнале, строкой «адрес имена».
# cookies.py <порт>
import http.server, sys

LASTING = "; Max-Age=86400"


class Site(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        host = self.headers.get("Host", "").split(":")[0]
        got = sorted(part.split("=")[0].strip() for part in self.headers.get("Cookie", "").split(";") if part.strip())
        if self.path != "/favicon.ico":
            print(f"{host}{self.path} [{' '.join(got)}]", flush=True)
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        if self.path == "/login":
            site = host.removeprefix("my.")
            for cookie in (
                "plain=1; Path=/",
                f"lasting=1; Path=/{LASTING}",
                f"hidden=1; Path=/; HttpOnly; SameSite=Lax{LASTING}",
                f"deep=1; Path=/deep{LASTING}",
                f"wide=1; Path=/; Domain={site}{LASTING}",
            ):
                self.send_header("Set-Cookie", cookie)
        self.end_headers()
        self.wfile.write(f"<!doctype html><html lang=ru translate=no><h1>{host}{self.path}</h1><p>{' '.join(got) or 'cookie нет'}</p>".encode())

    def log_message(self, *_):
        pass


http.server.ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), Site).serve_forever()
