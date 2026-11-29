/* Yombal PWA P0 — client : enregistrement du SW, purge des caches, invite d'installation, RUM minimal. */
(function () {
  'use strict';
  var KILL = !!(window.YOMBAL_PWA && window.YOMBAL_PWA.kill);
  var LS = {
    get: function (k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { window.localStorage.setItem(k, v); } catch (e) {} }
  };
  var standalone = function () { return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true; };
  var dm = standalone() ? 'standalone' : 'browser';
  var pathClass = function () {
    var p = window.location.pathname;
    if (p === '/') return 'home';
    if (/^\/(produit|boutique|catalogue)/.test(p)) return 'catalog';
    if (/^\/(connexion|inscription|mot-de-passe)/.test(p)) return 'auth';
    if (/espace-|mon-espace|compte|commande|paiement|panier/.test(p)) return 'account';
    return 'other';
  };
  var ua = (window.navigator && window.navigator.userAgent) || '';
  var isIOS = /iPad|iPhone|iPod/.test(ua) || ((window.navigator && window.navigator.platform) === 'MacIntel' && (window.navigator.maxTouchPoints || 0) > 1);
  var rum = { m: {}, dm: dm, sw: 0, p: pathClass(), pf: isIOS ? 'ios' : (/Android/i.test(ua) ? 'android' : 'other') };
  var sent = {};
  function beacon(extra) {
    try {
      var body = JSON.stringify(Object.assign({}, rum, extra || {}));
      if (navigator.sendBeacon) navigator.sendBeacon('/yombal-pwa-rum', new Blob([body], { type: 'text/plain' }));
    } catch (e) {}
  }
  // Purge des caches côté page (le SW ne met rien d'authentifié en cache : ceinture et bretelles) + demande au SW.
  function purge() {
    try {
      if (!window.caches) return;
      caches.keys()
        .then(function (ks) { return Promise.all(ks.filter(function (k) { return k.indexOf('yombal-pwa-') === 0; }).map(function (k) { return caches.delete(k); })); })
        .then(function () { return navigator.serviceWorker && navigator.serviceWorker.getRegistration('/'); })
        .then(function (r) { if (r && r.active) r.active.postMessage({ type: 'yombal-pwa-purge' }); })
        .catch(function () {});
    } catch (e) {}
  }
  window.yombalPwaPurge = purge;

  if (KILL) {
    // Retour arrière : le SW (servi en mode « kill ») purge et, au niveau 2, se désinscrit. Ici : nettoyer l'état local.
    try { if (window.caches) caches.keys().then(function (ks) { ks.forEach(function (k) { if (k.indexOf('yombal-pwa-') === 0) caches.delete(k); }); }); } catch (e) {}
    ['yombal_pwa_uid', 'yombal_pwa_dismissed', 'yombal_pwa_visits', 'yombal_pwa_installed'].forEach(function (k) { try { window.localStorage.removeItem(k); } catch (e) {} });
    return;
  }
  if (!('serviceWorker' in navigator)) return;

  // Changement de compte ou déconnexion : purge.
  var uid = String((window.YOMBAL_USER && window.YOMBAL_USER.id) || 0);
  var prev = LS.get('yombal_pwa_uid');
  if (prev !== null && prev !== uid) purge();
  LS.set('yombal_pwa_uid', uid);
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href*="logout"]') : null;
    if (a) { purge(); LS.set('yombal_pwa_uid', '0'); }
  }, true);

  window.addEventListener('load', function () {
    navigator.serviceWorker.register('/yombal-sw.js', { scope: '/' }).then(function (reg) {
      rum.sw = navigator.serviceWorker.controller ? 1 : 0;
      if (reg.waiting) reg.waiting.postMessage({ type: 'yombal-pwa-skip' });
    }).catch(function () {});
  });

  // RUM : LCP, CLS, FCP, TTFB — aucune donnée personnelle (pas d'identifiant, pas d'URL complète).
  try {
    var nav = performance.getEntriesByType('navigation')[0];
    if (nav) rum.m.ttfb = Math.round(nav.responseStart);
    new PerformanceObserver(function (l) { var e = l.getEntries(); rum.m.lcp = Math.round(e[e.length - 1].startTime); }).observe({ type: 'largest-contentful-paint', buffered: true });
    var cls = 0;
    new PerformanceObserver(function (l) { l.getEntries().forEach(function (e) { if (!e.hadRecentInput) cls += e.value; }); rum.m.cls = Math.round(cls * 1000) / 1000; }).observe({ type: 'layout-shift', buffered: true });
    new PerformanceObserver(function (l) { l.getEntries().forEach(function (e) { if (e.name === 'first-contentful-paint') rum.m.fcp = Math.round(e.startTime); }); }).observe({ type: 'paint', buffered: true });
  } catch (e) {}
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden' && !sent.page && rum.m.lcp) { sent.page = 1; beacon({ ev: 'page' }); }
  });

  // Application déjà installée (WebAPK « Yombal » ou APK TWA) : ne jamais reproposer l'installation (YM-INSTALL1).
  // Chrome sait masquer son invite pour la WebAPK de même id, mais ignore l'APK TWA (autre paquet, même origine) :
  // on le détecte ici. Sources : fenêtre d'application (standalone / referrer android-app://), getInstalledRelatedApps()
  // (manifest related_applications + assetlinks), mémoire locale 90 j renouvelée à chaque ouverture de l'application.
  var INSTALLED_KEY = 'yombal_pwa_installed', INSTALLED_TTL = 90 * 864e5;
  function markInstalled() { LS.set(INSTALLED_KEY, String(Date.now())); }
  function flagged() { var t = parseInt(LS.get(INSTALLED_KEY) || '0', 10); return !!t && Date.now() - t < INSTALLED_TTL; }
  if (standalone() || /^android-app:\/\//.test(document.referrer || '')) markInstalled();
  function installedApp(strict) {
    if (standalone()) return Promise.resolve(true);
    if (!navigator.getInstalledRelatedApps) return Promise.resolve(flagged());
    return navigator.getInstalledRelatedApps().then(function (apps) {
      if (apps && apps.length) { markInstalled(); return true; }
      // strict (fenetre d'invitation) : si Chrome repond « rien d'installe », on le croit (la memoire 90 j peut dater d'une appli desinstallee)
      return strict ? false : flagged();
    }, function () { return flagged(); });
  }
  function offerInstall() {
    installedApp().then(function (installed) {
      if (installed) { if (!sent.skipped) { sent.skipped = 1; beacon({ ev: 'prompt_skipped_installed' }); } return; }
      showBar();
    });
  }

  // Invite d'installation : jamais imposée, jamais sur paiement/commande, 30 jours de silence après refus.
  var deferred = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault(); deferred = e;
    if (standalone() || /paiement|commande|panier/.test(window.location.pathname)) return;
    var dismissed = parseInt(LS.get('yombal_pwa_dismissed') || '0', 10);
    if (dismissed && Date.now() - dismissed < 30 * 864e5) return;
    var visits = parseInt(LS.get('yombal_pwa_visits') || '0', 10) + 1; LS.set('yombal_pwa_visits', String(visits));
    if (visits < 2) return;
    offerInstall();
  });
  function showBar() {
    if (document.getElementById('yombal-pwa-bar') || !deferred) return;
    var bar = document.createElement('div');
    bar.id = 'yombal-pwa-bar'; bar.setAttribute('role', 'dialog'); bar.setAttribute('aria-label', 'Installer Yombal');
    bar.style.cssText = 'position:fixed;left:12px;right:12px;bottom:max(12px,env(safe-area-inset-bottom));z-index:99999;background:#fff;color:#1b2a33;border:1px solid #cfe0ea;border-radius:14px;box-shadow:0 8px 28px rgba(0,0,0,.18);padding:12px 14px;display:flex;gap:10px;align-items:center;font:500 15px/1.35 system-ui,sans-serif;max-width:480px;margin:0 auto';
    bar.innerHTML = '<span style="flex:1">Installer Yombal sur votre écran d’accueil pour y accéder plus vite.</span>'
      + '<button type="button" id="yombal-pwa-yes" style="background:#2C6F94;color:#fff;border:0;border-radius:10px;padding:0 16px;min-height:44px;font:600 15px system-ui,sans-serif">Installer</button>'
      + '<button type="button" id="yombal-pwa-no" aria-label="Plus tard" style="background:transparent;border:0;min-width:44px;min-height:44px;font-size:20px;color:#4a5b66">×</button>';
    document.body.appendChild(bar);
    beacon({ ev: 'prompt_shown' });
    document.getElementById('yombal-pwa-yes').onclick = function () {
      bar.remove();
      deferred.prompt();
      deferred.userChoice.then(function (c) {
        var ok = c && c.outcome === 'accepted';
        beacon({ ev: ok ? 'prompt_accepted' : 'prompt_dismissed' });
        if (!ok) LS.set('yombal_pwa_dismissed', String(Date.now()));
        deferred = null;
      });
    };
    document.getElementById('yombal-pwa-no').onclick = function () { bar.remove(); LS.set('yombal_pwa_dismissed', String(Date.now())); beacon({ ev: 'prompt_later' }); };
  }
  // YM-IOS : Safari iOS n'a pas d'invite native (pas de beforeinstallprompt) et n'autorise le push que pour une application
  // ajoutee a l'ecran d'accueil : on explique le geste. Jamais dans une application deja installee, jamais dans une
  // vue integree (Facebook/Instagram/TikTok), jamais sur paiement/commande, 30 jours de silence apres fermeture.
  function iosGuide() {
    try {
      if (!isIOS || standalone() || /FBAN|FBAV|Instagram|TikTok|Line\/|MicroMessenger|GSA\//.test(ua)) return;
      if (/paiement|commande|panier|order-received/.test(window.location.pathname)) return;
      var d = parseInt(LS.get('yombal_pwa_ios_dismissed') || '0', 10);
      if (d && Date.now() - d < 30 * 864e5) return;
      var v = parseInt(LS.get('yombal_pwa_ios_visits') || '0', 10) + 1; LS.set('yombal_pwa_ios_visits', String(v));
      if (v < 2 || document.getElementById('yombal-ios-guide')) return;
      var bar = document.createElement('div');
      bar.id = 'yombal-ios-guide'; bar.setAttribute('role', 'dialog'); bar.setAttribute('aria-label', 'Installer Yombal sur iPhone');
      bar.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:99999;background:#fff;color:#1b2a33;border:1px solid #cfe0ea;border-radius:14px;box-shadow:0 8px 28px rgba(0,0,0,.18);padding:12px 14px;display:flex;gap:10px;align-items:flex-start;font:500 15px/1.4 -apple-system,system-ui,sans-serif;max-width:480px;margin:0 auto';
      bar.innerHTML = '<span style="flex:1"><strong>Installer Yombal sur votre iPhone</strong><br>Touchez le bouton Partager <span aria-hidden="true">\u2191\u25A1</span> du navigateur, puis « Sur l’écran d’accueil ». Ouvrez ensuite Yombal depuis l’icône et reconnectez-vous : vous pourrez y activer les alertes.</span>'
        + '<button type="button" id="yombal-ios-ok" aria-label="Fermer" style="background:transparent;border:0;min-width:44px;min-height:44px;font-size:20px;color:#4a5b66">×</button>';
      document.body.appendChild(bar);
      beacon({ ev: 'ios_guide_shown' });
      document.getElementById('yombal-ios-ok').onclick = function () { bar.remove(); LS.set('yombal_pwa_ios_dismissed', String(Date.now())); beacon({ ev: 'ios_guide_dismissed' }); };
    } catch (e) {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iosGuide); else iosGuide();
  window.yombalPwaIosGuide = iosGuide;
  // YM-POPUP : fenetre d'invitation a installer l'application, des le premier passage, sur telephone et tablette.
  // Jamais dans l'application deja installee, jamais dans une vue integree (Facebook, Instagram, TikTok, WebView),
  // jamais sur paiement/commande/panier/connexion. « Plus tard » = 7 jours de silence (60 jours apres 3 refus).
  var POPUP_KEY = 'yombal_install_popup';
  function popupState() {
    var raw = LS.get(POPUP_KEY) || '';
    var p = raw.split('|');
    return { t: parseInt(p[0] || '0', 10) || 0, n: parseInt(p[1] || '0', 10) || 0 };
  }
  function popupSnooze() {
    var s = popupState();
    LS.set(POPUP_KEY, String(Date.now()) + '|' + String(s.n + 1));
  }
  function installPopup(force) {
    try {
      if (document.getElementById('yombal-install-popup')) return;
      var android = /Android/i.test(ua);
      if (!isIOS && !android) return;
      if (standalone() || /FBAN|FBAV|Instagram|TikTok|Line\/|MicroMessenger|GSA\/|; wv\)/.test(ua)) return;
      if (/paiement|commande|panier|order-received|connexion|inscription|wp-admin|wp-login/.test(window.location.pathname)) return;
      if (!force) {
        var s = popupState();
        var wait = s.n >= 3 ? 60 * 864e5 : 7 * 864e5;
        if (s.t && Date.now() - s.t < wait) return;
      }
      installedApp(true).then(function (installed) {
        if (installed && !force) return;
        if (document.getElementById('yombal-install-popup')) return;
        renderPopup();
      });
    } catch (e) {}
  }
  function renderPopup() {
    var ov = document.createElement('div');
    ov.id = 'yombal-install-popup'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-labelledby', 'yombal-install-title');
    ov.style.cssText = 'position:fixed;left:0;right:0;top:0;bottom:0;z-index:100001;background:rgba(4,36,59,.55);display:flex;align-items:' + (isIOS ? 'center;padding:12px;box-sizing:border-box' : 'flex-end') + ';justify-content:center;font-family:inherit';
    var steps;
    if (isIOS) {
      var alt = /CriOS|FxiOS|EdgiOS/.test(ua);
      var where = alt ? 'en haut à droite, près de la barre d’adresse' : 'en bas de l’écran (si la barre est masquée, touchez d’abord <strong>•••</strong>)';
      steps = '<div id="yombal-install-help" style="display:none"><ol style="margin:12px 0 0;padding:0 0 0 20px;font-size:16px;line-height:1.5;color:#1b2a33">'
        + '<li>Touchez le bouton <strong>Partager</strong> <span aria-hidden="true">(un carré avec une flèche)</span>, ' + where + '.</li>'
        + '<li>Faites défiler et choisissez <strong>« Sur l’écran d’accueil »</strong>.</li>'
        + '<li>Laissez <strong>« Ouvrir comme app web »</strong> activé (vert), puis touchez <strong>Ajouter</strong>. (Sinon, l’icône n’est qu’un signet qui ouvre Safari.)</li></ol>'
        + '<p style="margin:10px 0 0;font-size:14px;line-height:1.4;color:#3d5a6c">Vous ne voyez pas l’option ? Ouvrez yombal.sn directement dans <strong>Safari</strong> (pas depuis WhatsApp ou une autre application).</p></div>';
    } else {
      steps = '<p id="yombal-install-help" style="display:none;margin:12px 0 0;font-size:16px;line-height:1.5;color:#1b2a33">Touchez le menu <strong>⋮</strong> du navigateur, puis <strong>« Installer l’application »</strong> ou <strong>« Ajouter à l’écran d’accueil »</strong>.</p>';
    }
    var canShare = isIOS && typeof navigator.share === 'function';
    var primary = isIOS ? ('<button type="button" id="yombal-install-yes" style="background:#04273E;color:#fff;border:0;border-radius:12px;min-height:52px;padding:0 20px;font-weight:700;font-size:17px;font-family:inherit;width:100%;cursor:pointer">Installer l’application</button>') : '<button type="button" id="yombal-install-yes" style="background:#04273E;color:#fff;border:0;border-radius:12px;min-height:52px;padding:0 20px;font-weight:700;font-size:17px;font-family:inherit;width:100%;cursor:pointer">Installer l’application</button>';
    ov.innerHTML = '<div style="width:100%;max-width:520px;max-height:100%;overflow-y:auto;-webkit-overflow-scrolling:touch;background:#fff;color:#1b2a33;border-radius:' + (isIOS ? '22px' : '22px 22px 0 0') + ';box-shadow:0 -12px 40px rgba(4,36,59,.35);padding:22px 20px calc(18px + env(safe-area-inset-bottom));box-sizing:border-box">'
      + '<div style="display:flex;align-items:center;gap:14px"><img src="/wp-content/mu-plugins/assets/pwa/logo-192.png" alt="" width="60" height="60" style="border-radius:14px;flex:none;display:block">'
      + '<div><div id="yombal-install-title" style="font-size:21px;line-height:1.2;font-weight:800;color:#04273E">Installez l’application Yombal</div>'
      + '<div style="font-size:15px;line-height:1.4;color:#3d5a6c;margin-top:4px">Plus rapide, en plein écran, avec les alertes de vos commandes.</div></div></div>'
      + steps
      + '<div style="margin-top:16px;display:flex;flex-direction:column;gap:8px">' + primary
      + '<button type="button" id="yombal-install-no" style="background:transparent;color:#2C6F94;border:0;min-height:48px;font-weight:600;font-size:16px;font-family:inherit;cursor:pointer">Plus tard</button></div></div>';
    document.body.appendChild(ov);
    // l'invitation d'installation habituelle (barre) reste muette 30 jours : une seule invitation a la fois
    LS.set('yombal_pwa_dismissed', String(Date.now())); LS.set('yombal_pwa_ios_dismissed', String(Date.now()));
    beacon({ ev: isIOS ? 'ios_guide_shown' : 'prompt_shown' });
    function close(snooze) {
      try { ov.remove(); } catch (e) {}
      document.removeEventListener('keydown', onKey);
      if (snooze) { popupSnooze(); beacon({ ev: isIOS ? 'ios_guide_dismissed' : 'prompt_later' }); }
    }
    function onKey(e) { if (e.key === 'Escape') close(true); }
    document.addEventListener('keydown', onKey);
    ov.addEventListener('click', function (e) { if (e.target === ov) close(true); });
    document.getElementById('yombal-install-no').onclick = function () { close(true); };
    var yes = document.getElementById('yombal-install-yes');
    if (yes) {
      yes.onclick = function () {
        if (isIOS) {
          // iOS n'a pas d'invite d'installation : le bouton ouvre le menu Partager (qui contient « Sur l'ecran d'accueil ») et rappelle les etapes
          beacon({ ev: 'ios_share_opened' });
          var hh = document.getElementById('yombal-install-help'); if (hh) hh.style.display = 'block';
          if (canShare) { try { navigator.share({ title: 'Yombal', url: window.location.href }); } catch (e) {} } else { yes.style.display = 'none'; }
          return;
        }
        if (deferred) {
          var d = deferred; deferred = null;
          close(false);
          d.prompt();
          d.userChoice.then(function (c) {
            var ok = c && c.outcome === 'accepted';
            beacon({ ev: ok ? 'prompt_accepted' : 'prompt_dismissed' });
            if (!ok) popupSnooze();
          });
        } else {
          var h = document.getElementById('yombal-install-help');
          if (h) h.style.display = 'block';
          yes.style.display = 'none';
        }
      };
    }
    try { (yes || document.getElementById('yombal-install-no')).focus(); } catch (e) {}
  }
  window.yombalPwaInstallPopup = installPopup;
  // YA-01 : entree permanente en pied de page, pour retrouver l'aide d'installation apres « Plus tard ».
  function footerInstallLink() {
    try {
      if ((!isIOS && !/Android/i.test(ua)) || standalone() || /FBAN|FBAV|Instagram|TikTok|Line\/|MicroMessenger|GSA\/|; wv\)/.test(ua)) return;
      if (/paiement|commande|panier|order-received|connexion|inscription|wp-admin|wp-login/.test(window.location.pathname)) return;
      var box = document.querySelector('.yv-footer-actions') || document.querySelector('footer');
      if (!box || document.getElementById('yombal-install-footer')) return;
      var btn = document.createElement('button');
      btn.type = 'button'; btn.id = 'yombal-install-footer'; btn.textContent = 'Installer l’application sur mon téléphone';
      btn.style.cssText = 'display:block;width:100%;min-height:48px;margin:12px 0 0;background:#fff;color:#04273E;border:1px solid #cfe0ea;border-radius:12px;font-family:inherit;font-weight:700;font-size:16px;line-height:1.3;cursor:pointer';
      btn.onclick = function () { installPopup(true); };
      box.appendChild(btn);
    } catch (e) {}
  }
  // le pied de page est construit (et parfois remplace) apres coup par l'application : on repose le bouton s'il disparait.
  var footerTimer = null;
  function footerLater() { if (!footerTimer) footerTimer = setTimeout(function () { footerTimer = null; footerInstallLink(); }, 400); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', footerInstallLink); else footerInstallLink();
  window.addEventListener('load', footerLater);
  try { if (window.MutationObserver) new MutationObserver(footerLater).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) {}
  window.addEventListener('load', function () { setTimeout(installPopup, 2200); });
  window.addEventListener('appinstalled', function () { deferred = null; markInstalled(); var b = document.getElementById('yombal-pwa-bar'); if (b) b.remove(); beacon({ ev: 'installed' }); });
  window.yombalPwaShowInstall = offerInstall;
})();

/* YM-07 / YM-08 — liens, partage, retour de paiement, hors ligne. Second bloc isolé : inactif si le kill switch est posé.
 * Politique cache V3 §5 inchangée : aucune page ni donnée de compte n'est conservée ; aucune file d'attente d'actions
 * (une commande, un paiement ou un message rejoué plus tard serait dangereux) : une action hors ligne est refusée avec un message clair. */
(function () {
  'use strict';
  if (window.YOMBAL_PWA && window.YOMBAL_PWA.kill) return;
  var PKG = 'sn.yombal.app.test';
  var ls = function (k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } };
  var standalone = function () { return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true; };
  var isOffline = function () { return window.navigator.onLine === false; };
  var ready = function (f) { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', f); else f(); };

  function toast(msg) {
    try {
      var t = document.getElementById('yombal-pwa-toast');
      if (!t) {
        t = document.createElement('div'); t.id = 'yombal-pwa-toast'; t.setAttribute('role', 'status'); t.setAttribute('aria-live', 'polite');
        t.style.cssText = 'position:fixed;left:12px;right:12px;bottom:max(72px,env(safe-area-inset-bottom));z-index:100000;background:#04243B;color:#fff;border-radius:12px;padding:12px 16px;font:500 15px/1.35 system-ui,sans-serif;max-width:480px;margin:0 auto;box-shadow:0 8px 28px rgba(0,0,0,.25)';
        document.body.appendChild(t);
      }
      t.textContent = msg; t.style.display = 'block';
      clearTimeout(t._h); t._h = setTimeout(function () { t.style.display = 'none'; }, 4500);
    } catch (e) {}
  }

  // ---- Partage (Web Share API, repli : copie du lien) ----------------------------------------------------------
  function shareUrl() {
    try {
      var c = document.querySelector && document.querySelector('link[rel=canonical]');
      var u = new URL((c && c.href) || window.location.href, window.location.href);
      if (u.origin !== window.location.origin) u = new URL(window.location.pathname, window.location.origin);
      u.search = ''; u.hash = '';
      return u.href; // lien propre : ni utm_source=pwa, ni ?order=
    } catch (e) { return window.location.origin + window.location.pathname; }
  }
  function legacyCopy(url) {
    try {
      var ta = document.createElement('textarea'); ta.value = url; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
      document.body.appendChild(ta); ta.select();
      var ok = document.execCommand && document.execCommand('copy');
      if (ta.remove) ta.remove();
      if (ok) { toast('Lien copié.'); return 'copied'; }
    } catch (e) {}
    try { window.prompt('Copiez ce lien :', url); } catch (e) {}
    return 'prompt';
  }
  function copyLink(url) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(url).then(function () { toast('Lien copié.'); return 'copied'; }, function () { return legacyCopy(url); });
    }
    return Promise.resolve(legacyCopy(url));
  }
  function share() {
    var url = shareUrl();
    var name = String(document.title || 'Yombal').replace(/\s*[-–—|]\s*Yombal(\.sn)?\s*$/i, '').trim() || 'Yombal';
    var data = { title: name + ' — Yombal', text: name + ' sur Yombal', url: url };
    if (navigator.share) {
      return navigator.share(data).then(function () { return 'shared'; }, function (e) { return e && e.name === 'AbortError' ? 'cancelled' : copyLink(url); });
    }
    return copyLink(url);
  }
  window.yombalPwaShare = share;
  function addShareButton() {
    try {
      if (!/^\/(produit|tailleur|modele|modeles|tissu|tissus)\//.test(window.location.pathname)) return;
      if (document.getElementById('yombal-share')) return;
      var h1 = document.querySelector('h1');
      if (!h1 || !h1.parentNode) return;
      var b = document.createElement('button');
      b.type = 'button'; b.id = 'yombal-share'; b.setAttribute('aria-label', 'Partager cette page');
      b.style.cssText = 'display:inline-flex;align-items:center;gap:8px;margin:8px 0;padding:0 16px;min-height:44px;border:1px solid #2C6F94;border-radius:22px;background:#fff;color:#2C6F94;font:600 15px system-ui,sans-serif;cursor:pointer';
      b.textContent = 'Partager';
      b.addEventListener('click', function () { share(); });
      h1.parentNode.insertBefore(b, h1.nextSibling);
    } catch (e) {}
  }
  ready(addShareButton);

  // ---- Retour de paiement : revenir dans l'application si on est resté dans un onglet Chrome -----------------------
  // Une redirection serveur PayTech -> yombal.sn dans un onglet Chrome ne rouvre pas l'application (Android n'applique les
  // App Links qu'à un clic). Si l'application est installée, on offre un bouton intent:// vers l'espace commandes.
  function paymentReturn() {
    var p = window.location.pathname, q = window.location.search || '';
    return /(order-received|commande-recue|\/paiement)/.test(p) || /[?&](paytech_success|payment_status|payment_failed|payment_cancelled|_success|_failed|_cancel)(=|&|$)/.test(q);
  }
  function appIntentUrl() {
    var m = (window.location.pathname + window.location.search).match(/(?:order-received\/|commande-recue\/|[?&]order(?:_id)?=)(\d+)/);
    var dest = '/espace-client-yombal/?section=commandes' + (m ? '&order=' + m[1] : '');
    return 'intent://' + window.location.host + dest + '#Intent;scheme=https;package=' + PKG + ';S.browser_fallback_url=' + encodeURIComponent(window.location.origin + dest) + ';end';
  }
  function installedApp() {
    var t = parseInt(ls('yombal_pwa_installed') || '0', 10), flagged = !!t && Date.now() - t < 90 * 864e5;
    if (!navigator.getInstalledRelatedApps) return Promise.resolve(flagged);
    return navigator.getInstalledRelatedApps().then(function (a) { return !!(a && a.length) || flagged; }, function () { return flagged; });
  }
  function offerBackToApp() {
    try {
      if (standalone() || !paymentReturn() || !/Android/i.test(navigator.userAgent || '')) return;
      installedApp().then(function (yes) {
        if (!yes || document.getElementById('yombal-back-app')) return;
        var a = document.createElement('a');
        a.id = 'yombal-back-app'; a.href = appIntentUrl(); a.textContent = 'Retourner dans l’application Yombal';
        a.style.cssText = 'position:fixed;left:12px;right:12px;bottom:max(12px,env(safe-area-inset-bottom));z-index:99999;display:block;text-align:center;background:#2C6F94;color:#fff;border-radius:12px;padding:14px 16px;font:600 16px/1.3 system-ui,sans-serif;text-decoration:none;max-width:480px;margin:0 auto';
        document.body.appendChild(a);
      });
    } catch (e) {}
  }
  ready(offerBackToApp);

  // ---- Hors ligne : bandeau, actions refusées avec un message clair, reprise au retour du réseau ----------------
  var bar = null;
  function netBar(html, bg) {
    try {
      if (!bar) {
        bar = document.createElement('div'); bar.id = 'yombal-net-bar'; bar.setAttribute('role', 'status'); bar.setAttribute('aria-live', 'polite');
        bar.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:100001;color:#fff;padding:10px 14px;font:600 14px/1.35 system-ui,sans-serif;text-align:center;padding-top:max(10px,env(safe-area-inset-top))';
        document.body.appendChild(bar);
      }
      bar.style.background = bg; bar.style.display = 'block'; bar.innerHTML = html;
      var btn = bar.querySelector('button'); if (btn) btn.onclick = function () { window.location.reload(); };
    } catch (e) {}
  }
  function goOffline() { netBar('Vous êtes hors ligne : commandes, messages et paiements sont en pause (rien n’est envoyé).', '#8a4b00'); }
  function goOnline() {
    netBar('Connexion rétablie. <button type="button" style="margin-left:8px;min-height:36px;padding:0 14px;border:0;border-radius:8px;background:#fff;color:#04243B;font:600 14px system-ui,sans-serif">Actualiser</button>', '#1d6b3a');
    try { window.dispatchEvent(new Event('yombal:reconnected')); } catch (e) {}
    setTimeout(function () { if (bar && !isOffline()) bar.style.display = 'none'; }, 8000);
  }
  window.addEventListener('offline', function () { ready(goOffline); });
  window.addEventListener('online', function () { ready(goOnline); });
  if (isOffline()) ready(goOffline);
  var MSG = 'Pas de connexion : rien n’a été envoyé. Réessayez quand le réseau est revenu.';
  document.addEventListener('submit', function (e) { if (isOffline()) { e.preventDefault(); e.stopImmediatePropagation(); toast(MSG); } }, true);
  if (window.fetch) {
    var realFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      var method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
      if (method !== 'GET' && method !== 'HEAD' && isOffline()) {
        var u = ''; try { u = String((input && input.url) || input); } catch (e) {}
        if (u.indexOf('/yombal-pwa-rum') < 0) { toast(MSG); return Promise.reject(new TypeError('Failed to fetch (hors ligne)')); }
      }
      return realFetch(input, init);
    };
  }
})();
