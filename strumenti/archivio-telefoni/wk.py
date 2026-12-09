"""Lettore cortese di Wikipedia: solo pagine /wiki/ (consentite da robots.txt), ~1 richiesta al secondo, cache su disco."""
import os, time, hashlib, urllib.request, urllib.parse, urllib.error, ssl
BASE=os.path.dirname(os.path.abspath(__file__))
CACHE=os.path.join(BASE,'cache');os.makedirs(CACHE,exist_ok=True)
UA='VintageCatalogBuilder/0.1 (personal non-commercial catalog; about 1 request per second)'
_last=[0.0]
ctx=ssl.create_default_context(cafile=os.environ.get('SSL_CERT_FILE') or None)
opener=urllib.request.build_opener(urllib.request.ProxyHandler(),urllib.request.HTTPSHandler(context=ctx))
def get(lang,path,delay=1.1):
    url=f'https://{lang}.wikipedia.org/wiki/{path}'
    key=hashlib.sha1(url.encode()).hexdigest()
    f=os.path.join(CACHE,key+'.html')
    if os.path.exists(f):
        return open(f,encoding='utf-8').read()
    if os.environ.get('WK_OFFLINE'): return ''
    for attempt in range(6):
        w=_last[0]+delay-time.time()
        if w>0: time.sleep(w)
        _last[0]=time.time()
        try:
            req=urllib.request.Request(url,headers={'User-Agent':UA,'Accept-Encoding':'identity'})
            with opener.open(req,timeout=40) as r:
                t=r.read().decode('utf-8','replace')
            open(f,'w',encoding='utf-8').write(t)
            return t
        except urllib.error.HTTPError as e:
            if e.code==404:
                open(f,'w',encoding='utf-8').write('')
                return ''
            if e.code in (429,503,502,504):
                time.sleep(min(300,15*(2**attempt)))
                continue
            raise
        except Exception:
            time.sleep(10*(attempt+1))
    raise RuntimeError('non riesco a leggere '+url)
def q(s):
    return urllib.parse.quote(s.replace(' ','_'),safe=':/()_,-.\'!')
