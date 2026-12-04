'use strict';

/*
 * Screen off for the touch PC (per device): black after N minutes without a touch, a tap or the doorbell wakes it.
 * While awake a screen wake lock keeps Windows from turning the monitor off; when it rings the wake lock is requested
 * again, which can switch a monitor back on that Windows turned off (works only in a secure context: https, or http
 * whitelisted with the Edge flag). The black screen itself works everywhere.
 */
const Screen = (() => {
  const KEY = 'sv.screenOff';
  // 'no' = do not keep the screen awake (a kiosk where the system switches the monitor off itself, e.g. the Linux kiosk with
  // SCREEN_OFF_MIN: a wake lock would stop it from doing that). The black screen and its "first tap only wakes" stay.
  const LOCKKEY = 'sv.screenLock';
  try {
    const q = new URLSearchParams(location.search).get('wakelock');
    if (q === '0' || q === '1') localStorage.setItem(LOCKKEY, q === '0' ? 'no' : 'yes');
    // Linux kiosk: black screen after the same minutes as its monitor-off (so a touch on the dark monitor only wakes)
    const m = new URLSearchParams(location.search).get('screenoff');
    if (m !== null && /^\d{1,3}$/.test(m)) localStorage.setItem('sv.screenOff', String(Number(m)));
  } catch (e) {
    // ignore
  }
  function keepAwake() {
    try {
      return localStorage.getItem(LOCKKEY) !== 'no';
    } catch (e) {
      return true;
    }
  }
  const STEPS = [0, 1, 2, 5, 10, 30, 60];
  let blank = null;
  let timer = null;
  let lock = null;
  let ringTimer = null;

  function minutes() {
    try {
      return Number(localStorage.getItem(KEY)) || 0;
    } catch (e) {
      return 0;
    }
  }

  /** a call or the doorbell camera is on the screen: never go dark then */
  function busy() {
    return Boolean(document.querySelector('.camfull.ring, .camfull.call')) || SV.editing;
  }

  async function holdLock(on, ringing) {
    // without "keep awake" only a ring may hold the screen (wakes a monitor Windows turned off)
    if (on && !ringing && !keepAwake()) on = false;
    try {
      if (on) {
        if (!lock && 'wakeLock' in navigator && document.visibilityState === 'visible') {
          lock = await navigator.wakeLock.request('screen');
          lock.addEventListener('release', () => (lock = null));
        }
      } else if (lock) {
        const l = lock;
        lock = null;
        await l.release();
      }
    } catch (e) {
      // not allowed (no secure context, battery saver): the black screen still works
    }
  }

  function arm() {
    clearTimeout(timer);
    const m = minutes();
    if (m > 0) timer = setTimeout(off, m * 60000);
  }

  /** go dark now (also from the menu) */
  function off() {
    if (busy()) return arm();
    if (!blank) {
      blank = document.createElement('div');
      blank.className = 'screenoff';
      // the first touch only wakes the screen, it does not switch anything
      blank.addEventListener('pointerdown', e => {
        e.preventDefault();
        e.stopPropagation();
      });
      blank.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        if (wantFull() && document.fullscreenEnabled && !document.fullscreenElement) enterFull();
        wake();
      });
      document.body.appendChild(blank);
    }
    holdLock(false);
  }

  function wake() {
    if (blank) {
      blank.remove();
      blank = null;
    }
    if (minutes() > 0) holdLock(true);
    arm();
  }

  /** doorbell / intercom rings: screen on at once */
  function ring() {
    wake();
    holdLock(true, true);
    // without the screen-off feature the wake lock is only for the call
    clearTimeout(ringTimer);
    ringTimer = setTimeout(() => {
      if ((minutes() <= 0 || !keepAwake()) && !busy()) holdLock(false);
    }, 180000);
  }

  for (const ev of ['pointerdown', 'keydown', 'wheel']) {
    document.addEventListener(ev, () => {
      if (!blank) arm();
    }, { capture: true, passive: true });
  }
  document.addEventListener('visibilitychange', () => {
    // the browser drops the wake lock when the page is hidden
    if (document.visibilityState === 'visible' && !blank && minutes() > 0) holdLock(true);
  });
  if (minutes() > 0) {
    holdLock(true);
    arm();
  }

  // ---- full screen that comes back: the browser leaves full screen when the tablet locks; requestFullscreen needs a
  // tap, so the first tap after that only returns to full screen (like waking the black screen) ----
  const FKEY = 'sv.fullscreen';
  let lastVis = 0;
  let swallow = false;
  let failed = false;

  function wantFull() {
    try {
      return localStorage.getItem(FKEY) === '1';
    } catch (e) {
      return false;
    }
  }

  function setWant(on) {
    try {
      localStorage.setItem(FKEY, on ? '1' : '0');
    } catch (e) {
      // ignore
    }
  }

  function enterFull() {
    return document.documentElement.requestFullscreen().then(() => (failed = false), () => (failed = true));
  }

  /** menu button: on = full screen now and after every lock, off = leave it */
  function fullscreen() {
    if (document.fullscreenElement) {
      setWant(false);
      document.exitFullscreen().catch(() => {});
    } else {
      setWant(true);
      enterFull();
    }
    const ov = document.querySelector('.overlay .sheet.menu');
    if (ov) ov.closest('.overlay').remove();
  }

  const missing = () => wantFull() && document.fullscreenEnabled && !document.fullscreenElement && !failed && !blank;
  document.addEventListener('visibilitychange', () => (lastVis = Date.now()));
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement) return;
    // left without the page being hidden around it (Esc, back gesture): the user wanted out
    const at = Date.now();
    setTimeout(() => {
      if (Math.abs(lastVis - at) > 2000 && document.visibilityState === 'visible' && !document.fullscreenElement) setWant(false);
    }, 2000);
  });
  document.addEventListener('pointerdown', e => {
    if (!missing()) return;
    swallow = true;
    e.preventDefault();
    e.stopPropagation();
  }, true);
  document.addEventListener('click', e => {
    if (!swallow) return;
    swallow = false;
    e.preventDefault();
    e.stopPropagation();
    enterFull();
  }, true);

  /** entries for the ⚙ menu: time until dark (per device) and "now" */
  function menuItems(box) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'item';
    const label = () => icon('moon') + 'Bildschirm aus nach (dieses Gerät): <b>' + (minutes() ? minutes() + ' Min. ohne Berühren' : 'nie') + '</b>';
    b.innerHTML = label();
    b.onclick = () => {
      const next = STEPS[(STEPS.indexOf(minutes()) + 1) % STEPS.length];
      try {
        localStorage.setItem(KEY, String(next));
      } catch (e) {
        // ignore
      }
      b.innerHTML = label();
      if (next > 0) {
        holdLock(true);
        arm();
      } else {
        clearTimeout(timer);
        holdLock(false);
      }
    };
    const keep = document.createElement('button');
    keep.type = 'button';
    keep.className = 'item';
    const keepLabel = () => icon('moon') + 'Bildschirm wach halten (dieses Gerät): <b>' + (keepAwake() ? 'ja' : 'nein – das System schaltet den Monitor ab') + '</b>';
    keep.innerHTML = keepLabel();
    keep.onclick = () => {
      try {
        localStorage.setItem(LOCKKEY, keepAwake() ? 'no' : 'yes');
      } catch (e) {
        // ignore
      }
      keep.innerHTML = keepLabel();
      holdLock(minutes() > 0 && !blank);
    };
    const now = document.createElement('button');
    now.type = 'button';
    now.className = 'item';
    now.innerHTML = icon('moon') + 'Bildschirm jetzt ausschalten (Tippen weckt, Klingeln auch)';
    now.onclick = () => {
      box.closest('.overlay').remove();
      off();
    };
    box.append(b, keep, now);
  }

  /** black screen shown (the next touch only wakes) */
  function isOff() {
    return Boolean(blank);
  }

  return { ring, wake, off, isOff, menuItems, fullscreen };
})();
