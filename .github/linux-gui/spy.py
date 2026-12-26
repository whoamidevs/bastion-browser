# Сайт для проверки защиты от слежки: файлы из www и /accept — язык из заголовка запроса.
# spy.py <порт>
import functools, http.server, pathlib, sys


class Site(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path != "/accept":
            return super().do_GET()
        body = self.headers.get("Accept-Language", "").encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/plain")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


www = pathlib.Path(__file__).parent / "www"
http.server.ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), functools.partial(Site, directory=www)).serve_forever()
