import sys,re,os,json
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import cat
BASE=os.path.dirname(os.path.abspath(__file__))
SKIP=re.compile(r'(?i)software|people|executive|employee|film|video_game|games|service|apps?$|applications|logo|acquisition|subsidiar|BBM|operating_systems?$|^WebOS$|^Palm_OS$|^Android_\(|Samsung_Pay|Bixby|Tizen$|Samsung_Knox|Galaxy_Store|_people|Microsoft_Lumia_software|accessor|chipsets?|processors|Exynos|Snapdragon|semiconductor|television|appliance|monitors|laptops?$|notebooks?$|computers?$|cameras?$|printers?$|Samsung_Group|Motorola_Solutions|LG_Display|LG_Chem|sponsor|sport|band|music_(groups|albums)|stores?$|retail')
ROOTS={'Nokia':['Nokia_mobile_phones'],'Samsung':['Samsung_mobile_phones'],'Motorola':['Motorola_mobile_phones'],'LG':['LG_Electronics_mobile_phones'],
 'BlackBerry':['BlackBerry_Limited_smartphones','BlackBerry'],'Palm':['Palm,_Inc.','Palm_OS_devices'],
 'Sony Ericsson':['Sony_Ericsson_mobile_phones'],'Siemens':['Siemens_mobile_phones'],'HTC':['HTC_mobile_phones']}
out={}
for brand,roots in ROOTS.items():
    n0=len(out)
    for r in roots:
        pages,cats=cat.crawl(r,SKIP,depth=3)
        for p,c in pages.items():
            if p.startswith(('Template:','Category:','File:','Portal:','List of','Lists of')): continue
            out.setdefault(p,{'brand':brand,'cat':c})
    print(brand,len(out)-n0,flush=True)
json.dump(out,open(os.path.join(BASE,'candidates.json'),'w'),ensure_ascii=False,indent=0)
print('totale',len(out))
