"""Вместо GitHub для проверки обновления: update_server.py <порт> <папка с образом и SHA256SUMS.txt>.
Сначала последним называет выпуск 9.9.8, потом 9.9.9: Bastion должен поставить более новый.
Когда образ скачан, новее ничего нет, иначе проверяемая сборка обновлялась бы по кругу."""
import http.server
import pathlib
import socketserver
import sys

ROOT = pathlib.Path(sys.argv[2])
asked = 0
served = False


class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        global asked, served
        name = self.path.rsplit("/", 1)[-1]
        if self.path == "/releases/latest":
            version = "0.0.1" if served else "9.9.8" if asked == 0 else "9.9.9"
            asked += 1
            self.send_response(302)
            self.send_header("Location", f"/releases/tag/v{version}")
            self.end_headers()
        elif self.path.startswith("/releases/download/v9.9.9/") and (ROOT / name).is_file():
            served = served or name.endswith(".dmg")
            self.reply((ROOT / name).read_bytes(), "application/octet-stream")
        elif self.path == "/page":
            self.reply("<!doctype html><meta charset=utf-8><title>Вкладка</title><h1>Вкладка до обновления</h1>".encode(), "text/html")
        else:
            self.send_error(404)

    def reply(self, body, kind):
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt, *args):
        print(fmt % args, flush=True)


class Server(socketserver.ThreadingTCPServer):
    """Не HTTPServer: тот при запуске ищет имя компьютера в сети, на Mac это до минуты без ответа."""
    allow_reuse_address = True
    daemon_threads = True


Server(("127.0.0.1", int(sys.argv[1])), H).serve_forever()
