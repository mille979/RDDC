import sys,re,os,html,json,urllib.parse
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import wk
def page(cat,lang='en'):
    """sottocategorie e pagine di una categoria, seguendo «pagina successiva» con /wiki/…?pagefrom= (non /w/)"""
    subs,pages=set(),[];path=wk.q('Category:'+cat);seen=set()
    while path and path not in seen:
        seen.add(path);h=wk.get(lang,path)
        if 'id="mw-subcategories"' in h:
            s=h.split('id="mw-subcategories"',1)[1].split('id="mw-pages"')[0].split('id="mw-category-media"')[0]
            subs|=set(urllib.parse.unquote(x) for x in re.findall(r'href="/wiki/Category:([^"#?]+)"',s))
        nxt=None
        if 'id="mw-pages"' in h:
            s=h.split('id="mw-pages"',1)[1]
            s=s.split('<div class="printfooter"')[0].split('id="catlinks"')[0]
            for t in re.findall(r'<li[^>]*><a href="/wiki/([^"#?]+)"[^>]*title="([^"]+)"',s):
                pages.append(html.unescape(t[1]))
            m=re.search(r'href="/w/index\.php\?title=Category:[^"&]+&amp;pagefrom=([^"#]+?)(?:#mw-pages)?"[^>]*>next page',s)
            if m: nxt=wk.q('Category:'+cat)+'?pagefrom='+html.unescape(m.group(1)).split('#')[0]
        path=nxt
    return sorted(subs),pages
def crawl(root,skip=re.compile(r'$^'),depth=3,lang='en'):
    out={};todo=[(root,0)];done=set()
    while todo:
        c,d=todo.pop(0)
        if c in done: continue
        done.add(c);subs,pages=page(c,lang)
        for p in pages: out.setdefault(p,c)
        if d<depth:
            for s in subs:
                if not skip.search(s): todo.append((s,d+1))
    return out,sorted(done)
if __name__=='__main__':
    root=sys.argv[1];depth=int(sys.argv[2]) if len(sys.argv)>2 else 0
    subs,pages=page(root)
    print(root,'pagine',len(pages),'sotto',len(subs));print(' SUB:',subs[:60]);print(' P:',pages[:25])
