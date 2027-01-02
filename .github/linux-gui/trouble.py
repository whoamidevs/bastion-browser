# Сайты для проверки подсказки «Сайт не работает», памяти сайтов и размера страницы: что
# отвечать, решает имя сайта. trouble.py <порт>
import http.server, socketserver, sys

APP = "document.body.innerHTML = '<h1>Работает</h1><p>' + 'текст '.repeat(200) + '</p>';".encode()
# Рассказывает, помнят ли здесь человека и какого размера страница.
TELL = """<html lang="ru"><meta charset="utf-8"><body><h1>Сайт</h1><script>
document.body.append('текст '.repeat(200));
fetch('/tell?cookie=' + encodeURIComponent(document.cookie) + '&store=' + (localStorage.me || '') + '&size=' + innerWidth + 'x' + innerHeight + '&from=' + encodeURIComponent(document.referrer)).then(() => {
  document.cookie = 'me=1; max-age=9999999'; localStorage.me = 1;
  document.cookie = '_ga=GA1.1.1234567890.1234567890; max-age=9999999';
});
</script></body></html>""".encode()

# Сам скачивает файл со своей страницы. Ровный цвет сверху: окошко подсказки его закрыло бы.
FILE = """<html lang="ru"><meta charset="utf-8"><body style="margin: 0; padding-top: 400px; background: #00c878">
<a id="get" href="/setup.zip">Скачать</a><p id="text"></p><script>
document.getElementById('text').append('текст '.repeat(200));
setTimeout(() => document.getElementById('get').click(), 1000);
</script></body></html>""".encode()


class Site(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        name = self.headers.get("Host", "").split(".")[0]
        sys.stdout.write(f"{name} {self.path}\n")
        sys.stdout.flush()
        if self.path == "/ad_header.js":
            return self.answer(200, APP, "text/javascript; charset=utf-8")
        if self.path.startswith("/tell") or self.path == "/favicon.ico":
            return self.answer(200, b"", "text/plain")
        if self.path == "/setup.zip":
            return self.answer(200, b"PK\5\6" + b"\0" * 18, "application/zip")
        if name == "file":
            return self.answer(200, FILE)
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
