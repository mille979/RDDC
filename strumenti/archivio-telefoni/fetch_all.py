import sys,os,json
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import wk
BASE=os.path.dirname(os.path.abspath(__file__))
C=json.load(open(os.path.join(BASE,'candidates.json')))
L=json.load(open(os.path.join(BASE,'listrows.json')))
titles=dict((t,v['brand']) for t,v in C.items())
for r in L:
    for k,ls in r['links'].items():
        if k not in ('Phone model','Model','Market ; name','Code ; name'): continue
        for t in ls[:1]:
            if t and not t.startswith('List of') and t not in titles: titles[t]=r['brand']
json.dump(titles,open(os.path.join(BASE,'titles.json'),'w'),ensure_ascii=False)
print('pagine da leggere',len(titles),flush=True)
for i,t in enumerate(sorted(titles)):
    try: wk.get('en',wk.q(t))
    except Exception as e: print('ERR',t,e,flush=True)
    if i%100==0: print(i,t,flush=True)
print('fine',flush=True)
