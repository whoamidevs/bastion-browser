# Сайт со строгой защитой скачивания, как vsthemes.org: файл отдаёт только тому же браузеру
# (User-Agent и подсказки Sec-CH-UA), который открыл страницу, и только со своей страницы
# (Referer). Иначе рвёт соединение. referer.py <порт>; в журнале — кто и с чем пришёл.
import http.server, socketserver, sys, urllib.parse

PORT = int(sys.argv[1])
BIG = 'style="display: block; width: 100%; height: 80vh; font-size: 40px; background: #dde"'
# Чем страница открывает файл: щелчок в середину окна попадает в большую кнопку.
WAYS = {
    "link": f'<a href="/link.zip" target="_blank" {BIG}>Ссылка в новой вкладке</a>',
    "noref": f'<a href="/noref.zip" target="_blank" rel="noopener" {BIG}>То же без связи с окном</a>',
    "open": f"""<button onclick="window.open('/open.zip')" {BIG}>window.open</button>""",
    "blank": f"""<button onclick="const w = window.open(''); w.location = '/blank.zip'" {BIG}>Пустое окно, потом адрес</button>""",
    "form": f'<form action="/form.zip" method="post" target="_blank"><input type="hidden" name="key" value="42"><button {BIG}>Форма</button></form>',
}
# Без щелчка: картинки, фрейм, воркер и обычная ссылка.
PLAIN = f"""<img src="http://files.shop.localhost:{PORT}/own.png"><img src="http://other.localhost:{PORT}/alien.png">
<iframe src="/frame"></iframe><a id="get" href="/theme.zip">Скачать</a><script>
fetch('/tell?from=' + encodeURIComponent(document.referrer));
new Worker(URL.createObjectURL(new Blob(["fetch('http://shop.localhost:{PORT}/worker?ua=' + encodeURIComponent(navigator.userAgent), {{ mode: 'no-cors' }})"])));
setTimeout(() => document.getElementById('get').click(), 2000);
</script>"""


class Site(http.server.BaseHTTPRequestHandler):
    seen = set()

    def do_GET(self):
        self.reply("-")

    def do_POST(self):
        self.reply(self.rfile.read(int(self.headers.get("Content-Length", 0))).decode())

    def reply(self, body):
        url = urllib.parse.urlsplit(self.path)
        who = (self.headers.get("User-Agent"), self.headers.get("Sec-CH-UA", "-"))
        referer = self.headers.get("Referer", "-")
        same = who in self.seen or not self.seen
        # Одной строкой за раз: запросы идут разом, print из разных потоков смешал бы их.
        # «тот же» — браузер назвался так же, как в первый раз.
        sys.stdout.write(f"{self.path} {referer} | {body} | {'same' if same else 'OTHER'} | {who[0]} | {who[1]}\n")
        sys.stdout.flush()
        if same:
            self.seen.add(who)
        if url.path.endswith(".zip"):
            if referer == "-" or not same:
                self.close_connection = True
                return
            return self.answer(b"PK\5\6" + b"\0" * 18, "application/zip")
        if url.path == "/theme":
            return self.page("<h1>Темы</h1>" + WAYS.get(url.query, PLAIN))
        if url.path == "/":
            return self.page('<script>location.href = "/theme"</script>')
        self.answer(b"", "text/plain")

    def page(self, body):
        self.answer(f'<html lang="ru"><meta charset="utf-8"><title>Темы</title><body>{body}</body></html>'.encode())

    def answer(self, body, kind="text/html; charset=utf-8"):
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        if kind == "application/zip":
            self.send_header("Content-Disposition", f'attachment; filename="{self.path[1:]}"')
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = daemon_threads = True


Server(("127.0.0.1", PORT), Site).serve_forever()
