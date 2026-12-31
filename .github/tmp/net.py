import json,sys
t=open(sys.argv[1],encoding='utf-8',errors='replace').read()
try: d=json.loads(t)
except Exception: d=json.loads(t[:t.rstrip().rfind('\n')].rstrip().rstrip(',')+']}')
c=d['constants']; ty={v:k for k,v in c['logEventTypes'].items()}; er={v:k for k,v in c['netError'].items()}
url={}
for e in d['events']:
    i=e['source']['id']; k=ty[e['type']]; p=e.get('params',{})
    if k=='URL_REQUEST_START_JOB' and 'vsthemes' in p.get('url',''):
        url[i]=1; print(e['time'],i,p.get('method'),p['url'])
    elif i in url:
        if k=='HTTP_TRANSACTION_READ_RESPONSE_HEADERS': print(e['time'],i,'->',p['headers'][0])
        if p.get('net_error'): print(e['time'],i,k,er.get(p['net_error']))
