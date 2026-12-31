import json, os, subprocess, sys, time
from playwright.sync_api import sync_playwright
exe, out = sys.argv[1], sys.argv[2]
prof = os.path.join(out, 'profile'); os.makedirs(prof)
json.dump({'onboarded': True, 'check_updates': False, 'discord': False, 'tor': True, 'tor_mode': 'direct'}, open(os.path.join(prof, 'settings.json'), 'w'))
env = dict(os.environ, BASTION_PROFILE=prof, BASTION_CDP_PORT='9333')
app = subprocess.Popen([exe, 'https://vsthemes.org/'], env=env)
start = time.time(); said = ''; clicked = 0
def say(*a): print(f'{time.time()-start:6.1f}', *a, flush=True)
with sync_playwright() as p:
    b = None
    while time.time() - start < 60:
        try: b = p.chromium.connect_over_cdp('http://127.0.0.1:9333'); break
        except Exception: time.sleep(2)
    while time.time() - start < 330:
        pages = [q for c in b.contexts for q in c.pages]
        ui = next((q for q in pages if 'bastion.localhost' in q.url), None)
        site = next((q for q in pages if 'vsthemes' in q.url or 'chrome-error' in q.url), None)
        if not ui:
            try: b.close()
            except Exception: pass
            b = p.chromium.connect_over_cdp('http://127.0.0.1:9333'); time.sleep(2); continue
        try: title = site.title() if site else '-'
        except Exception: title = '?'
        box = ''
        try: box = ui.evaluate("document.querySelector('#hlp.on')?.innerText || ''").replace('\n', ' | ')
        except Exception as e: box = f'? {e}'[:80]
        now = f'{site.url if site else "-"} [{title}] :: {box}'
        if now != said: say(now); said = now
        if 'Проверка браузера' in title or 'VSThemes' in title:
            time.sleep(12); say('OPENED after', clicked, 'clicks; box:', ui.evaluate("document.querySelector('#hlp.on')?.innerText || ''")); break
        if 'Подобрать' in box and clicked < 2:
            time.sleep(1)
            r = ui.evaluate("(()=>{const e=document.querySelector('[data-step=circuit]'); if(e) e.click(); return !!e})()"); clicked += r; say('CLICK', r)
        time.sleep(1)
app.kill()
