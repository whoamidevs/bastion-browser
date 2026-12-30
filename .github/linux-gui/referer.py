# Сайт, который не отдаёт файлы без Referer, как vsthemes.org: рвёт соединение.
# referer.py <порт>; в журнале — кто и с каким Referer пришёл.
import http.server, socketserver, sys

PORT = int(sys.argv[1])
PAGE = f"""<html lang="ru"><meta charset="utf-8"><title>Темы</title><body><h1>Темы</h1>
<img src="http://files.shop.localhost:{PORT}/own.png"><img src="http://other.localhost:{PORT}/alien.png">
<a id="get" href="/theme.zip">Скачать</a><script>
fetch('/tell?from=' + encodeURIComponent(document.referrer));
setTimeout(() => document.getElementById('get').click(), 2000);
</script></body></html>""".encode()


class Site(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        referer = self.headers.get("Referer", "-")
        print(self.path, referer, flush=True)
        if self.path == "/theme.zip":
            if referer == "-":
                self.close_connection = True
                return
            return self.answer(b"PK\5\6" + b"\0" * 18, "application/zip")
        if self.path == "/theme":
            return self.answer(PAGE)
        if self.path == "/":
            return self.answer(b'<html lang="ru"><body><script>location.href = "/theme"</script></body></html>')
        self.answer(b"", "text/plain")

    def answer(self, body, kind="text/html; charset=utf-8"):
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        if kind == "application/zip":
            self.send_header("Content-Disposition", 'attachment; filename="theme.zip"')
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = daemon_threads = True


Server(("127.0.0.1", PORT), Site).serve_forever()
