import sys,os,json,re
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import wk,tables
BASE=os.path.dirname(os.path.abspath(__file__))
SRC=[('Nokia','List_of_Nokia_products'),('Motorola','List_of_Motorola_products'),('BlackBerry','List_of_BlackBerry_products'),('Palm','List_of_Palm_OS_devices'),('Sony Ericsson','List_of_Sony_Ericsson_products'),('Samsung','List_of_Samsung_products'),('Siemens','List_of_Siemens_mobile_phones'),('HTC','List_of_HTC_phones')]
out=[]
for brand,page in SRC:
    h=wk.get('en',page)
    if not h: print(brand,page,'404');continue
    T=tables.tables(h);n=0
    for t in T:
        for r in t['rows']:
            out.append({'brand':brand,'page':page,'sec':t['sec'],'row':{k:v[0] for k,v in r.items()},'links':{k:v[1] for k,v in r.items() if v[1]}});n+=1
    print(brand,page,'tabelle',len(T),'righe',n,'| es. hdr',T[0]['hdr'] if T else '',flush=True)
json.dump(out,open(os.path.join(BASE,'listrows.json'),'w'),ensure_ascii=False)
