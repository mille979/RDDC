"""dalle schede di Wikipedia (inglese) ai campi di RDDC, in italiano"""
import re
MESI={'january':'gennaio','february':'febbraio','march':'marzo','april':'aprile','may':'maggio','june':'giugno','july':'luglio','august':'agosto','september':'settembre','october':'ottobre','november':'novembre','december':'dicembre'}
MN=list(MESI.values())
MRE='|'.join(MESI)
def date(s):
    """→ (anno, mese 1-12 o 0) dalla prima data trovata"""
    if not s: return (None,0)
    s=str(s)
    m=re.search(r'\((\d{4})-(\d{2})(?:-\d{2})?\)',s)
    if m: return (int(m.group(1)),int(m.group(2)))
    m=re.search(r'\b(\d{4})-(\d{2})-\d{2}\b',s)
    if m: return (int(m.group(1)),int(m.group(2)))
    m=re.search(rf'\b({MRE})\w*\.?\s+(?:\d{{1,2}}(?:st|nd|rd|th)?,?\s+)?(\d{{4}})\b',s,re.I)
    m2=re.search(rf'\b\d{{1,2}}\s+({MRE})\w*\s+(\d{{4}})\b',s,re.I)
    y=re.search(r'\b(19[4-9]\d|20[0-3]\d)\b',s)
    cand=[x for x in (m,m2) if x]
    if cand:
        x=min(cand,key=lambda z:z.start())
        if not y or x.start()<=y.start()+12:
            mon=[k for k in MESI if k.startswith(x.group(1).lower()[:3])]
            return (int(x.group(2)),list(MESI).index(mon[0])+1 if mon else 0)
    if y: return (int(y.group(1)),0)
    return (None,0)
def itdate(y,mo): return (MN[mo-1]+' ' if mo else '')+str(y) if y else ''
def comma(s): return re.sub(r'(?<![\d.])(\d+)\.(\d+)(?=\s*(?:mm|cm|g\b|kg|in\b|inch|″|"|GHz|MHz|MP|megapixel|mAh|Wh|W\b|V\b|oz|pollici|’’|[KMGT]B\b|kB\b|Mbit|Gbit|Mbps))',r'\1,\2',s)
def first(s): return re.split(r'\s*;\s*',s)[0] if s else ''
def clean(s):
    if not s: return ''
    s=re.sub(r'\s*\(\s*\)','',s);s=re.sub(r'\s+',' ',s);s=re.sub(r'\s*,(?:\s*,)+',',',s);s=re.sub(r',\s*;',';',s);s=re.sub(r';\s*,',';',s);s=s.strip(' ;,')
    return s
TR=[(r'\bat\b(?=\s+\d)','a'),(r'\bup to\b','fino a'),(r'\bexpandable\b','espandibile'),(r'\bexpandable via\b','espandibile con'),(r'\binternal\b','interna'),(r'\bexternal\b','esterna'),(r'\bwith\b','con'),(r'\bor\b','o'),(r'\band\b','e'),
    (r'\bremovable\b','rimovibile'),(r'\bnon-removable\b','non rimovibile'),(r'\bnon-user-replaceable\b','non sostituibile'),(r'\buser-replaceable\b','sostituibile'),(r'\bLi-?ion\b|\blithium[- ]ion\b','ioni di litio'),(r'\bLi-?Po(?:ly(?:mer)?)?\b|\blithium[- ]polymer\b','polimeri di litio'),
    (r'\btalk time\b','in conversazione'),(r'\bstandby\b','in standby'),(r'\bhours\b|\bhrs\b','ore'),(r'\bdays\b','giorni'),(r'\bmonochrome\b','monocromatico'),(r'\bbacklit\b','retroilluminato'),(r'\bcolou?rs\b','colori'),(r'\bcolou?r\b','a colori'),
    (r'\bcapacitive\b','capacitivo'),(r'\bresistive\b','resistivo'),(r'\btouchscreen\b','touchscreen'),(r'\bpixels?\b|\bpx\b','pixel'),(r'\bmillion\b','milioni'),(r'\blines\b','righe'),(r'\s*\bgraphic\b',''),
    (r'\bMain\b','principale'),(r'\bSecondary\b','secondario'),(r'\bExternal\b','esterno'),(r'\bInternal\b','interno'),(r'\bOuter\b','esterno'),(r'\bInner\b','interno'),(r'\bfront\b','frontale'),(r'\brear\b','posteriore'),
    (r'\bNone\b','nessuno'),(r'\bYes\b','sì'),(r'\bunknown\b','sconosciuto')]
PH=[(r'\b(?:3-axis\s+)?accelerometers?\b','accelerometro'),(r'\b(?:3-axis\s+)?gyroscopes?\b','giroscopio'),(r'\bmagnetometer\b','magnetometro'),(r'\bbarometer\b','barometro'),
    (r'\b(?:digital\s+|e-?)compass\b','bussola digitale'),(r'\bcompass\b','bussola'),(r'\bproximity sensor\b','sensore di prossimità'),(r'\bambient light sensor\b','sensore di luce ambientale'),(r'\blight sensor\b','sensore di luce'),
    (r'\bfingerprint (?:sensor|reader|scanner)\b','lettore di impronte digitali'),(r'\biris scanner\b',"scanner dell'iride"),(r'\b(?:dual|two) microphones?\b','doppio microfono'),(r'\bmicrophones?\b','microfono'),
    (r'\bmulti-?touch\b','multi-touch'),(r'\btouch ?screen display\b','touchscreen'),(r'\btouch screen\b','touchscreen'),(r'\b(?:full\s+)?QWERTY keyboard\b','tastiera QWERTY'),(r'\b(?:virtual|on-screen) keyboard\b','tastiera virtuale'),
    (r'\balphanumeric keypad\b','tastierino alfanumerico'),(r'\bnumeric keypad\b','tastierino numerico'),(r'\bkeypad\b','tastierino'),(r'\bkeyboard\b','tastiera'),
    (r'\bvideo recording\b','registrazione video'),(r'\brecording\b','registrazione'),(r'\bdual[- ]LED flash\b','doppio flash LED'),(r'\bLED flash\b','flash LED'),
    (r'\boptical image stabili[sz]ation\b','stabilizzazione ottica'),(r'\bimage stabili[sz]ation\b',"stabilizzazione dell'immagine"),(r'\bfixed[- ]focus\b','fuoco fisso'),(r'\bback[- ]?side illumination\b','retroilluminazione BSI'),
    (r'\bCMOS sensor\b','sensore CMOS'),(r'\bsensors\b','sensori'),(r'\bsensor\b','sensore'),(r'\bstereo speakers\b','altoparlanti stereo'),(r'\bmono speaker\b','altoparlante mono'),(r'\bloudspeaker\b','altoparlante'),(r'\bspeakerphone\b','vivavoce'),(r'\bspeakers\b','altoparlanti'),(r'\bspeaker\b','altoparlante'),
    (r'\bheadphone jack\b','jack per cuffie'),(r'\baudio jack\b','jack audio'),(r'\bFM radio\b','radio FM'),(r'\bpolyphonic ringtones\b','suonerie polifoniche'),(r'\bmonophonic ringtones\b','suonerie monofoniche'),(r'\bringtones\b','suonerie'),
    (r'\bwireless charging\b','ricarica wireless'),(r'\bfast charging\b','ricarica rapida'),(r'\bfront[- ]facing\b','frontale'),(r'\brear[- ]facing\b','posteriore'),(r'\bresolution\b','risoluzione'),(r'\blens\b','obiettivo'),(r'\baperture\b','apertura'),
    (r'\buser[- ]replaceable\b','sostituibile'),(r'\brechargeable\b','ricaricabile'),(r'\balong with\b','insieme a'),(r'\bbased on\b','basato su'),(r'\bintegrated phone\b','telefono integrato'),(r'\bdiagonal\b','diagonale'),(r'\bscreen\b','schermo'),
    (r'\bflashlight\b','torcia'),(r'\binfrared\b','infrarossi'),(r'\bbuttons?\b','tasti'),(r'\bnotifications? LED\b','LED di notifica'),(r'\bwater[- ]resistant\b',"resistente all'acqua"),(r'\bstills\b','foto'),
    (r'\b(backlit\s+)?monochrome\s+(?:graphic\s+)?(LCD|STN|FSTN|display)\b',lambda m:m.group(2)+' monocromatico'+(' retroilluminato' if m.group(1) else ''))]
def cut(s,n):
    """accorcia senza spezzare le parole, meglio su «; » o «, »"""
    if not s or len(s)<=n: return s
    t=s[:n];i=max(t.rfind('; '),t.rfind(', '))
    if i>n*0.5: return t[:i].rstrip(' ;,')
    return t[:t.rfind(' ')].rstrip(' ;,')+'…'
def it(s):
    if not s: return ''
    s=re.sub(r'(?i)\bunknown\s*,\s*|,\s*unknown\b','',s)
    s=re.sub(r'^(?:List|Official)\s*[:;,]\s*|(?<=[;,])\s*List\s*[;,]','',s)
    s=re.sub(r'(\d),(\d{3})(?=\s*mAh)',r'\1\2',s);s=re.sub(r'mAH\b','mAh',s)
    if re.search(r'[MG]Hz',s): s=re.sub(r'(?<![\d.,])(\d),(\d{3})\b(?!,\d)',r'\1\2',s)
    s=re.sub(r'(?<![\d.,])\d{1,3}(?:,\d{3})+(?![\d,])(?=(\s*(?:MHz|GHz|mAh|Wh|kHz|Hz)\b)?)',lambda m:m.group(0).replace(',','' if m.group(1) else '.'),s)
    s=re.sub(r'(\d+(?:[.,]\d+)?\s*[kKM])[- ]?colou?rs?\b',r'\1 colori',s)
    s=re.sub(r'(\d)\s*px\b',r'\1 pixel',s)
    s=re.sub(r'(?i)\binternal memory\b','memoria interna',s);s=re.sub(r'(?i)\bflash memory\b','memoria flash',s);s=re.sub(r'(?i)\bmemory\b','memoria',s)
    s=re.sub(r'(?i)\s*\bbatter(?:y|ies)\b','',s)
    s=re.sub(r'(\d+)\s*[x×]\s*(\d+)\s+\d+-bit\s*\(([\d,.]+)\)\s*colou?r',lambda m:f"{m.group(1)} x {m.group(2)} pixel, {m.group(3).replace(',','.')} colori",s,flags=re.I)
    s=re.sub(r'(\d+)\s*[x×]\s*(\d+)\s+\d+-bit\s*\((\d+)M\)\s*colou?r',lambda m:f"{m.group(1)} x {m.group(2)} pixel, {m.group(3)} milioni di colori",s,flags=re.I)
    s=re.sub(r'(\d+(?:\.\d+)?)\s*[- ]?(?:megapixels?|mpx|MP)\b',lambda m:m.group(1)+' MP',s,flags=re.I)
    s=re.sub(r'(\d+(?:[.,]\d+)?)\s*[- ]?(?:inch(?:es)?|in\.?(?=[\s,;)])|″|")',lambda m:m.group(1)+' pollici',s)
    s=re.sub(r'(\d)\s*[x×]\s*(\d)',r'\1 x \2',s)
    for a,b in PH: s=re.sub(a,b,s,flags=re.I)
    for a,b in TR: s=re.sub(a,b,s,flags=re.I)
    s=re.sub(r'(\d+)[.,](\d+)\s*milioni(?: di)? colori',r'\1,\2 milioni di colori',s);s=re.sub(r'(\d)\s*milioni colori',r'\1 milioni di colori',s)
    s=re.sub(r'(\d)(MB|GB|KB|kB|MHz|GHz|mAh)\b',r'\1 \2',s)
    s=clean(comma(s))
    return '' if re.fullmatch(r'(?i)n/?a|none|no|nessuno|sconosciuto|[-–—?]',s) else s
def mm(s):
    """dimensioni in mm: «113 x 48 x 22 mm»"""
    if not s: return ''
    t=s.replace('×','x')
    m=re.search(r'(\d+(?:\.\d+)?)\s*(?:mm)?\s*(?:\(H\)|H)?\s*[x;,]\s*(\d+(?:\.\d+)?)\s*(?:mm)?\s*(?:\(W\)|W)?\s*[x;,]\s*(\d+(?:\.\d+)?)\s*mm',t)
    if m: v=m.groups()
    else:
        v=re.findall(r'(\d+(?:\.\d+)?)\s*mm\b',t)[:3]
        if len(v)<3:
            cm=re.search(r'(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)\s*cm',t)
            if cm: v=[str(round(float(x)*10,1)) for x in cm.groups()]
            else:
                inch=re.search(r'(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)\s*(?:in|inch)',t)
                if inch: v=[str(round(float(x)*25.4,1)) for x in inch.groups()]
                else: return ''
    v=[re.sub(r'\.0$','',x) for x in v]
    if any(float(x)>600 for x in v): return ''
    return ' x '.join(x.replace('.',',') for x in v)+' mm'
def grams(s):
    if not s: return ''
    m=re.search(r'(\d+(?:\.\d+)?)\s*(?:g|grams?)\b',s)
    if m: return comma(re.sub(r'\.0$','',m.group(1))+' g')
    m=re.search(r'(\d+(?:\.\d+)?)\s*kg\b',s)
    if m: return comma(m.group(1)+' kg')
    m=re.search(r'(\d+(?:\.\d+)?)\s*oz',s)
    if m: return f'{round(float(m.group(1))*28.35)} g'
    return ''
def os_split(s):
    if not s: return '',''
    o=re.search(r'(?:Original|Initial|Launch)\w*\s*:\s*([^;]+)',s,re.I)
    c=re.search(r'(?:Current|Last|Latest|Final|Upgradable to|Updatable to)\w*[^:]*:\s*([^;]+)',s,re.I)
    orig=(o.group(1) if o else first(s));orig=re.sub(r'^(?:Original|Initial|Official)\s*:\s*','',orig,flags=re.I)
    mx=c.group(1) if c else ''
    if re.search(r'unofficial',mx,re.I): mx=''
    f=lambda x:clean(re.sub(r'\s*\((?:[^)]*variant[^)]*|[^)]*model[^)]*)\)','',x).replace('"','').replace('“','').replace('”',''))
    return f(orig),f(mx)
NET=['NMT','AMPS','D-AMPS','TACS','ETACS','TDMA','CDMA','CDMA2000','EV-DO','iDEN','GSM','GPRS','EDGE','UMTS','W-CDMA','WCDMA','HSDPA','HSUPA','HSPA+','HSPA','TD-SCDMA','LTE','4G','3G','DataTAC','Mobitex','PHS','PDC']
def nets(s):
    if not s: return ''
    out=[]
    for n in NET:
        if re.search(r'(?<![A-Za-z-])'+re.escape(n)+r'(?![A-Za-z])',s) and n not in out: out.append(n)
    for a,b in (('HSPA+','HSPA'),('CDMA2000','CDMA'),('W-CDMA','WCDMA'),('D-AMPS','AMPS'),('ETACS','TACS')):
        if a in out and b in out: out.remove(b)
    if 'LTE' in out and '4G' in out: out.remove('4G')
    if 'UMTS' in out and '3G' in out: out.remove('3G')
    return ' / '.join(out)
def conn(c):
    if not c: return ''
    parts=[p for p in re.split(r'\s*;\s*',c) if p and not re.search(r'GSM|UMTS|LTE|CDMA|HSPA|EDGE|GPRS|\bMHz\b',p)]
    return cut(it(', '.join(parts)),220)
FORMA={'bar':'a barra (candybar)','candybar':'a barra (candybar)','candy bar':'a barra (candybar)','clamshell':'a conchiglia (flip)','flip':'a conchiglia (flip)','slider':'a scorrimento (slider)','slide':'a scorrimento (slider)','slate':'touch (slate)','phablet':'touch (phablet)','swivel':'a rotazione (swivel)','qwerty':'con tastiera QWERTY','brick':'mattone','car phone':'veicolare','handheld':'palmare','watch':'orologio','tablet':'tablet','convertible':'convertibile'}
def forma(s):
    if not s: return ''
    t=s.lower()
    for k,v in FORMA.items():
        if re.search(r'\b'+k+r'\b',t): return v
    v=it(first(s))
    return '' if re.fullmatch(r'(?i)(?:smart ?phone|(?:mobile|cell(?:ular)?|feature) ?phone|phone|telefono|cellulare)s?',v) else v
