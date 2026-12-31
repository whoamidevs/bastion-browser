import json,sys
t=open(sys.argv[1],encoding='utf-8',errors='replace').read()
try: d=json.loads(t)
except Exception:
    t=t[:t.rstrip().rfind('\n')].rstrip().rstrip(',')+']}'
    d=json.loads(t)
c=d['constants']; ty={v:k for k,v in c['logEventTypes'].items()}; er={v:k for k,v in c['netError'].items()}
want=set()
for e in d['events']:
    p=json.dumps(e.get('params',{}),ensure_ascii=False)
    if 'vsthemes' in p: want.add(e['source']['id'])
n=0
for e in d['events']:
    if e['source']['id'] in want:
        k=ty[e['type']]; p=e.get('params',{})
        if any(w in k for w in ('SEND_HEADERS','SEND_REQUEST','READ_RESPONSE','RECV_HEADERS','RST','GOAWAY','SPDY_SESSION_CLOSE','STREAM_ERROR')) or 'net_error' in p:
            if 'net_error' in p: p['net_error']=er.get(p['net_error'],p['net_error'])
            s=json.dumps(p,ensure_ascii=False)
            if n<60: print(k,s[:1800]); n+=1
