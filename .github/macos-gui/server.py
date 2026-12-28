"""Страницы для проверки на Mac. Каждый запрос — строка в журнале, итоги страниц — /log?…"""
import http.server
import socketserver
import sys
import time
import urllib.parse

HEAD = ("<!doctype html><meta charset=utf-8><style>body{margin:0;font:28px -apple-system;background:%s;color:#fff;height:100vh;"
        "display:grid;place-items:center}a,button{position:fixed;inset:0;font:inherit;background:none;border:0;color:#fff;display:grid;place-items:center;cursor:pointer}</style>"
        "<title>%s</title><script>const log=(k,v)=>fetch('/log?'+k+'='+encodeURIComponent(v));log('open',location.pathname);"
        "onerror=(m)=>log('error',m)</script>")
PAGES = {
    "/": ("#264653", "Начало", "Проверка Bastion<script>log('ua',navigator.userAgent);log('w',innerWidth+'x'+innerHeight);"
          "log('cookie',document.cookie);document.cookie='seen=1;max-age=9999';"
          "log('tz',Intl.DateTimeFormat().resolvedOptions().timeZone);log('dark',matchMedia('(prefers-color-scheme:dark)').matches)</script>"),
    "/popup": ("#7b2cbf", "Окошко", "<button onclick=\"const w=open('/child','x','width=420,height=320');log('popup',!!w);onmessage=e=>log('opener',e.data)\">Открыть окошко</button>"),
    "/child": ("#e76f51", "Дочернее", "Дочернее окно<script>opener&&opener.postMessage('hi','*');log('has_opener',!!opener)</script>"),
    "/blank": ("#2a9d8f", "Ссылка", "<a target=_blank href='/target'>Ссылка в новой вкладке</a>"),
    "/target": ("#264653", "Цель", "Открыто"),
    "/dl": ("#0077b6", "Загрузка", "<a href='/file.bin'>Скачать файл</a>"),
    "/dialog": ("#6a4c93", "Вопрос", "<button onclick=\"log('confirm',confirm('Точно продолжить?'))\">Спросить</button>"),
    "/full": ("#1d3557", "Весь экран", "<button onclick=\"document.documentElement.requestFullscreen().then(()=>log('full',innerWidth+'x'+innerHeight),e=>log('full',e))\">На весь экран</button>"),
    "/ads": ("#3a5a40", "Реклама", "Реклама<div class='adsbygoogle' style='width:300px;height:80px;background:red'>БАННЕР</div><script>"
             "const t=(n,u)=>{const s=document.createElement('script');s.src=u;s.onload=()=>log(n,'loaded');s.onerror=()=>log(n,'blocked');document.head.append(s)};"
             "t('ad','https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js');t('ga','https://www.google-analytics.com/analytics.js');"
             "t('jq','https://ajax.googleapis.com/ajax/libs/jquery/3.7.1/jquery.min.js');"
             "setTimeout(()=>log('banner',getComputedStyle(document.querySelector('.adsbygoogle')).display),2500)</script>"),
    "/form": ("#444", "Вход", "<form action='/logged' method=post style='display:grid;gap:12px'><input name=u autocomplete=username autofocus><input name=p type=password><input type=submit value=Войти></form>"),
    "/logged": ("#264653", "Вошли", "Вошли"),
    "/sound": ("#9b2226", "Звук", "<button onclick=\"const c=new AudioContext(),o=c.createOscillator();o.connect(c.destination);o.start();c.resume().then(()=>log('audio',c.state))\">Звук</button>"),
    "/tz": ("#264653", "Ещё", "ещё"),
}


class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/log":
            print(time.strftime("%X"), "LOG", urllib.parse.unquote(self.path[5:]), flush=True)
            self.send_response(204)
            self.end_headers()
            return
        print(time.strftime("%X"), "GET", self.path, "| via", self.headers.get("X-Via", "-"), "| cookie", self.headers.get("Cookie", "-"), flush=True)
        if path == "/file.bin":
            body = b"x" * 300_000
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Disposition", "attachment; filename=proba.bin")
        elif path in PAGES:
            color, title, html = PAGES[path]
            body = (HEAD % (color, title) + html).encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
        else:
            body = b"404"
            self.send_response(404)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        self.rfile.read(int(self.headers.get("Content-Length", 0)))
        self.do_GET()

    def log_message(self, *a):
        pass


class Server(http.server.ThreadingHTTPServer):
    # Обычный сервер спрашивает у сети имя своего адреса, и macOS показывает поверх окна
    # вопрос о доступе Python к локальной сети: он закрывает снимки и забирает клавиши.
    def server_bind(self):
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[:2]


Server(("127.0.0.1", int(sys.argv[1])), H).serve_forever()
