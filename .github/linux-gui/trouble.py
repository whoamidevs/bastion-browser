# Сайты для проверки подсказки «Сайт не работает», памяти сайтов и размера страницы: что
# отвечать, решает имя сайта. trouble.py <порт>
import http.server, socketserver, sys

APP = b"document.body.innerHTML = '<h1>\xd0\xa0\xd0\xb0\xd0\xb1\xd0\xbe\xd1\x82\xd0\xb0\xd0\xb5\xd1\x82</h1><p>' + 'text '.repeat(200) + '</p>';"
# Рассказывает, помнят ли здесь человека и какого размера страница.
TELL = b"""<html lang="ru"><body><h1>\xd0\xa1\xd0\xb0\xd0\xb9\xd1\x82</h1><script>
document.body.append('text '.repeat(200));
fetch('/tell?cookie=' + encodeURIComponent(document.cookie) + '&store=' + (localStorage.me || '') + '&size=' + innerWidth + 'x' + innerHeight + '&from=' + encodeURIComponent(document.referrer)).then(() => {
  document.cookie = 'me=1; max-age=9999999'; localStorage.me = 1;
  document.cookie = '_ga=GA1.1.1234567890.1234567890; max-age=9999999';
});
</script></body></html>"""


class Site(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        name = self.headers.get("Host", "").split(".")[0]
        sys.stdout.write(f"{name} {self.path}\n")
        sys.stdout.flush()
        if self.path == "/ad_header.js":
            return self.answer(200, APP, "text/javascript")
        if self.path.startswith("/tell") or self.path == "/favicon.ico":
            return self.answer(200, b"", "text/plain")
        if name == "blank":
            return self.answer(200, b'<html lang="ru"><body><script src="/ad_header.js"></script></body></html>')
        if name == "refused":
            return self.answer(403, b'<html lang="ru"><body><h1>Access Denied</h1></body></html>')
        if name == "down":
            return self.answer(503, b'<html lang="ru"><body><h1>Service Unavailable</h1></body></html>')
        self.answer(200, TELL)

    def answer(self, code, body, kind="text/html; charset=utf-8"):
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


class Server(http.server.ThreadingHTTPServer):
    def server_bind(self):
        # Без поиска своего имени в сети: на Mac он ждёт разрешения человека.
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = "localhost", self.server_address[1]


Server(("127.0.0.1", int(sys.argv[1])), Site).serve_forever()
