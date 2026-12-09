import sys,os,json,re,collections
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import wk,ibox,tables,norm as N
BASE=os.path.dirname(os.path.abspath(__file__))
MAXY=2016
TITLES=json.load(open(os.path.join(BASE,'titles.json')))
ROWS=json.load(open(os.path.join(BASE,'listrows.json')))
BRANDS=['Sony Ericsson','Nokia','Samsung','Motorola','LG','BlackBerry','Palm','Handspring','Sony','HTC','Siemens','Microsoft','Kyocera','Garmin','Acer','Tapwave','Qualcomm','Alcatel','Sagem','Benefon','Mitsubishi','Panasonic','Sharp','NEC','Philips','Pantech','Hewlett-Packard','HP','Dell','Asus','Huawei','ZTE','Google','T-Mobile','Verizon','AT&T','Sprint']
MANU=[(r'research in motion|\bRIM\b|blackberry','BlackBerry'),(r'sony ericsson','Sony Ericsson'),(r'\bsamsung','Samsung'),(r'\bLG\b|lg electronics','LG'),(r'motorola','Motorola'),(r'microsoft','Microsoft'),(r'\bnokia|HMD','Nokia'),(r'handspring','Handspring'),(r'\bpalm\b|palm,? inc|palm computing|3com|u\.s\. robotics','Palm'),(r'\bsony\b','Sony'),(r'\bHTC\b','HTC'),(r'siemens','Siemens'),(r'kyocera','Kyocera'),(r'garmin','Garmin'),(r'\bacer\b','Acer'),(r'tapwave','Tapwave'),(r'hewlett|\bHP\b','HP'),(r'google','Google'),(r'huawei','Huawei'),(r'\bZTE\b','ZTE'),(r'asus','Asus'),(r'dell\b','Dell'),(r'pantech','Pantech'),(r'sharp','Sharp')]
def brand_of(title,ib,hint):
    for b in BRANDS:
        if title.startswith(b+' ') or title==b: return {'HP':'HP','Hewlett-Packard':'HP'}.get(b,b)
    m=' '.join(ib.get(k,'') for k in ('Brand','Manufacturer','Developer','Produced by'))
    for rx,b in MANU:
        if re.search(rx,m,re.I): return b
    return hint
NOKIA_T=r'\b(?:RM|RA|RH|RX|RD|RV|NHM|NPL|NSM|NHL|NAM|NSE|NHE|NKM|NME|TME|NSB|NHP|NPM|NPE|NPW|NEM|NSW|NHB|NHX|NUW|NBM|NMM|NSD|NCD|NPC|NHK|NHJ|NAM|NSG)-\d{1,4}\b'
SAM=r'\b(?:GT|SGH|SCH|SPH|SM|SHV|SHW|SHV|SGH|SC|SHW|YP|EK)-[A-Z]{0,2}\d{2,5}[A-Z0-9]*\b'
def clean_name(t):
    t=re.sub(r'\s*\((?:mobile phone|cell ?phone|smartphone|phone|device|handset|PDA|tablet(?: computer)?|telephone|Motorola|Nokia|Samsung|LG|BlackBerry|HTC|Palm|Sony Ericsson)\)\s*$','',t,flags=re.I)
    return t.strip()
def model_code(name,brand,text):
    m=re.search(SAM,text+' ; '+name) if brand=='Samsung' else None
    if m: return m.group(0)
    if brand not in ('Nokia','Samsung','LG','Sony Ericsson','Motorola','BlackBerry','Siemens'): return ''
    if brand=='LG':
        m=re.search(r'\bLG-?\s?([A-Z]{1,3}\d{3,4}[A-Z]?)\b',name+' ; '+text)
        if m: return m.group(1)
    rest=name[len(brand):].strip() if name.startswith(brand) else name
    toks=rest.split()
    for i,t in enumerate(toks):
        if re.search(r'\d',t) and not re.fullmatch(r'\(\d{4}\)|\(?\d+(?:st|nd|rd|th)\)?|\(.*',t) and (re.search(r'[A-Za-z]',t) or re.fullmatch(r'\d{3,5}',t)):
            if i>0 and toks[i-1] in ('Lumia','Asha','Treo','Centro','Pre','Pixi','Zire','Tungsten','Optimus') : return toks[i-1]+' '+t
            t=re.split(r'[/(]',t.strip('()'))[0] or t.strip('()')
            if brand=='Nokia' and i+1<len(toks) and toks[i+1].lower() in ('mini','classic','slide','fold','twist','scroll','supernova','navigator','xpressmusic','music','sirocco','prism','scrolling','active'): t+=' '+toks[i+1]
            return t
    return ''
DEVLAB={'Display','Dimensions','Weight','CPU','Battery','Form factor','Compatible networks','Memory','Storage','Rear camera','Camera','System-on-chip','Power','Data inputs','Input','Connectivity','Removable storage','Media'}
def kind(title,ib,txt,brand=''):
    t=(ib.get('Type','')+' '+ib.get('Form factor','')+' '+title).lower()
    if re.search(r'virtual reality|headset|earbuds|speaker|charger|dock\b|keyboard|stylus',t): return None
    if re.search(r'smart ?watch|\bwatch\b|\bgear (?:s|2|fit|live)|gear fit',t): return 'Smartwatch'
    if re.search(r'galaxy camera|\bcamera\b(?!.*phone)',t) and not re.search(r'phone',t): return 'Fotocamera'
    if re.search(r'tablet|\btab\b|tabpro|playbook|xoom|\bpad\b|slate pc|galaxy note (?:pro|8|10|12)\b',t): return 'Tablet'
    if re.search(r'galaxy player|media player|mp3',t) and not re.search(r'phone',t): return 'Lettore musicale'
    if re.search(r'laptop|notebook|netbook|mobile companion',t): return None
    phone=bool(ib.get('Compatible networks')) or re.search(r'phone|gsm|cdma|umts|\blte\b|treo|centro|blackberry',t+' '+ib.get('Connectivity','').lower())
    if brand in ('Nokia','Samsung','Motorola','LG','Sony Ericsson','Microsoft'): phone=True
    if not phone and re.search(r'personal digital assistant|\bpda\b|handheld|organi[sz]er|palm os|zire|tungsten|palm (?:[ivx]+|m\d+)\b|visor|clié|clie',t+' '+txt.lower()): return 'Palmare'
    return 'Smartphone'
def spec_list(ib):
    S=[];g=lambda *ks:next((ib[k] for k in ks if ib.get(k)),'')
    for lab,ks,f in (('Forma',('Form factor',),N.forma),('Reti',('Compatible networks','Networks'),lambda s:N.it(s)),('Fotocamera',('Rear camera','Camera','Primary camera'),lambda s:N.it(s)),('Fotocamera frontale',('Front camera','Secondary camera'),lambda s:N.it(s)),
                     ('Schermo esterno',('External display','Secondary display'),lambda s:N.it(s)),('Input',('Data inputs','Input'),N.it),
                     ('Audio',('Sound',),lambda s:N.it(s)),('SIM',('SIM',),N.it),('Resistenza all\'acqua',('Water resistance',),N.it),('Unità vendute',('Units sold',),lambda s:N.it(s)),
                     ('Nome in codice',('Codename',),lambda s:s),('Noto anche come',('Also known as',),lambda s:s),('Predecessore',('Predecessor',),lambda s:N.clean(N.first(s))),('Successore',('Successor',),lambda s:N.clean(N.first(s))),('Prodotto in',('Made in',),lambda s:re.sub(r'\[.*?\]','',s)),('Altro',('Other',),lambda s:N.it(s)[:200])):
        v=g(*ks)
        if v:
            v=N.cut(f(v),200)
            if v: S.append([lab,v])
    return S
KVMAP=[('CPU',r'processor|cpu'),('Memory',r'memory|ram'),('Display',r'display|screen'),('Battery',r'battery|power'),('Operating system',r'operating system|^os$|software'),
       ('Dimensions',r'dimensions|size'),('Weight',r'weight'),('Connectivity',r'wireless|connectivity|ports?|interfaces?|expansion'),('Camera',r'camera')]
def specs_fallback(h,ib,title):
    """pagine senza scheda riassuntiva (molti palmari): specifiche da tabelle a due colonne o da elenchi «Voce: valore»"""
    ld=ibox.lead(h)[:400];s1=re.split(r'(?<=[a-z0-9)])\. ',ld)[0]
    if not re.search(r'(?i)\b(?:is|was)\b.*\b(personal digital assistant|PDA|handheld|smartphone|mobile phone|cell(?:ular)? phone|feature phone)s?\b',s1): return None
    if re.search(r'(?i)\b(company|corporation|subsidiary|businessman|businesswoman|engineer|entrepreneur|executive|founder|slot|processor|chip|service|modification|connector|operating system|line of|series of|family of|brand)\b',s1): return None
    if re.search(r'(?i)^(?:list|lists|history|comparison)\b|operating system|software|\bplatform$',title): return None
    kv=[]
    for t in tables.tables(h):
        for r in t['rows']:
            v=[x[0] for x in r.values()]
            if len(v)>=2 and 1<len(v[0])<30: kv.append((v[0],v[1]))
    for li in re.findall(r'<li(?:\s[^>]*)?>(.*?)</li>',h.split('id="mw-content-text"',1)[-1],re.S):
        t=ibox.text(li);m=re.match(r'^([A-Z][\w /&-]{1,28}?)\s*:\s*(.{2,})$',t)
        if m: kv.append((m.group(1),m.group(2)))
    out=dict(ib)
    for k,v in kv:
        for canon,rx in KVMAP:
            if canon not in out and re.search('(?i)'+rx,k): out[canon]=v[:300];break
    if re.search(r'(?i)personal digital assistant|\bPDA\b|handheld',ld): out['_pda']=1
    return out if len(DEVLAB&set(out))>=2 or re.search(r'(?i)personal digital assistant|\bPDA\b|handheld',ld) else None
def from_article(title,hint):
    h=wk.get('en',wk.q(title))
    if not h: return None
    ib=ibox.infobox(h)
    if not ib or len(DEVLAB&set(ib))<3:
        ib=specs_fallback(h,ib or {},title)
        if not ib: return None
    pda=ib.get('_pda')
    if not pda and re.search(r'(?i)series(?: \(.*\))?$|^nokia lumia$|\bfamily$|\(service\)|operating system|software|\bline(?:up)?$|products$',title): return None
    name=clean_name(title);brand=brand_of(name,ib,hint)
    if brand and not name.lower().startswith(brand.lower()) and brand not in ('Palm',) : pass
    g=lambda *ks:next((ib[k] for k in ks if ib.get(k)),'')
    rel=g('First released','Released','Release date','Release','Introduced','Availability by region','Initial release','Lifespan','Launch date')
    y,mo=N.date(rel)
    if y is None:
        y,mo=N.date(ibox.lead(h)[:300])
    dy,dmo=N.date(g('Discontinued','Final release'))
    tip=kind(title,ib,ibox.lead(h)[:400],brand or '')
    if not tip: return None
    alltxt=' ; '.join(ib.get(k,'') for k in ('Model','Model number','Also known as','Codename','Other'))
    tdes=re.findall(NOKIA_T,alltxt+' ; '+title)
    codes_txt=' ; '.join(v for k,v in ib.items() if not k.startswith('_') and k not in ('Predecessor','Successor','Related','Sibling','Compatible networks','Networks'))
    _sc=collections.Counter(re.findall(SAM,codes_txt));sam=sorted(_sc,key=lambda c:(not re.fullmatch(r'[A-Z]+-[A-Z]?\d{3,4}',c),-_sc[c],list(_sc).index(c))) if brand=='Samsung' else []
    mcodes=[c for c in dict.fromkeys(re.findall(r'(?<![\w-])(?:LG-)?([A-Z]{1,4}-?\d{3,5}[A-Za-z]{0,3})\b',ib.get('Model','')+' ; '+ib.get('Model number',''))) if not re.fullmatch(NOKIA_T,c)]
    o,mx=N.os_split(g('Operating system','OS'))
    soc=N.first(g('System-on-chip','SoC','Chipset'));cpu=N.first(g('CPU','Processor'))
    cpu_s=', '.join(x for x in (N.clean(re.sub(r'\s*\([^)]*(?:variant|GT-|SM-|model)[^)]*\)','',soc)),N.clean(re.sub(r'\s*\([^)]*(?:variant|GT-|SM-|model)[^)]*\)','',cpu))) if x)
    mem=g('Memory','RAM');st=g('Storage','Internal storage');rs=g('Removable storage','Media','Memory card')
    ram=N.it(N.first(re.sub(r'\b(?:RAM|SDRAM|LPDDR\d?|DDR\d?)\b','',mem))) if mem else ''
    stor=N.it(N.first(st)) if st else ''
    if rs and not re.search(r'(?i)^no\b|none|file system',rs):
        x=N.it(N.first(rs));stor=(stor+', ' if stor else '')+('espandibile '+x if x.lower().startswith('fino a') else 'espandibile con '+x)
    disp=N.it(N.first(g('Display','Screen'))) if g('Display','Screen') else ''
    batt=N.cut(N.it(g('Battery','Power')),180) if g('Battery','Power') else ''
    if re.fullmatch(r'(?i)\s*(battery|batteria)?\s*',batt or ''): batt=''
    net=N.nets(g('Compatible networks','Networks')+' ; '+g('Connectivity'));cn=N.conn(g('Connectivity'))
    r={'nome':name,'marca':brand,'tipologia':tip,'linea':re.sub(r'^(?:'+re.escape(brand or '-')+r')\s+','',N.first(g('Series','Family')))[:60] if g('Series','Family') else '',
       'anno':y if y else '','intro':N.itdate(y,mo) if mo else '','discontinued':N.itdate(dy,dmo) if dy else '',
       'modello':(next((c for c in sam if c.startswith('GT-')),sam[0]) if sam else '') or model_code(name,brand or '',alltxt) or (mcodes[0] if mcodes else ''),'identifier':', '.join(dict.fromkeys(tdes))[:60],
       'cpu':N.cut(N.comma(cpu_s),160),'ram':ram[:80],'storage':N.cut(stor,160),'gpu':N.clean(N.first(g('GPU','Graphics')))[:100],'display':N.cut(disp,200),'os_orig':o[:100],'os_max':mx[:100] if mx and mx!=o else '',
       'connettivita':N.cut(', '.join(x for x in (net,cn) if x),240),'batteria':batt,'dimensioni':N.mm(g('Dimensions')),'peso':N.grams(g('Weight','Mass')),
       'sp':spec_list(ib),'img':re.sub(r'^https://(?:upload|thumb)\.wikimedia\.org/wikipedia/','',ib.get('_img','')) if not re.search(r'(?i)logo|flag|icon|\.svg',ib.get('_img','')) else '','src':title}
    r['linea']=re.sub(r'(?i)^(?:nokia )?(\d)000 series$',r'Serie \g<1>000',r['linea']);r['linea']=re.sub(r'(?i)^(.+?)\s+series$',r'Serie \1',r['linea'])
    al=sam+mcodes+[x for x in re.findall(SAM,alltxt)]+re.findall(r'\bLG-[A-Z]{1,3}\d{3,4}[A-Z]?\b',alltxt)+tdes
    if ib.get('Also known as'): al+= [x.strip() for x in ib['Also known as'].split(';')]
    r['alias']=' ; '.join(dict.fromkeys(a for a in al if a and a!=name))[:400]
    return {k:v for k,v in r.items() if v not in ('',None,[])}
KEYN=lambda s:re.sub(r'[^a-z0-9]+','',s.lower())
def from_row(rw):
    row=rw['row'];b=rw['brand'];g=lambda *ks:next((row[k] for k in ks if row.get(k)),'')
    nm=g('Phone model','Model','Market ; name','Name')
    if not nm: return None
    nm=re.sub(r'\s+',' ',nm).strip()
    if b=='HTC' and row.get('Market ; name'): nm=row['Market ; name']
    fam=row.get('Family','').strip(' "“”') if b=='BlackBerry' else ''
    if fam and re.fullmatch(r'[A-Z][A-Za-z]+(?: [A-Z][A-Za-z]+)?',fam) and fam.lower() not in nm.lower() and re.match(r'\d{3,4}',nm) and not re.match(r'\d{2,4}X',fam): nm=fam+' '+nm
    if not nm.lower().startswith(b.lower()) and not re.match(r'(?i)mobira|droid|treo',nm): nm=b+' '+nm
    y,mo=N.date(g('Released','Release date','Release','Year'))
    if not y: return None
    link=next((ls[0] for k,ls in rw['links'].items() if k in ('Phone model','Model','Market ; name','Code ; name') and ls),'')
    plat=g('Platform');chip=g('Chipset, HW platform','Chipset')
    r={'nome':nm,'marca':b,'tipologia':'Smartphone','anno':y,'intro':N.itdate(y,mo) if mo else '','display':N.it(g('Screen type','Screen','Display'))[:160],
       'connettivita':N.nets(g('Technology','Network','Networks')) or N.it(g('Technology','Network'))[:120],'os_orig':N.it(re.sub(r'\bS40\b','Series 40',re.sub(r'\bS60\b','S60',plat)) or (('Android '+g('Android ; version')) if g('Android ; version') else g('OS')))[:80],
       'cpu':N.it(g('SoC','CPU'))[:120],'peso':N.grams(g('Weight')),'batteria':(g('Battery ; (mAh)')+' mAh') if re.match(r'^\d+$',g('Battery ; (mAh)')) else '',
       'linea':fam,'modello':model_code(nm,b,g('Code ; name')),
       'sp':[x for x in (['Forma',N.forma(g('Form factor'))],['Fotocamera',N.it(g('Camera'))[:120]],['Piattaforma',chip[:100]],['Note',N.it(g('Notes'))[:160]]) if x[1] and x[1].lower() not in ('none','?','unknown','nessuno','sconosciuto')],
       'src':link or rw['page']}
    if g('Status')=='' : pass
    return {k:v for k,v in r.items() if v not in ('',None,[]) and str(v).lower() not in ('unknown','?','sconosciuto')}
def main():
    recs={};bylink={}
    for t,hint in TITLES.items():
        try: r=from_article(t,hint)
        except Exception as e: print('ERR',t,e);continue
        if not r: continue
        k=KEYN(r['nome'])
        if k in recs and len(json.dumps(recs[k]))>=len(json.dumps(r)): continue
        recs[k]=r;bylink[t]=k
    na=len(recs);added=filled=0
    for rw in ROWS:
        r=from_row(rw)
        if not r: continue
        k=bylink.get(r['src']) or KEYN(r['nome'])
        if k in recs:
            for f,v in r.items():
                if f in ('src','sp','tipologia'): continue
                if not recs[k].get(f): recs[k][f]=v;filled+=1
            sp={s[0] for s in recs[k].get('sp',[])}
            for s in r.get('sp',[]):
                if s[0] not in sp: recs[k].setdefault('sp',[]).append(s)
        else:
            if r['src']==rw['page']: r['src']=rw['page']+'#'
            recs[k]=r;added+=1
    out=[r for r in recs.values() if not r.get('anno') or int(r['anno'])<=MAXY]
    out.sort(key=lambda r:(r.get('marca',''),r['nome']))
    print('articoli',na,'righe aggiunte',added,'campi completati',filled,'totale ≤%d'%MAXY,len(out))
    print(collections.Counter(r.get('marca') for r in out).most_common(25))
    print(collections.Counter(r.get('tipologia') for r in out))
    json.dump(out,open(os.path.join(BASE,'..','..','telefoni.json'),'w'),ensure_ascii=False,separators=(',',':'))
    return out
if __name__=='__main__' and len(sys.argv)==1: main()

# ---- elenchi puntati (Samsung su Wikipedia tedesca, LG su quella inglese): nome, sigla, forma; senza anno ----
LI_SRC=[('Samsung','de','Liste_der_Samsung-Mobiltelefone'),('LG','en','List_of_LG_mobile_phones')]
FORMA_DE={'slider':'a scorrimento (slider)','klapp':'a conchiglia (flip)','klapphandy':'a conchiglia (flip)','bar':'a barra (candybar)','barren':'a barra (candybar)','dreh':'a rotazione (swivel)','touch':'touch (slate)','qwertz':'con tastiera QWERTY','qwerty':'con tastiera QWERTY'}
POST=re.compile(r'\b(?:Galaxy (?:S(?:[89]|1\d|2\d)\b|Note ?(?:[89]|1\d|20)\b|A[0-9]{2}s?\b|M\d{2}\b|Z |Fold|Flip|J[468]\b|XCover ?[4-9]|Tab S[4-9]|Tab A ?\(?20(?:1[7-9]|2\d))|SM-[ANGMFT]\d{3}[A-Z]?\b(?<=SM-[AMF]\d{3})|G[6-9]|V[3-9]\d|V[2-9]0|Q\d{1,2}|Stylo [3-9]|Velvet|Wing|ThinQ|K\d{2,3}\s*\(20(?:1[7-9]|2\d)\)|20(?:1[7-9]|2\d))\b',re.I)
def from_lists():
    out=[]
    for brand,lang,page in LI_SRC:
        h=wk.get(lang,wk.q(page))
        if not h: continue
        b=h.split('id="mw-content-text"',1)[-1]
        b=b.split('id="Weblinks"')[0].split('id="Einzelnachweise"')[0].split('id="References"')[0].split('id="See_also"')[0]
        sec=''
        for lv,hd,li in re.findall(r'<h([2-4])[^>]*>(.*?)</h\1>|<li[^>]*>(.*?)</li>',b,re.S):
            if hd: sec=ibox.text(hd);continue
            t=ibox.text(li)
            if not t or len(t)>90 or t.startswith(('↑','^')) or 'abbreviation' in sec.lower(): continue
            t=re.sub(r'\b(GT|SGH|SCH|SPH|SM)-([a-z])(?=\d)',lambda m:m.group(1)+'-'+m.group(2).upper(),t)
            for part in re.split(r'(?<=\S)\s+(?=Samsung |LG )',t):
                part=part.strip()
                if not re.search(r'\d',part) or POST.search(part) or re.search(r'(?i)navbox|edit|abkürzung',part): continue
                if brand=='Samsung' and not part.lower().startswith(('samsung','ntt')): part='Samsung '+part
                if brand=='LG' and not part.startswith('LG'): part='LG '+part
                part=re.sub(r'\b(SGH|SCH|SPH|GT|SM|SHW|SHV)\s+([A-Z]?\d)',r'\1-\2',part)
                fm='';nick=''
                for p in re.findall(r'\(([^)]*)\)',part):
                    k=p.lower().strip()
                    hit=next((v for kk,v in FORMA_DE.items() if kk in k),'')
                    if hit: fm=fm or hit
                    elif not re.search(r'(?i)dual|handy|geöffnet|sim|\b(?:auch|nur|mit|ohne|für|bzw|version|variante|baugleich)\b',k): nick=nick or p.strip()
                name=re.sub(r'\s*\((?:[^)]*)\)','',part).strip()
                name=re.sub(r'\s+(?:Slider|Bar|Klapp|Dual-SIM.*|DuoS.*)$','',name).strip()
                name=re.sub(r',\s+[a-zäöü].*$','',name);name=re.sub(r'^(Samsung |LG )?(.+?) \2$',r'\1\2',name)
                name=re.sub(r'\s+(?:[–-]\s|(?:mit|ohne|auch|Auch|für|und|nur|bzw\.?|als|sowie|Version|Variante|baugleich|identisch)\b).*$','',name).strip()
                m=re.search(r'(?:SGH|SCH|SPH|GT|SM|SHW|SHV)-[A-Z]?\d{2,5}[A-Za-z0-9]*|\b[A-Z]{1,3}\d{3,4}[A-Za-z]{0,2}\b',name)
                r={'nome':name+(f' ({nick})' if nick else ''),'marca':brand,'tipologia':'Smartphone','modello':m.group(0) if m else '',
                   'linea':re.sub(r'(?i)^(\w+)[- ]serie\b.*$',r'Serie \1',re.sub(r'(?i)^(\w+) series$',r'Serie \1',sec))[:40] if sec and not re.search(r'(?i)market|models|modelle|mobiltelefone|cdma|other|new cell|^lg series',sec) else '',
                   'alias':(brand+' '+nick) if nick else '','sp':[['Forma',fm]] if fm else [],'src':(lang+':' if lang!='en' else '')+page.replace('_',' ')+'#','_lang':lang}
                out.append({k:v for k,v in r.items() if v not in ('',[],None)})
    return out
def fixname(n):
    """toglie dai nomi i commenti degli elenchi («– Developed in China», «(Linux based …)», «(Outdoor-Smartphone)», «mit Radio»)"""
    n=re.split(r'\s+;\s*|,\s*;',n)[0]
    n=re.sub(r'\s+[–—]\s.*$|\s+-\s+[A-Z][a-z].*$','',n)
    n=re.sub(r'\s*\(([^)]*)\)',lambda m:m.group(0) if re.search(r'(?i)\b(?:\d+(?:st|nd|rd|th)|first|second|third|fourth|fifth) gen|\boriginal\b|^\d{4}$|^20\d\d\b',m.group(1)) else '' if re.search(r'\b[a-zäöü]{3,}',m.group(1)) or re.search(r'(?i)smartphone|smartlet|rückseite|outdoor|first|linux|europe|america|china|version',m.group(1)) else m.group(0),n)
    n=re.sub(r'\s+(?:LTE-Internet|Gehäuse|Android \d|nach|mit|ohne|auch|für|bzw)\b.*$','',n)
    n=re.sub(r',\s+(?:[a-zäöü]|\d+K-).*$','',n)
    return re.sub(r'\s+',' ',n).strip(' ,;')
def main2():
    out=main();have={}
    for r in out:
        for c in [r.get('modello',''),r.get('identifier','')]+str(r.get('alias','')).split(' ; '):
            c=re.sub(r'[^A-Z0-9]','',c.upper())
            if len(c)>=4: have.setdefault(c,r)
        have.setdefault(KEYN(r['nome']),r)
    add=0;merged=0;seen=set()
    for r in from_lists():
        code=re.sub(r'[^A-Z0-9]','',r.get('modello','').upper());nick=KEYN(r.get('alias',''))
        nk=re.sub(r'^\w+\s+','',r.get('alias',''))
        if not code and re.fullmatch(r'[A-Z]{1,4}-?\d{3,5}[A-Za-z]{0,3}',nk): code=re.sub(r'[^A-Z0-9]','',nk.upper())
        base=re.sub(r'\s*\([^)]*\)$','',r['nome'])
        tgt=(have.get(code) if len(code)>=4 else None) or (have.get(nick) if nick else None) or have.get(KEYN(r['nome'])) or have.get(KEYN(base))
        if tgt:
            al=[x for x in [r['nome'],r.get('modello','')] if x and x not in str(tgt.get('alias',''))]
            if al: tgt['alias']=' ; '.join([x for x in [tgt.get('alias','')]+al if x])[:240]
            if not tgt.get('modello') and r.get('modello'): tgt['modello']=r['modello']
            merged+=1;continue
        k=KEYN(r['nome'])
        if k in seen: continue
        seen.add(k);r.pop('_lang',None);out.append(r);add+=1
        if len(code)>=4: have[code]=r
    best={}
    for r in out:
        k=KEYN(r['src']) if not r['src'].endswith('#') else id(r)
        if k in best:
            a,b=sorted([best[k],r],key=lambda x:-len(json.dumps(x)))
            al=[x for x in [b['nome'],b.get('modello','')] if x and x.lower()!=a['nome'].lower() and x not in str(a.get('alias',''))]
            if al: a['alias']=' ; '.join(x for x in [a.get('alias','')]+al if x)[:400]
            best[k]=a
        else: best[k]=r
    out=list(best.values())
    art={r['nome'].lower() for r in out if not r['src'].endswith('#')}
    out=[r for r in out if not (r['src'].endswith('#') and r['nome']!=fixname(r['nome']) and fixname(r['nome']).lower() in art)]
    cand=[fixname(r['nome']) for r in out];cnt=collections.Counter(x.lower() for x in cand)
    for r,n in zip(out,cand):
        n0=r['nome']
        if n!=n0 and cnt[n.lower()]==1:
            r['nome']=n
            if KEYN(n0)!=KEYN(n) and n0 not in str(r.get('alias','')) and len(n0)<=60: r['alias']=' ; '.join(x for x in [r.get('alias',''),n0] if x)[:400]
    out.sort(key=lambda r:(r.get('marca',''),r['nome']))
    print('elenchi puntati: aggiunti',add,'uniti',merged,'totale',len(out))
    print(collections.Counter(r.get('marca') for r in out).most_common(25))
    json.dump(out,open(os.path.join(BASE,'..','..','telefoni.json'),'w'),ensure_ascii=False,separators=(',',':'))
if __name__=='__main__' and len(sys.argv)>1 and sys.argv[1]=='all': main2()
