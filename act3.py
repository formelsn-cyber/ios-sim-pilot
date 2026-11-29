# Safari du simulateur : invitation, bouton en pied de page, tentative d'ajout a l'ecran d'accueil. Pages publiques seulement.
import os, time, json
from appium import webdriver
from appium.options.ios import XCUITestOptions
o = XCUITestOptions()
o.platform_name = 'iOS'; o.udid = os.environ['UDID']; o.browser_name = 'Safari'
o.set_capability('appium:wdaLaunchTimeout', 300000)
o.set_capability('appium:newCommandTimeout', 600)
o.set_capability('appium:webviewConnectTimeout', 60000)
d = webdriver.Remote('http://127.0.0.1:4723', options=o)
os.makedirs('shots', exist_ok=True)
def snap(n): d.save_screenshot('shots/%s.png' % n); print('SNAP', n)
def web():
    d.switch_to.context([c for c in d.contexts if c.startswith('WEBVIEW')][-1])
def native(): d.switch_to.context('NATIVE_APP')
def dump(n):
    native(); open('shots/%s.xml' % n, 'w').write(d.page_source)
def tap(*words, wait=4):
    native()
    for w in words:
        els = d.find_elements('xpath', '//*[(contains(@label,"%s") or contains(@name,"%s")) and @visible="true"]' % (w, w))
        if els:
            els[-1].click(); print('TAP', w); time.sleep(wait); return True
    print('ABSENT', words); return False
def step(name, f):
    try: f()
    except Exception as e: print('ECHEC', name, str(e)[:300])
def js(code):
    web(); return d.execute_script(code)
def accueil():
    d.get('https://yombal.sn/?qa=ios'); time.sleep(20); snap('b01-accueil')
    print('ETAT', json.dumps(js("return {popup: !!document.getElementById('yombal-install-popup'), bouton: !!document.getElementById('yombal-install-footer'), deborde: document.documentElement.scrollWidth-innerWidth, ua: navigator.userAgent}")))
def pied():
    native(); [e.click() for e in d.find_elements('xpath', '//*[@name="Close" or @label="Close" or @name="Dismiss"]')][:1]; time.sleep(2)
    js("var n=document.getElementById('yombal-install-no'); if(n) n.click()"); time.sleep(2)
    js("var b=document.getElementById('yombal-install-footer'); if(b) b.scrollIntoView({block:'center'})"); time.sleep(3); snap('b02-pied')
    if not tap('Installer l’application sur mon', 'Installer l'): return
    snap('b03-aide-rouverte')
    print('ROUVERT', js("return !!document.getElementById('yombal-install-popup')"))
def partage():
    print('ARBRE', len(d.contexts))
    if not tap('Installer l’application'): return
    time.sleep(4); snap('b04-apres-installer'); dump('b04')
    tap('View More', 'Voir plus', wait=3); snap('b05-feuille')
    if not tap('Add to Home Screen', 'écran d’accueil'):
        native(); d.execute_script('mobile: swipe', {'direction': 'up'}); time.sleep(3); snap('b06-feuille-defilee'); dump('b06')
        if not tap('Add to Home Screen', 'écran d’accueil'): return
    snap('b07-ajout'); dump('b07')
    if not tap('Add', 'Ajouter', wait=8): return
    snap('b08-apres-ajout')
def icone():
    native(); d.execute_script('mobile: pressButton', {'name': 'home'}); time.sleep(4); snap('b09-ecran-accueil'); dump('b09')
    if tap('Yombal', wait=20):
        snap('b10-application')
        step('mode', lambda: print('MODE', js("return {standalone: navigator.standalone, dm: matchMedia('(display-mode: standalone)').matches}")))
def pages():
    d.activate_app('com.apple.mobilesafari'); time.sleep(5)
    for path in ['modeles', 'tissus', 'mon-compte', 'espace-partenaire-yombal']:
        web(); d.get('https://yombal.sn/%s/?qa=ios' % path); time.sleep(15); snap('b11-' + path)
        print('PAGE', path, js("return {deborde: document.documentElement.scrollWidth-innerWidth, titre: document.title}"))
for name, f in [('accueil', accueil), ('pied', pied), ('partage', partage), ('icone', icone), ('pages', pages)]:
    step(name, f)
d.quit()
