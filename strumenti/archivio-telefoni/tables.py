"""tabelle wikitable (HTML) → righe con intestazioni, celle unite (rowspan/colspan) ripetute, link della prima cella"""
import re,html as H
from html.parser import HTMLParser
import ibox
class TP(HTMLParser):
    def __init__(s):
        super().__init__();s.tables=[];s.stack=[];s.cell=None;s.depth=0
    def handle_starttag(s,tag,a):
        a=dict(a)
        if tag=='table':
            s.depth+=1
            if 'wikitable' in (a.get('class') or '') and s.depth==1 or (s.stack and False):
                s.stack.append({'rows':[],'sec':s.sec if hasattr(s,'sec') else ''})
            elif not s.stack: pass
        if not s.stack or s.depth!=1: 
            if tag in('h2','h3','h4') and not s.stack: s.hbuf='';s.inh=True
            return
        t=s.stack[-1]
        if tag=='tr': t['rows'].append([])
        elif tag in('td','th'):
            s.cell={'th':tag=='th','txt':'','rs':int(re.sub(r'\D','',a.get('rowspan','1')) or 1),'cs':int(re.sub(r'\D','',a.get('colspan','1')) or 1),'links':[]}
            if t['rows']: t['rows'][-1].append(s.cell)
        elif tag=='a' and s.cell is not None:
            h=re.sub(r'^https://[a-z]+\.wikipedia\.org','',a.get('href',''))
            if h.startswith('/wiki/') and ':' not in h[6:] and '#' not in h and '?' not in h and 'new' not in (a.get('class') or '').split() and 'mw:WikiLink' in (a.get('rel') or 'mw:WikiLink'): s.cell['links'].append(H.unescape(a.get('title') or ''))
        elif tag=='br' and s.cell is not None: s.cell['txt']+=' ; '
        elif tag=='sup' and s.cell is not None: s.skip=True
    def handle_endtag(s,tag):
        if tag in('h2','h3','h4') and getattr(s,'inh',False): s.inh=False;s.sec=re.sub(r'\[edit\]','',s.hbuf).strip()
        if tag=='table':
            if s.stack and s.depth==1: s.tables.append(s.stack.pop())
            s.depth-=1
        if tag in('td','th'): s.cell=None
        if tag=='sup': s.skip=False
    def handle_data(s,d):
        if getattr(s,'inh',False): s.hbuf+=d
        if s.cell is not None and not getattr(s,'skip',False): s.cell['txt']+=d
def grid(t):
    out=[];pend={}
    for r in t['rows']:
        row=[];ci=0;cells=list(r)
        while cells or ci in pend:
            if ci in pend:
                c,left=pend[ci];row.append(c)
                if left>1: pend[ci]=(c,left-1)
                else: del pend[ci]
                ci+=1;continue
            c=cells.pop(0)
            for k in range(c['cs']):
                row.append(c)
                if c['rs']>1: pend[ci]=(c,c['rs']-1)
                ci+=1
        out.append(row)
    return out
def tables(h):
    p=TP();p.sec='';p.feed(h.split('id="mw-content-text"',1)[-1]);res=[]
    for t in p.tables:
        g=grid(t)
        if not g: continue
        hdr=[re.sub(r'\s+',' ',H.unescape(c['txt'])).strip() for c in g[0]]
        rows=[]
        for r in g[1:]:
            if all(c['th'] for c in r) and len(set(id(c) for c in r))<=1: continue
            rows.append({hdr[i] if i<len(hdr) else f'c{i}':(re.sub(r'\s+',' ',re.sub(r'\[\s*(\d+|[a-z]|citation needed)\s*\]','',H.unescape(c['txt']))).strip(' ;'),c['links']) for i,c in enumerate(r)})
        res.append({'sec':t['sec'],'hdr':hdr,'rows':rows})
    return res
