# Сайт для проверки защиты от слежки: файлы из www; /accept, /gpc и /cookies — заголовки
# запроса (язык, просьба не продавать данные, cookie); /frame.html — страница чужого сайта
# во фрейме: ставит cookie и рассказывает, вернулись ли они; /csp.html нарушает свою же
# политику, и движок шлёт об этом отчёт; /posts — какие отчёты дошли с прошлого вопроса.
# spy.py <порт>
import functools, http.server, pathlib, sys

ECHO = {"/accept": "Accept-Language", "/gpc": "Sec-GPC", "/cookies": "Cookie"}
FRAME = b"""<script>
document.cookie = 'js=1; SameSite=None; Secure';
fetch('/cookies').then((r) => r.text()).then((t) => parent.postMessage({ foreign: t }, '*'));
</script>"""
CSP = "img-src 'none'; report-uri /left/csp-report"
posts = []


class Site(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/frame.html":
            return self.answer(FRAME, "text/html", {"Set-Cookie": "http=1; Path=/; SameSite=None; Secure"})
        if self.path == "/csp.html":
            return self.answer(b'<img src="/x.png">', "text/html", {"Content-Security-Policy": CSP})
        if self.path == "/posts":
            got, posts[:] = sorted(posts), []
            return self.answer(" ".join(got).encode(), "text/plain", {})
        if self.path in ECHO:
            return self.answer(self.headers.get(ECHO[self.path], "").encode(), "text/plain", {})
        return super().do_GET()

    def do_POST(self):
        self.rfile.read(int(self.headers.get("Content-Length", 0)))
        posts.append(self.path)
        self.answer(b"", "text/plain", {})

    def answer(self, body, kind, headers):
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        for name, value in headers.items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(body)


www = pathlib.Path(__file__).parent / "www"
http.server.ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), functools.partial(Site, directory=www)).serve_forever()
