'use strict';

/* Time switch editor for switch, dimmer and blind tiles (long press on the tile, or ⏰ in its sheet). */

const Timers = (() => {
  let data = { timers: {}, sun: null, location: false };
  const DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  const ACTIONS = {
    switch: [['on', 'Ein'], ['off', 'Aus']],
    climate: [['on', 'Ein'], ['off', 'Aus']],
    dimmer: [['on', 'Ein (100 %)'], ['off', 'Aus'], ['level', 'Helligkeit …']],
    blind: [['up', 'Auf'], ['down', 'Ab'], ['position', 'Position (% offen) …']],
    button: [['press', 'Auslösen']],
    gate: [['open', 'Auf'], ['close', 'Zu']],
    vent: [['stage', 'Stufe'], ['off', 'Aus'], ['auto', 'Automatik'], ['boost', 'Stoßlüften']],
  };

  async function load() {
    try {
      data = await api('timers');
    } catch (e) {
      // older adapter or no connection: no timers
    }
    for (const el of document.querySelectorAll('[data-tile]')) {
      const t = findTile(el.dataset.page, el.dataset.tile);
      if (t) mark(el, t);
    }
  }

  /** "page/tile" of a tile of the saved layout. */
  function keyOf(t) {
    // a link uses the time switch of its original
    if (t._ref) return t._ref;
    const page = SV.layout.pages.find(p => p.tiles.some(x => x.id === t.id && x.state === t.state && x.type === t.type));
    return page ? page.id + '/' + t.id : null;
  }

  function supports(t) {
    // a PIN protected tile gets no time switch (it would switch without the PIN)
    const many = Array.isArray(t.entries) && t.entries.length > 0;
    // PIN tiles too: saving asks for the PIN (the server checks it), the time switch then runs without one
    return Boolean(ACTIONS[t.type] && (t.state || t.switchState || t.open || t.close || many || (t.type === 'vent' && (t.outputs || []).length))) && !(t.type === 'switch' && t.sendMode === 'push' && !many) && !(SV.me && SV.me.control === false);
  }

  function timerOf(t) {
    const k = keyOf(t);
    return k ? data.timers[k] : null;
  }

  function active(t) {
    const tm = timerOf(t);
    return Boolean(tm && tm.enabled && tm.entries.some(e => e.enabled));
  }

  /** ⏰ on tiles, rows and markers with an active time switch. */
  function mark(el, t) {
    let b = el.querySelector(':scope > .tbadge');
    if (!supports(t) || !active(t)) {
      if (b) b.remove();
      return;
    }
    if (!b) {
      b = document.createElement('span');
      b.className = 'tbadge';
      b.textContent = '⏰';
      b.title = 'Zeitschaltuhr aktiv';
      el.appendChild(b);
    }
  }

  function hhmm(ms) {
    return new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  }

  function nextText(ms) {
    if (!ms) return '';
    const d = new Date(ms);
    const today = new Date();
    const tomorrow = new Date(Date.now() + 86400000);
    const day = d.toDateString() === today.toDateString() ? 'heute' : d.toDateString() === tomorrow.toDateString() ? 'morgen' : d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
    return 'nächste: ' + day + ' ' + hhmm(ms);
  }

  function open(t) {
    const key = keyOf(t);
    if (!key) return toast('Zuerst die Ansicht speichern', true);
    if (!supports(t)) return toast('Zeitschaltuhr gibt es für Schalter, Dimmer, Rollläden, Tasten, Tore und Klima', true);
    closeSheet();
    const cur = timerOf(t) || { enabled: true, entries: [] };
    const tm = JSON.parse(JSON.stringify(cur));
    const ov = document.createElement('div');
    ov.className = 'overlay';
    const sh = document.createElement('div');
    sh.className = 'sheet wide form timers';
    ov.appendChild(sh);
    document.body.appendChild(ov);
    const close = () => ov.remove();

    function draw() {
      sh.innerHTML = '<h3>⏰<span class="grow">Zeitschaltuhr – ' + esc(t.label || '') + '</span><button type="button" class="iconbtn" data-x aria-label="Schließen">' + icon('close') + '</button></h3>';
      sh.querySelector('[data-x]').onclick = close;
      const info = document.createElement('div');
      info.className = 'help';
      info.textContent = data.sun
        ? 'Heute: Sonnenaufgang ' + hhmm(data.sun.rise) + ', Sonnenuntergang ' + hhmm(data.sun.set) + '. Geschaltet wird vom ioBroker – auch wenn kein Gerät offen ist.'
        : data.location === false
          ? 'Für Sonnenauf-/-untergang fehlt der Standort: ioBroker → Einstellungen (System) → Breiten- und Längengrad eintragen.'
          : 'Geschaltet wird vom ioBroker – auch wenn kein Gerät offen ist.';
      sh.appendChild(info);
      const tw = data.twilight;
      if (tw && (tw.set || tw.source)) {
        const ti = document.createElement('div');
        ti.className = 'help';
        ti.textContent = tw.source === 'flag'
          ? 'Dämmerungs-Signal der Wetterstation: jetzt ' + (tw.dark ? 'dunkel' : 'hell') + '.'
          : tw.source === 'lux'
          ? 'Helligkeit jetzt: ' + Math.round(tw.lux) + ' lx (' + (tw.dark === null ? '?' : tw.dark ? 'dunkel' : 'hell') + ').'
          : tw.set
            ? '⚠ Der Helligkeitssensor liefert gerade keinen Wert – „dunkel / hell“ richtet sich nach Sonnenunter-/-aufgang.'
            : '„Wenn es dunkel / hell wird“ richtet sich nach Sonnenunter-/-aufgang (Helligkeitssensor: ✎ → Einstellungen).';
        sh.appendChild(ti);
      }
      const all = document.createElement('label');
      all.className = 'check';
      all.innerHTML = '<input type="checkbox"' + (tm.enabled ? ' checked' : '') + '> Zeitschaltuhr aktiv';
      all.querySelector('input').onchange = e => (tm.enabled = e.target.checked);
      sh.appendChild(all);
      // season (e.g. Christmas lights 01.12. - 06.01.)
      const sea = document.createElement('div');
      sea.className = 'trow season';
      const sOn = document.createElement('label');
      sOn.className = 'check';
      sOn.innerHTML = '<input type="checkbox"' + (tm.season ? ' checked' : '') + '> nur im Zeitraum';
      sea.appendChild(sOn);
      if (tm.season) {
        const mk = (k, ph) => {
          const i = document.createElement('input');
          i.type = 'text';
          i.placeholder = ph;
          i.size = 6;
          i.value = tm.season[k] || '';
          i.onchange = () => (tm.season[k] = i.value.trim());
          return i;
        };
        const bis = document.createElement('span');
        bis.className = 'muted';
        bis.textContent = 'bis';
        const hint = document.createElement('span');
        hint.className = 'muted';
        hint.textContent = 'TT.MM, auch über Neujahr – jedes Jahr wieder';
        sea.append(mk('from', '01.12'), bis, mk('to', '06.01'), hint);
      }
      sOn.querySelector('input').onchange = ev => {
        tm.season = ev.target.checked ? { from: '01.12', to: '06.01' } : null;
        draw();
      };
      sh.appendChild(sea);

      tm.entries.forEach((e, i) => {
        const box = document.createElement('div');
        box.className = 'rule tentry' + (e.enabled ? '' : ' off');
        // days
        const days = document.createElement('div');
        days.className = 'days';
        DAYS.forEach((d, j) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.textContent = d;
          b.className = e.days.includes(j + 1) ? 'sel' : '';
          b.onclick = () => {
            e.days = e.days.includes(j + 1) ? e.days.filter(x => x !== j + 1) : e.days.concat(j + 1).sort();
            draw();
          };
          days.appendChild(b);
        });
        const quick = document.createElement('select');
        quick.innerHTML = '<option value="">…</option><option value="all">täglich</option><option value="work">Mo–Fr</option><option value="weekend">Sa–So</option>';
        quick.onchange = () => {
          e.days = quick.value === 'work' ? [1, 2, 3, 4, 5] : quick.value === 'weekend' ? [6, 7] : [1, 2, 3, 4, 5, 6, 7];
          draw();
        };
        days.appendChild(quick);
        box.appendChild(days);
        // when
        const row = document.createElement('div');
        row.className = 'trow';
        const at = document.createElement('select');
        at.innerHTML = '<option value="time">Uhrzeit</option><option value="sunrise">Sonnenaufgang</option><option value="sunset">Sonnenuntergang</option>' +
          '<option value="dark">wenn es dunkel wird</option><option value="bright">wenn es hell wird</option>';
        at.value = e.at;
        at.onchange = () => {
          e.at = at.value;
          draw();
        };
        row.appendChild(at);
        if (e.at === 'time') {
          // own 24-hour fields: the browser's time input follows the browser language (AM/PM on an English kiosk)
          const [hh, mm] = String(e.time || '07:00').split(':');
          const pick = (max, cur, label) => {
            const s = document.createElement('select');
            s.className = 'tpart';
            s.setAttribute('aria-label', label);
            for (let i = 0; i < max; i++) {
              const o = document.createElement('option');
              o.value = o.textContent = String(i).padStart(2, '0');
              s.appendChild(o);
            }
            s.value = String(Number(cur) || 0).padStart(2, '0');
            return s;
          };
          const h = pick(24, hh, 'Stunde');
          const m = pick(60, mm, 'Minute');
          const set = () => (e.time = h.value + ':' + m.value);
          h.onchange = set;
          m.onchange = set;
          const box = document.createElement('span');
          box.className = 'ttime';
          box.append(h, ':', m, ' Uhr');
          row.appendChild(box);
        } else if (e.at === 'dark' || e.at === 'bright') {
          const u = document.createElement('span');
          u.className = 'muted';
          u.textContent = data.twilight && data.twilight.set ? '(Helligkeitssensor, höchstens einmal am Tag)' : '(ohne Sensor: bei Sonnen' + (e.at === 'dark' ? 'untergang' : 'aufgang') + ')';
          row.appendChild(u);
        } else {
          const off = document.createElement('input');
          off.type = 'number';
          off.step = '5';
          off.value = e.offset || 0;
          off.title = 'Minuten vorher (−) oder nachher (+)';
          off.onchange = () => (e.offset = Number(off.value) || 0);
          row.appendChild(off);
          const u = document.createElement('span');
          u.className = 'muted';
          u.textContent = 'min (−30 = 30 min vorher)';
          row.appendChild(u);
        }
        if (e.at !== 'dark' && e.at !== 'bright') {
          // a condition: switch on only while dark, off only while bright (e.g. 06:00 on / 07:30 off);
          // two ticks, one excludes the other (the other is greyed out)
          const mk = (key, text) => {
            const l = document.createElement('label');
            l.className = 'check cond';
            l.innerHTML = '<input type="checkbox"' + (e[key] ? ' checked' : '') + '> ' + text;
            row.appendChild(l);
            return l.querySelector('input');
          };
          const cd = mk('onlyDark', 'nur wenn es dunkel ist');
          const cb = mk('onlyBright', 'nur wenn es hell ist');
          const sync = () => {
            cb.disabled = cd.checked;
            cd.disabled = cb.checked;
            cb.parentElement.classList.toggle('dis', cb.disabled);
            cd.parentElement.classList.toggle('dis', cd.disabled);
          };
          cd.onchange = () => {
            e.onlyDark = cd.checked;
            if (cd.checked) e.onlyBright = false;
            sync();
          };
          cb.onchange = () => {
            e.onlyBright = cb.checked;
            if (cb.checked) e.onlyDark = false;
            sync();
          };
          sync();
        }
        box.appendChild(row);
        // what
        const row2 = document.createElement('div');
        row2.className = 'trow';
        const act = document.createElement('select');
        // motor lock: the time switch says what it does
        const lockWords = t.type === 'gate' && t.gateKind === 'lock' ? { open: 'Aufsperren', close: 'Zusperren' } : {};
        for (const [v, txt0] of ACTIONS[t.type]) {
          // ventilation: Automatik only with an air quality sensor
          if (t.type === 'vent' && v === 'auto' && !t.aq) continue;
          const txt = lockWords[v] || txt0;
          const o = document.createElement('option');
          o.value = v;
          o.textContent = txt;
          act.appendChild(o);
        }
        act.value = e.action;
        act.onchange = () => {
          e.action = act.value;
          if (e.action === 'stage' && !e.value) e.value = 1;
          if ((e.action === 'level' || e.action === 'position') && e.value === undefined) e.value = 50;
          draw();
        };
        row2.appendChild(act);
        if (e.action === 'stage' && typeof VentLogic !== 'undefined') {
          const sel = document.createElement('select');
          for (const x of VentLogic.stages(t)) {
            const o = document.createElement('option');
            o.value = String(x.n);
            o.textContent = x.label;
            sel.appendChild(o);
          }
          sel.value = String(e.value || 1);
          e.value = Number(sel.value) || 1;
          sel.onchange = () => (e.value = Number(sel.value));
          row2.appendChild(sel);
        }
        if (e.action === 'level' || e.action === 'position') {
          const v = document.createElement('input');
          v.type = 'number';
          v.min = '0';
          v.max = '100';
          v.step = '5';
          v.value = e.value === undefined ? 50 : e.value;
          v.onchange = () => (e.value = Number(v.value));
          row2.appendChild(v);
          const u = document.createElement('span');
          u.className = 'muted';
          u.textContent = '%';
          row2.appendChild(u);
        }
        // gate: closing by time only with a light barrier (same rule as "automatisch schließen")
        if (t.type === 'gate' && e.action === 'close' && !t.autoSafe && t.gateKind !== 'lock') {
          const w = document.createElement('span');
          w.className = 'muted';
          w.textContent = '⚠ Zu wird nur ausgeführt, wenn in der Kachel „Antrieb hat Lichtschranke / Schließkantensicherung“ angehakt ist.';
          row2.appendChild(w);
        }
        box.appendChild(row2);
        // tile with several entries: which ones
        const ents = tileEntries(t);
        if (ents) {
          if (!Array.isArray(e.targets)) e.targets = [ents[0]._e];
          const row3 = document.createElement('div');
          row3.className = 'trow targets';
          for (const x of ents) {
            const l = document.createElement('label');
            l.className = 'check';
            l.innerHTML = '<input type="checkbox"' + (e.targets.includes(x._e) ? ' checked' : '') + '> ';
            l.appendChild(document.createTextNode(x.label));
            l.querySelector('input').onchange = ev => {
              e.targets = ev.target.checked ? e.targets.concat(x._e).sort((a, b) => a - b) : e.targets.filter(n => n !== x._e);
            };
            row3.appendChild(l);
          }
          box.appendChild(row3);
        }
        // footer
        const foot = document.createElement('div');
        foot.className = 'trow';
        const en = document.createElement('label');
        en.className = 'check';
        en.innerHTML = '<input type="checkbox"' + (e.enabled ? ' checked' : '') + '> aktiv';
        en.querySelector('input').onchange = ev => {
          e.enabled = ev.target.checked;
          box.classList.toggle('off', !e.enabled);
        };
        foot.appendChild(en);
        const nx = document.createElement('span');
        nx.className = 'muted grow';
        nx.textContent = e.next ? nextText(e.next) : e.at === 'dark' || e.at === 'bright' ? 'wartet, bis es ' + (e.at === 'dark' ? 'dunkel' : 'hell') + ' wird' : '';
        foot.appendChild(nx);
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'danger';
        del.textContent = 'Entfernen';
        del.onclick = () => {
          tm.entries.splice(i, 1);
          draw();
        };
        foot.appendChild(del);
        box.appendChild(foot);
        sh.appendChild(box);
      });

      const add = document.createElement('button');
      add.type = 'button';
      add.textContent = '+ Schaltzeit';
      add.onclick = () => {
        const last = tm.entries[tm.entries.length - 1];
        const first = ACTIONS[t.type][0][0];
        const second = (ACTIONS[t.type][1] || ACTIONS[t.type][0])[0];
        const ne = { id: 'e' + Date.now().toString(36), enabled: true, days: [1, 2, 3, 4, 5, 6, 7], at: 'time', time: '07:00', offset: 0, action: last && last.action === first ? second : first };
        // same entries as the switching time before (e.g. EG + OG every evening)
        if (last && Array.isArray(last.targets)) ne.targets = last.targets.slice();
        tm.entries.push(ne);
        draw();
      };
      sh.appendChild(add);

      const buttons = document.createElement('div');
      buttons.className = 'buttons';
      buttons.innerHTML = '<span class="grow"></span>';
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.textContent = 'Abbrechen';
      cancel.onclick = close;
      const save = document.createElement('button');
      save.type = 'button';
      save.className = 'primary';
      save.textContent = 'Speichern';
      save.onclick = async () => {
        try {
          if (tm.entries.some(e => !e.days.length)) return toast('Bei jeder Schaltzeit mindestens einen Tag wählen', true);
          if (tm.season && !(/^\d{1,2}\.\d{1,2}\.?$/.test(tm.season.from || '') && /^\d{1,2}\.\d{1,2}\.?$/.test(tm.season.to || ''))) return toast('Zeitraum als TT.MM eintragen, z. B. 01.12 bis 06.01', true);
          if (tileEntries(t) && tm.entries.some(e => !e.targets || !e.targets.length)) return toast('Bei jeder Schaltzeit mindestens einen Eintrag ankreuzen', true);
          let body = tm;
          if (t.pin || tileIds(t).some(id => SV.pinIds && SV.pinIds.has(id))) {
            const pin = await askPin();
            if (!pin) return;
            body = Object.assign({}, tm, { pin });
          }
          await api('timers/' + key, { method: 'PUT', body: JSON.stringify(body) });
          await load();
          toast('Zeitschaltuhr gespeichert');
          close();
        } catch (err) {
          toast('Speichern fehlgeschlagen: ' + err.message, true);
        }
      };
      buttons.append(cancel, save);
      sh.appendChild(buttons);
    }
    draw();
  }

  /** Long press (0.6 s) on an element opens the sheet of the tile; the following click is swallowed. */
  function longPress(el, fn) {
    let timer = null;
    let start = null;
    let fired = false;
    el.addEventListener('pointerdown', e => {
      fired = false;
      start = { x: e.clientX, y: e.clientY };
      clearTimeout(timer);
      timer = setTimeout(() => {
        fired = true;
        fn();
      }, 600);
    });
    const cancel = () => clearTimeout(timer);
    el.addEventListener('pointerup', cancel);
    el.addEventListener('pointerleave', cancel);
    el.addEventListener('pointercancel', cancel);
    el.addEventListener('pointermove', e => {
      if (start && Math.abs(e.clientX - start.x) + Math.abs(e.clientY - start.y) > 10) cancel();
    });
    el.addEventListener('contextmenu', e => e.preventDefault());
    el.addEventListener(
      'click',
      e => {
        if (fired) {
          fired = false;
          e.stopImmediatePropagation();
          e.preventDefault();
        }
      },
      true,
    );
  }

  return { load, open, mark, supports, longPress, active };
})();
