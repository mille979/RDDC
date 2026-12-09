"""infobox di un articolo di Wikipedia (HTML) → {etichetta: testo}"""
import re,html as H
def text(s):
    s=re.sub(r'<sup[^>]*class="[^"]*reference[^"]*"[^>]*>.*?</sup>','',s,flags=re.S)
    s=re.sub(r'<style[^>]*>.*?</style>','',s,flags=re.S)
    s=re.sub(r'<span[^>]*display:\s*none[^>]*>.*?</span>','',s,flags=re.S)
    s=re.sub(r'<br\s*/?>|</li>|</p>|</div>',' ; ',s)
    s=re.sub(r'<[^>]+>','',s);s=H.unescape(s).replace('\xa0',' ').replace('​','')
    s=re.sub(r'\[\s*(\d+|[a-z]|citation needed|note \d+)\s*\]','',s)
    s=re.sub(r'\s+',' ',s);s=re.sub(r'(\s*;\s*)+','; ',s).strip(' ;')
    return s
def infobox(h):
    m=re.search(r'<table[^>]*class="[^"]*\binfobox\b[^"]*"[^>]*>(.*?)</table>',h,re.S)
    if not m: return None
    t=m.group(1);out={}
    for th,td in re.findall(r'<tr[^>]*>\s*<th[^>]*class="[^"]*infobox-label[^"]*"[^>]*>(.*?)</th>\s*<td[^>]*class="[^"]*infobox-data[^"]*"[^>]*>(.*?)</td>\s*</tr>',t,re.S):
        k=text(th);v=text(td)
        if k and v: out[k]=v
    ab=re.search(r'class="[^"]*infobox-above[^"]*"[^>]*>(.*?)</t[hd]>',t,re.S)
    if ab: out['_name']=text(ab.group(1))
    im=re.search(r'<img[^>]+src="(//(?:upload|thumb)\.wikimedia\.org/[^"?]+)',t)
    if im: out['_img']='https:'+im.group(1)
    return out
def lead(h):
    b=h.split('id="mw-content-text"',1)[-1]
    for p in re.findall(r'<p(?:\s[^>]*)?>(.*?)</p>',b,re.S):
        t=text(p)
        if len(t)>60: return t
    return ''
