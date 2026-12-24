"""Для firefox.ps1. `profile <папка Firefox>` — пробный профиль с cookie;
`serve <порт> <журнал>` — сайт, который пишет в журнал, какие cookie прислал браузер."""
import http.server
import os
import sqlite3
import sys
import time


def profile(root):
    path = os.path.join(root, "Profiles", "test.default-release")
    os.makedirs(path)
    with open(os.path.join(root, "profiles.ini"), "w") as ini:
        ini.write("[Profile0]\nName=default-release\nIsRelative=1\n"
                  "Path=Profiles/test.default-release\nDefault=1\n")
    places = sqlite3.connect(os.path.join(path, "places.sqlite"))
    places.execute("CREATE TABLE moz_places (id INTEGER PRIMARY KEY)")
    places.commit()
    later = int(time.time()) + 10_000_000
    host = "news.localhost"
    rows = [
        # Вход, который страница не видит; срок в секундах, как в прежних Firefox.
        ("", "sid", "firefox", host, later, 0, 1, 1),
        # Срок в миллисекундах, как в новых; SameSite не указан.
        ("", "plain", "ok", host, later * 1000, 0, 0, 256),
        ("", "old", "expired", host, 1000, 0, 0, 1),
        ("^userContextId=1", "box", "container", host, later, 0, 0, 1),
    ]
    # Как у настоящего профиля: тысячи cookie сотен сайтов. Домены разные: движок держит
    # не больше 180 cookie на домен вместе с поддоменами.
    rows += [("", f"c{i}", "v", f".site{i // 5}-example.com", later, 1, i % 2, 0) for i in range(3000)]
    db = sqlite3.connect(os.path.join(path, "cookies.sqlite"))
    db.execute("CREATE TABLE moz_cookies (id INTEGER PRIMARY KEY, originAttributes TEXT, name TEXT, "
               "value TEXT, host TEXT, path TEXT DEFAULT '/', expiry INTEGER, "
               "lastAccessed INTEGER DEFAULT 1, isSecure INTEGER, isHttpOnly INTEGER, sameSite INTEGER)")
    db.executemany("INSERT INTO moz_cookies (originAttributes, name, value, host, expiry, isSecure, "
                   "isHttpOnly, sameSite) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", rows)
    db.commit()


def serve(port, log):
    class Site(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            with open(log, "a") as out:
                out.write(f"{self.path} {self.headers.get('Cookie', '-')}\n")
            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.end_headers()
            self.wfile.write(b"<title>ok</title>ok")

        def log_message(self, *args):
            pass

    http.server.ThreadingHTTPServer(("127.0.0.1", port), Site).serve_forever()


if sys.argv[1] == "profile":
    profile(sys.argv[2])
else:
    serve(int(sys.argv[2]), sys.argv[3])
