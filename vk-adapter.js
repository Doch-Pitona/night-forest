/* vk-adapter.js v8 — автономный VK Bridge (без CDN) + WASD + реклама */
(function () {
  'use strict';

  // Глушим ошибку setPointerCapture
  (function () {
    const orig = Element.prototype.setPointerCapture;
    if (orig) Element.prototype.setPointerCapture = function (id) {
      try { return orig.call(this, id); } catch (e) {}
    };
  })();

  const isDevUrl = location.search.includes('dev=1');
  const hasTouch = (navigator.maxTouchPoints > 0) && ('ontouchstart' in window);
  const isVKEnv = (window.parent !== window) ||
                  /vk_(app_id|platform|user_id)/.test(location.search) ||
                  /vk\.(com|ru)|vk-apps/.test(document.referrer || '');

  // --- Встроенный транспорт ВК ---
  function vkSend(handler, params = {}) {
    const reqId = 'r_' + Date.now() + '_' + Math.floor(Math.random() * 9999);
    const payload = { handler, params, request_id: reqId };

    if (window.vkBridge && typeof window.vkBridge.send === 'function') {
      try { return window.vkBridge.send(handler, params); } catch (e) {}
    }
    if (window.parent && window.parent !== window) {
      try { window.parent.postMessage(payload, '*'); } catch (e) {}
      try { window.parent.postMessage(JSON.stringify(payload), '*'); } catch (e) {}
    }
    if (window.AndroidBridge) {
      try {
        if (typeof window.AndroidBridge.call === 'function') window.AndroidBridge.call(handler, JSON.stringify(params));
        else if (typeof window.AndroidBridge.postMessage === 'function') window.AndroidBridge.postMessage(JSON.stringify(payload));
      } catch (e) {}
    }
    if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.vkBridge) {
      try { window.webkit.messageHandlers.vkBridge.postMessage(payload); } catch (e) {}
    }
    return Promise.resolve({});
  }

  // СРАЗУ шлём VKWebAppInit (несколько раз для надёжности)
  vkSend('VKWebAppInit');
  setTimeout(() => vkSend('VKWebAppInit'), 400);
  setTimeout(() => vkSend('VKWebAppInit'), 1200);

  // Прячем DEV-блок, если не открыт ?dev=1
  if (!isDevUrl) {
    const st = document.createElement('style');
    st.textContent = '.setting-block.dev{display:none!important}';
    document.head.appendChild(st);
    window.setDev = window.devGiveAll = window.devAddPoints = function () {};
  }

  // Сброс накрученных 99999/999, если это не ?dev=1
  try {
    const rawM = localStorage.getItem('night_forest_sploop_v2_meta');
    const rawS = localStorage.getItem('night_forest_sploop_v2_set');
    if (!isDevUrl && ((rawM && (rawM.includes('99999') || rawM.includes('"diamonds":999'))) || (rawS && rawS.includes('"devMode":true')))) {
      localStorage.removeItem('night_forest_sploop_v2_meta');
      localStorage.removeItem('night_forest_sploop_v2_set');
      if (typeof DEF_META !== 'undefined') {
        window.meta = JSON.parse(JSON.stringify(DEF_META));
        if (typeof saveMeta === 'function') saveMeta();
        if (typeof updateTopBar === 'function') updateTopBar();
      }
    }
  } catch (e) {}

  const VK = {
    isVK: isVKEnv,
    isDesktop: !hasTouch,
    keys: {},
    inAd: false,

    init() {
      this.setupKeyboard();
      this.applyUI();
      this.injectAdButton();
      this.wrapRevive();
      this.patchMovement();
      this.loadUserInfo();
      console.log('[VK_ADAPTER v8] isVK=' + this.isVK + ' desktop=' + this.isDesktop);
    },

    async loadUserInfo() {
      if (!this.isVK) return;
      try {
        const u = await vkSend('VKWebAppGetUserInfo');
        if (u && u.first_name && window.meta && (!meta.nickname || meta.nickname === 'Игрок')) {
          meta.nickname = u.first_name;
          if (typeof saveMeta === 'function') saveMeta();
          if (typeof updateTopBar === 'function') updateTopBar();
          const inp = document.getElementById('nickInput');
          if (inp) inp.value = u.first_name;
        }
      } catch (e) {}
    },

    setupKeyboard() {
      const blocked = ['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','KeyQ','KeyE','KeyR','Escape','KeyP'];
      addEventListener('keydown', (e) => {
        if (blocked.includes(e.code)) e.preventDefault();
        if (e.repeat) return;
        this.keys[e.code] = true;
        if (!this.isDesktop || this.inAd) return;
        if (e.code === 'Space') this._click('dashBtn');
        else if (e.code === 'KeyQ') this._click('strikeBtn');
        else if (e.code === 'KeyE') this._click('skipBtn');
        else if (e.code === 'KeyR') this._click('ultBtn');
        else if (e.code === 'Escape' || e.code === 'KeyP') {
          if (typeof window.togglePause === 'function') window.togglePause();
        }
      });
      addEventListener('keyup', (e) => { this.keys[e.code] = false; });
    },

    _click(id) {
      const el = document.getElementById(id);
      if (el && !el.disabled) el.click();
    },

    getMoveVector() {
      if (!this.isDesktop) return { x: 0, y: 0, active: false };
      let x = 0, y = 0;
      if (this.keys['KeyA'] || this.keys['ArrowLeft']) x -= 1;
      if (this.keys['KeyD'] || this.keys['ArrowRight']) x += 1;
      if (this.keys['KeyW'] || this.keys['ArrowUp']) y -= 1;
      if (this.keys['KeyS'] || this.keys['ArrowDown']) y += 1;
      if (!x && !y) return { x: 0, y: 0, active: false };
      const len = Math.hypot(x, y);
      return { x: x / len, y: y / len, active: true };
    },

    applyUI() {
      const gc = document.getElementById('gameControls');
      const joy = document.getElementById('joystick');
      const hint = document.getElementById('pcHint');
      if (this.isDesktop) {
        document.body.classList.add('pc-mode');
        if (gc) gc.style.display = 'none';
        if (joy) joy.style.display = 'none';
        if (!hint) {
          const el = document.createElement('div');
          el.id = 'pcHint';
          el.style.cssText = 'position:fixed;bottom:8px;left:8px;z-index:100;background:rgba(0,0,0,.65);color:#b9ffaa;font-size:11px;padding:6px 10px;border-radius:6px;pointer-events:none;font-family:monospace;line-height:1.45';
          el.innerHTML = 'WASD / стрелки — движение<br>Пробел — рывок · Q — артудар<br>E — волна · R — ульта<br>Esc — пауза';
          document.body.appendChild(el);
        }
      } else {
        document.body.classList.remove('pc-mode');
        if (gc) gc.style.display = '';
        if (joy) joy.style.display = '';
        if (hint) hint.remove();
      }
    },

    async showRewardedAd() {
      if (!this.isVK) return { rewarded: true, fallback: true };
      this.inAd = true;
      try {
        const r = await vkSend('VKWebAppShowNativeAds', { ad_format: 'reward' });
        return { rewarded: !!(r && r.result), fallback: false };
      } catch (e) {
        return { rewarded: true, fallback: true };
      } finally {
        this.inAd = false;
      }
    },

    injectAdButton() {
      const target = document.getElementById('diamondsContent');
      if (!target) return;
      const add = () => {
        if (target.querySelector('#adDiamondsBtn')) return;
        const btn = document.createElement('button');
        btn.id = 'adDiamondsBtn';
        btn.className = 'wide-btn';
        btn.style.cssText = 'margin-bottom:8px;border-color:#8ce632;color:#8ce632';
        btn.textContent = '📺 Смотреть рекламу за 💎 5';
        btn.onclick = async () => {
          const ad = await VK.showRewardedAd();
          if (window.meta) {
            meta.diamonds += 5;
            if (typeof saveMeta === 'function') saveMeta();
            if (typeof updateTopBar === 'function') updateTopBar();
            if (typeof renderDiamondsPanel === 'function') renderDiamondsPanel();
          }
          VK.toast(ad.fallback ? 'Реклама пока недоступна — +5 💎 бонусом' : '+5 💎');
        };
        target.prepend(btn);
      };
      add();
      new MutationObserver(add).observe(target, { childList: true });
    },

    wrapRevive() {
      let tries = 0;
      const patch = () => {
        if (window.revivePlayer && !window.revivePlayer._vkWrapped) {
          const orig = window.revivePlayer;
          window.revivePlayer = async function () {
            if (VK.isVK && !VK.inAd) {
              VK.toast('Загружаем рекламу...');
              const ad = await VK.showRewardedAd();
              if (!ad.rewarded) return;
            }
            return orig.apply(this, arguments);
          };
          window.revivePlayer._vkWrapped = true;
          return;
        }
        if (++tries < 40) setTimeout(patch, 250);
      };
      patch();
    },

    patchMovement() {
      let lastDown = false;
      const fire = (type, x, y) => {
        const c = document.getElementById('gameCanvas');
        if (!c) return;
        const r = c.getBoundingClientRect();
        const clientX = r.left + x, clientY = r.top + y;
        try {
          c.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch', isPrimary: true, clientX, clientY }));
        } catch (e) {}
        try {
          const t = new Touch({ identifier: 1, target: c, clientX, clientY, pageX: clientX, pageY: clientY });
          c.dispatchEvent(new TouchEvent(type, {
            bubbles: true, cancelable: true,
            touches: type === 'touchend' ? [] : [t],
            targetTouches: type === 'touchend' ? [] : [t],
            changedTouches: [t]
          }));
        } catch (e) {}
      };
      const tick = () => {
        if (this.isDesktop) {
          const v = this.getMoveVector();
          const cx = innerWidth / 2, cy = innerHeight / 2;
          try { if (typeof joystick === 'object' && joystick) { joystick.x = v.x; joystick.y = v.y; joystick.dx = v.x; joystick.dy = v.y; joystick.active = v.active; } } catch (e) {}
          try { if (typeof joy === 'object' && joy) { joy.x = v.x; joy.y = v.y; joy.dx = v.x; joy.dy = v.y; joy.active = v.active; } } catch (e) {}
          if (v.active && !lastDown) { fire('pointerdown', cx, cy); fire('touchstart', cx, cy); fire('pointermove', cx + v.x * 70, cy + v.y * 70); fire('touchmove', cx + v.x * 70, cy + v.y * 70); lastDown = true; }
          else if (v.active && lastDown) { fire('pointermove', cx + v.x * 70, cy + v.y * 70); fire('touchmove', cx + v.x * 70, cy + v.y * 70); }
          else if (!v.active && lastDown) { fire('pointerup', cx, cy); fire('touchend', cx, cy); lastDown = false; }
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },

    toast(msg, ms = 2000) {
      const el = document.createElement('div');
      el.textContent = msg;
      el.style.cssText = 'position:fixed;top:20px;left:50%;transform:translateX(-50%);background:#20261e;border:2px solid #8ce632;color:#f4fff0;padding:8px 16px;border-radius:8px;font-weight:900;font-size:14px;z-index:9999;pointer-events:none;box-shadow:0 4px 0 #000';
      document.body.appendChild(el);
      setTimeout(() => el.remove(), ms);
    }
  };

  window.VK_ADAPTER = VK;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => VK.init());
  else VK.init();
})();