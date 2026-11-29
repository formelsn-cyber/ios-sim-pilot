# Bouton et invitation d'installation sur WebKit (iPhone) et Chromium (Android). Pages publiques seulement.
import os
from playwright.sync_api import sync_playwright
os.makedirs('shots', exist_ok=True)
BASE = 'https://yombal.sn'
with sync_playwright() as p:
    for dev in ['iPhone 15', 'iPhone SE', 'iPhone 15 Pro Max', 'Pixel 7']:
        eng = p.webkit if 'iPhone' in dev else p.chromium
        b = eng.launch(); c = b.new_context(**p.devices[dev], locale='fr-FR'); pg = c.new_page()
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:120]))
        for path in ['/', '/modeles/', '/tissus/', '/mon-compte/', '/supprimer-mon-compte/']:
            try:
                errs.clear()
                pg.goto(BASE + path + '?qa=%d' % os.getpid(), wait_until='load', timeout=60000); pg.wait_for_timeout(4500)
                popup = pg.locator('#yombal-install-popup').count()
                if popup: pg.click('#yombal-install-no')
                btn = pg.locator('#yombal-install-footer'); n = btn.count(); reopen = False; size = None
                if n:
                    btn.scroll_into_view_if_needed(); bx = btn.bounding_box(); size = '%dx%d' % (bx['width'], bx['height'])
                    pg.screenshot(path='shots/install-%s-%s.png' % (dev.replace(' ', ''), path.strip('/') or 'accueil'))
                    btn.click(); pg.wait_for_timeout(1200); reopen = pg.locator('#yombal-install-popup').count() == 1
                    if reopen: pg.click('#yombal-install-no')
                over = pg.evaluate('document.documentElement.scrollWidth - window.innerWidth')
                print('INSTALL', dev, path, 'popup=%d bouton=%d taille=%s rouvre=%s deborde=%d erreurs=%s' % (popup, n, size, reopen, over, errs[:2]))
            except Exception as e:
                print('INSTALL', dev, path, 'KO', str(e)[:200])
        b.close()
