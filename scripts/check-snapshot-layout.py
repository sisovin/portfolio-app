"""Diagnostic static layout check. Requires Python Playwright + Chromium. Not live app acceptance."""
import argparse, json, os
from pathlib import Path
from playwright.sync_api import sync_playwright
p=argparse.ArgumentParser();p.add_argument('snapshots',type=Path);p.add_argument('evidence',type=Path);a=p.parse_args();a.evidence.mkdir(parents=True,exist_ok=True)
files=sorted(a.snapshots.glob("*.html"))
if len(files)!=19 or not (a.snapshots/"style.css").is_file():
    raise SystemExit(f"Expected exactly 19 diagnostic pages and compiled CSS; found {len(files)} pages")
results=[]
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or None,args=['--no-sandbox'])
    for width in (320,390,768,1024,1440):
        page=browser.new_page(viewport={'width':width,'height':900},reduced_motion='reduce',device_scale_factor=1)
        for file in files:
            page.set_content(file.read_text(encoding='utf-8').replace('<link rel="stylesheet" href="style.css">','<style>'+ (a.snapshots/'style.css').read_text(encoding='utf-8')+'</style>'),wait_until='load');page.locator('h1').wait_for()
            stats=page.evaluate('''() => ({width:document.documentElement.clientWidth, scrollWidth:document.documentElement.scrollWidth, desktopNav:getComputedStyle(document.querySelector('nav[aria-label="Main navigation"]')).display !== 'none', mobileButton:getComputedStyle(document.querySelector('button[aria-label="Open menu"]')).display !== 'none', h1:document.querySelector('h1').innerText, dashboardColumns:(()=>{const sidebar=document.querySelector('aside.card');return sidebar?getComputedStyle(sidebar.parentElement).gridTemplateColumns.split(' ').length:null})(), bodyBg:getComputedStyle(document.body).backgroundColor, bad:[...document.querySelectorAll('header *, main *, footer *')].filter(e=>{const r=e.getBoundingClientRect();return r.width && r.right>innerWidth+1 && !e.closest('.overflow-x-auto,.overflow-hidden')}).slice(0,5).map(e=>String(e.className))})''')
            ok=stats['scrollWidth']<=width+1 and stats['desktopNav']==(width>=1024) and stats['mobileButton']==(width<1024) and not stats['bad'] and (stats['dashboardColumns'] is None or stats['dashboardColumns']==(2 if width>=1024 else 1))
            results.append({'page':file.stem,'viewport':width,'pass':ok,**stats})
            if file.stem in ('home','admin-dashboard','projects','contact','admin-editor','admin-media','admin-home','admin-history') and width in (390,1440):page.screenshot(path=str(a.evidence/f'{file.stem}-{width}.png'),full_page=False)
        page.close()
    print('Chromium',browser.version);browser.close()
(a.evidence/'snapshot-layout.json').write_text(json.dumps(results,indent=2),encoding='utf-8')
failed=[x for x in results if not x['pass']];print(f'{len(results)-len(failed)}/{len(results)} static source layout checks passed');print(json.dumps(failed,indent=2));raise SystemExit(bool(failed))
