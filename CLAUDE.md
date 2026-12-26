# ioBroker.smartview

ioBroker adapter "SmartView": visualization for the owner's iPhone and Windows touch PC (replacing
the Gira HomeServer app over time). Same web app on HTTP (port 8098: touch PC, VIS-2 iframe) and
HTTPS (8099, own CA: iPhone home screen app with Web Push). Owner asked for floor plans with
switches/buttons on them.

## Layout

- `lib/layout.js` – layout model and validation (`cleanLayout`): pages (`tiles`, `list` or `plan` with
  an uploaded image; plan tiles have x/y in %), optional `showDate`, `hideNav`, `side` (split
  screen), tile types in `TYPES` (data point fields r/w + options), ring (doorbell state/camera/door), push rules. `stateIds()` = what the page reads / may write -
  the server refuses writes to anything else. `LayoutStore`: layout.json + files/ (uploads).
- `lib/certs.js` – own CA (10 years) + server cert (800 days, iOS limit 825, SAN with all local
  IPs/hostnames + publicHost, renewed 30 days before expiry or when an address is new; old names
  kept) in certs.json; `.mobileconfig` profile and DER download for iOS/Windows/Android.
- `lib/push.js` – web-push (VAPID keys + subscriptions in push.json, 404/410 removes the device);
  `triggers()` fires when a rule's condition becomes true (not while it stays true); `fill()`
  replaces {value} (words by role: offen/zu, Bewegung/Ruhe, Alarm/OK).
- `lib/server.js` – HTTP + HTTPS servers sharing one handler; app files, /zertifikat (lib/pages.js),
  manifest (start_url carries ?key), /api (layout, objects/values for the picker, cameras, upload,
  push), /files, /cam/<livecam channel>.jpg|.mjpeg proxied from livecam's snapshotUrl/mjpegUrl
  states (no mixed content on HTTPS), /ws (init with states + writable list, state pushes, set).
  Access key: ?key= once -> HttpOnly cookie.
- `main.js` – subscribes layout + push rule data points, `stateInfo` (val/ack/ts + type/role/unit/
  states/min/max), writes commands with the object's type (ack=false), push rules, push.message.
- `www/` – vanilla JS: `app.js` (render, `renderPageInto` for main and side panels, tiles, list rows,
  plan markers, control sheet, cameras by single image polling, ring overlay, menu with push enable), `edit.js` (edit mode: tile/page dialogs, plan upload,
  tap to add marker, drag to move, settings with ring + push rules), `picker.js` (same object
  browser as ioBroker.logik), `icons.js` (own SVG line icons), `sw.js` (push + notificationclick).
- `lib/intercom.js` – `IntercomProxy`: livecam's intercom inside SmartView (layout `ring.intercom` =
  'livecam.N'; livecam address + key taken from its `cameras.*.snapshotUrl` states). One upstream ws
  to livecam /ws per browser on `/intercom/ws` (livecam must know who answered), `/api/intercom/
  history[/<id>.jpg]` passthrough. WebRTC audio flows browser <-> livecam directly.
  `lib/tones.js` is a copy of livecam's (keep in sync), served as `/tones-engine.js`;
  `www/intercom.js` = call screen (answer/reject/hang up/door), ring tone from livecam's `view`
  message, missed badge, call list, per-device ring tone switch.
- `lib/users.js` – optional users (0.6.0): users.json (scrypt hash, sessions = cookie `sv_session`,
  kept until logout/password change/delete), rights admin / pages / control / intercom, login rate limit.
  `layoutFor()` filters the layout per user; server.js checks everything (layout, ws read+write per
  connection re-checked via `_version`, cameras, timers, intercom, admin-only editor APIs). No users =
  open as before; instance option `usersOff` = emergency (forgotten password). `www/users.js` = login
  form, menu entries, management dialog.
- `lib/timers.js` – `Timers`: time switches per tile in timers.json (`page/tile` keys, not in the
  layout so they work without edit mode), weekdays, fixed time or sunrise/sunset ± min (`lib/sun.js`
  copied from ioBroker.logik, location from system.config); tick every 15 s, fires once per day up to
  5 min late, passed times are not caught up at start. `main.fireTimer` writes like the buttons
  (invert, switchState, closed100). API `GET /api/timers`, `PUT /api/timers/<page>/<tile>`, ws
  `{type:'timers'}`. UI `www/timers.js` (editor, ⏰ badge, long press -> sheet with ⏰ button).
- `lib/homekit.js` (0.13.0) – link to homekit-easy (0.4.0+): tile `homekit` = device type there (`CHOICES` per
  tile type), `hkId` = linked existing device (imported), else id `sv-<page>-<tile>`. `devicesFor()` (duplicate
  labels get the page name), `toTile()` for the import. main.js `syncHomekit()` after each layout save, at start
  and when `system.adapter.homekit-easy.N.alive` turns true (sendTo 'sync', also once with [] after the last tick
  is gone); `/api/homekit`, `/api/homekit/devices`. Editor: `homekitField()`, `importHomekit()` (+ Kachel).
  0.13.1 (`common.messagebox`): messages only from homekit-easy.N: `tiles` (`homekitTiles()`), `link` {tiles} ->
  `linkTiles()` ticks them, saves the layout, broadcasts, syncs (owner asked for "Aus SmartView" in homekit-easy).
- Energy tile (0.14.0): type `energy` {instance 'energie.N', show flow|stats}; `state` is always forced to
  `<instance>.live` (JSON of ioBroker.energie, subscribed like any read state). `www/energy-view.js` = copy of
  energie's `www/render.js` (keep in sync). `energyTile()` builds the SVG once and only updates it (refresh()
  would restart the animation otherwise); sheet `energySheet()` with day chart via `/api/energy/day` ->
  sendTo energie 'day' (only for instances of tiles the user can see).
- `www/vendor/` – pdf.js 4.10.38 legacy build (pdf.min.mjs + worker, Apache-2.0), copied from
  pdfjs-dist on purpose: the npm package pulls the native optional @napi-rs/canvas onto the ioBroker
  host. `edit.js` `pdfToPng()` renders the chosen PDF page (~3000 px, <= 16 MP for iOS) and trims
  white margins, then uploads it as PNG.
- `test/` – `node --test`; `fake-iobroker.js` (adapter-core stub, demo house with KNX/Shelly/livecam
  objects); units (layout, push rules, certificates incl. TLS with the CA) and adapter (API, ws,
  write permission, push rule, camera proxy, upload, https, access key). Browser checks with
  Playwright are in the scratchpad, not in npm test.

## Status

- 0.2.0: owner showed their Gira HomeServer QuadClient (menu of area buttons, room pages as rows with
  EIN/AUS + status lamp, right half with tabbed panels for cameras/intercom and weather, multi-value
  weather tiles, date in the header). The owner likes SmartView's own look too, so everything from it is
  optional: list pages, `page` and `multi` tile types, `showDate`, `hideNav` (back button to the first
  page), `side` panels (touch only; those pages leave the page bar). Defaults keep 0.1.0's look.
- 0.1.0: built and checked in headless Chromium (desktop + phone viewport) against the fake house.
  Not yet on the owner's ioBroker / iPhone: real push delivery via Apple, iOS profile install and
  trust, standalone app behaviour are untested.
- 0.3.0: owner wants to move the touch PC from livecam's camera wall to SmartView, so the intercom
  (ring tone, answer/talk, door, call list) was added via livecam. Checked end to end in the scratchpad:
  real livecam CamServer + Intercom, fake 2N over SIP, Chromium with fake mic through SmartView.
  Background: on the touch PC the camera wall sometimes did not ring after long idle times; suspected
  Edge sleeping tabs (owner got Edge/kiosk settings), Windows only turns the monitor off.
- 0.3.1 field: "Keine Sprechstelle" toast appeared while editing (Intercom.sync used the draft, the
  server only knows the saved layout); gone after saving. Fixed + `intercomTarget()` now also tries
  the objects and the instance settings (port, same host), logs what is missing, caches 60 s.
- 0.4.0: owner asked for a time switch with weekdays and astro on every switch/dimmer/blind.
- 0.5.0: owner asked for a real heating control: thermostat tile = room controller (setStatus, humidity,
  mode + modeStatus with KNX HVAC defaults or `modes` texts or common.states, heating bool or valve %,
  window, min/max). Only state and mode are writable.
- 0.6.0: owner asked for users so not everybody can edit (✎) or see everything. Push still goes to
  all devices (not per user yet).
- 0.7.0: owner's iPhone belongs to the company, no own certificates allowed -> push rules also via the
  telegram adapter (layout `telegram` {instance, users, ring}, rule `via` all/app/telegram; sendTo
  'send' with HTML text + link to SmartView; ring = camera jpg as Buffer type photo; `tgSend` resolves
  null after 15 s if the adapter does not answer). Owner wanted both (app push + telegram).
- 0.8.0: owner still wanted real Web Push on the company iPhone -> optional Let's Encrypt certificate from
  the acme adapter (instance option `certCollection`; read from `system.certificates`
  native.collections[id] {key, cert, chain, domains, tsExpires, staging}; https links use the cert's
  domain; objectChange -> `server.updateCertificate()` = setSecureContext, no restart). Suggested
  route: DuckDNS name with the LAN IP + acme DNS-01 (no port forwarding); router DNS rebind exception.
- 0.8.1 field: "Timers is not defined" on the PC via the duckdns name - app.js started before the later
  scripts had loaded (fetch answered while timers.js was still downloading); now starts on
  DOMContentLoaded (reproduced with a delayed timers.js in Playwright).
- 0.8.1 field, confirmed: Web Push works on the owner's company iPhone with the Let's Encrypt route
  (DuckDNS name -> LAN IP, acme DNS-01 DuckDNS, collection "Donauschwabe" - case matters).
  Pitfalls seen: acme still had its example collection and staging on; a stored staging account gave
  "KeyID header contained an invalid account URL" -> deleting/re-creating the acme instance fixed it.
  The company iPhone could not reach https on 8099 (http 8098 worked) -> HTTPS port 443 solved it.
- 0.9.0: owner asked for WhatsApp too -> whatsapp-cmb adapter (CallMeBot, text only): layout `whatsapp`
  {instance, phone, ring}; push rules have `channels` {app, telegram, whatsapp} (old `via` migrated in
  `channels()`); links in messages via `appLink()` (https when the acme certificate is in use).
- 0.10.0: owner shows a window status table in VIS-2 (basic HTML widget fed by a script state
  javascript.0.FensterUeberwachung.OverviewTable) -> tile type `html`: read-only, rendered in a shadow
  root (styles stay inside), `safeHtml()` strips scripts/handlers/frames/forms/javascript: URLs since
  SmartView can switch things. Auto height, max 720 px (size l = full width). 0.11.2 field: VIS symbols
  missing -> img src "/…" or relative are rewritten to `web/…`, server proxies image files only from the
  first ioBroker web instance (`webBase()`, 127.0.0.1:port), SVG with a no-script CSP.
- 0.11.0: owner asked to build the window table without a script -> tile type `windows` (rows {label,
  state, tilt, invert}; tilt contact wins, then contact; "seit …" from the newest lc of both, refreshed
  every 30 s; tile alert when one is open). The HTML tile stays for other scripts. 0.11.1: own icons
  win-closed / win-tilt / win-open per state (owner asked).
- 0.12.0: owner asked to move tiles after creating them -> `Editor.sortable()` (edit mode, tile grid and
  list rows): mouse drags after 8 px, touch after a 350 ms hold (a quick swipe still scrolls), DOM reordered
  live, page.tiles sorted on drop; `justDragged()` swallows the click after a drop. Checked in Playwright.
  Field: owner re-added the home screen icon via the DuckDNS name; test push and rule push from a data
  point both arrive on the company iPhone (push is enabled in the app menu, not in iOS settings).
- 0.13.0: owner asked for "auch homekit easy" so devices are not entered twice (and the other way round for
  people who started with homekit-easy). Checked in Playwright with the real homekit-easy DeviceStore.
- 0.14.0: owner asked for a PV display "like energiefluss but better and simpler" -> new adapter
  ioBroker.energie + this tile. Checked in Playwright with the real energie adapter in a second process.
- 0.15.0: owner: blinds up/down reversed, plan symbols too big for a site plan, wall lamp symbol. Blind on a
  boolean data point (KNX 1-bit up/down) used to get 100/0 -> setValue made both false; now false = up / true =
  down (client `blindWrite` by the state's type, main.fireTimer by meta type); `closed100` is labelled
  "Auf/Ab umdrehen" and also swaps the boolean. Plan pages: `markerSize` xs|s|m|l (CSS .plan.ms-*). Icons
  walllamp, ceiling, lantern.
- 0.15.1: owner asked to rotate all symbols -> tile `rotate` (degrees, 45° steps in the dialog), `tileIc(t)`
  renders every tile/row/marker/sheet symbol rotated; preview on the selected symbol in the picker.
- 0.16.0: owner: moving only goes left/right, wants free placement -> tile pages `free` + `cols` (3-12), tiles
  `gx`/`gy`; app.js `freeSpan()` (heading full width, html/windows/energy 2 or all, w/l 2, l 2 rows),
  `layoutFree()` (first free cell for tiles without/with clashing place; dropped tile keeps its place),
  edit mode shows empty `.cell`s (+1 row); drop on a cell = move, on a tile = swap. Narrow screens
  (`freeNarrow`: column < 105 px) fall back to the normal grid ordered by row/column.
- 0.17.0: owner wanted the parts of the energy view as separately movable tiles -> energy `show`
  flow|stats|today|chart; chart tiles load `/api/energy/day` at most every 5 min.
- 0.17.2 field: moving tiles did not work on the owner's Windows touch PC (long press = right click there,
  suspected) -> grip `.dragh` (app.js `dragHandle()` in fillTile/fillRow/energyTile, edit mode only, touch-action
  none) starts the drag at once for every pointer type; the long press stays for the rest of the tile.
- 0.17.3 field: owner used the mouse on a normal PC. A tile grabbed at its range slider (dimmer) never moved (the
  input takes the pointer), camera <img> can start a native drag -> in edit mode inputs/buttons/img/flow svg get
  pointer-events none (the tile gets click and drag), dragstart prevented.
- 0.18.0: owner asked for push rules with "longer than" / "and" or a link to logik -> rule `delay` (minutes) and
  `and` {state, cond, value}; main `checkRules()`/`evalRule()` (fires when both become true, after the delay only
  if it stayed true; timers per rule, `resetRules()` after each resubscribe - nothing sent for already true rules).
  logik 0.4.0 has a `notify` block writing JSON {title, text} to smartview.N.push.message.
- 0.19.0: owner asked for awning/blind wind+rain protection with lock (shown) and a gate tile. Blind options `kind`
  (blind|awning: texts Einfahren/Ausfahren), `windAlarm` (+ `windMin` threshold for speeds), `rainAlarm`, `protect`
  up|down|none, `lockTime` + `lockUnit` (min|s). main `checkProtection()` (after resubscribe and on alarm changes):
  alarm -> `driveSafe()` once (force) and lock; alarm gone -> lock until lockTime; `setValue` rejects locked
  state/stop unless `force`; locks pushed as {type:'locks'} with `left` ms (client counts with its clock).
  Gate tile: gateMode separate|single, single level|impulse, impulse for separate, stop, posOpen/posClosed,
  confirm; client `gateStatus()`/`gateCmd()` ("schon offen/zu" -> nothing sent; impulse + unknown -> ask);
  ws {type:'pulse', id, ms} writes true then false (force).
- 0.20.0: owner wanted every tile resizable and floor plans adjustable / several on one page. Tiles `sw`/`sh`
  (columns 1-12, rows 1-8; empty = default by type/size): `freeSpan()` honours them, `sizeTile()` sets span +
  height (min-height for content tiles html/windows/energy/planview), normal grid `applySizes()` clamps to the
  real column count (phone 2). Edit mode grip `.sizeh` ◢ (sortable listener with stopImmediatePropagation).
  Tile type `planview` {target: plan page id}: `planTile()` renders the plan with markers (`renderMarker(.., inTile)`,
  click stops propagation; in edit mode markers inert), with own height the plan is fitted. Pages `hidden`.
- 0.21.0: owner's wallbox (Siemens VersiCharge, so far only in evcc) -> new adapter ioBroker.versicharge + surplus
  charging in energie 0.4.0 + tile type `wallbox` {state power, status, plugged, energy (session kWh), mode (w,
  energie.N.wallbox.mode), ctrl (energie's control text), current (w)}; options `charger` 'versicharge.N' / `instance`
  'energie.N' fill empty fields (or those of another instance) in `fillWallbox()` on save. app.js `wb*` helpers:
  big = power while charging else mode; line = control text while not charging; sheet with mode buttons, − / + current
  only in mode manual (else energie would overwrite it); mode buttons on the tile only when size l or sh >= 2.
  Icon `charger`. Checked in Playwright; not yet with the real wallbox.
- 0.21.1: owner asked to see on the tile when the car is limited by the heat pump (energie 0.5.x). `wbLimited()` =
  ctrl text mentions Wärmepumpe/Bezugsgrenze -> the line shows the ctrl text also while charging, class `wblim` (orange).
- 0.22.0: owner asked for camera symbols on the plan with hover preview + click large, and buttons on the plan to
  show/hide trades (light, blinds, fire, ...) because the plan gets too busy. Tile field `layer` (layout `LAYERS`,
  '' = auto); app.js `tileLayer()` (dialog value, else `LAYER_TYPE`, else `LAYER_ICON` by symbol, else sonstiges),
  `layerBar(page, small)` (only layers in use, >= 2; on the plan page in .plantools, small overlay in planview tiles),
  hidden set per page in localStorage `sv.layers.<page>`, `applyLayers()` updates all views; CSS
  `.marker.lhidden:not(.alert)` = markers in alarm stay visible. `camPop()` = fixed preview (single image polling via
  camimg) on pointerenter with pointerType mouse, removed on leave/click/renderPlan. Editor field "Ebene im Lageplan"
  only on plan pages. Checked in Playwright.
- 0.23.0: owner's window contacts (MK): tilted = one contact open while the "closed" contact is still closed, open =
  both open; other installations differ -> windows rows `logic` tilt (default, old behaviour) | both | table + `map`
  (4 letters z/t/o for: both closed, only 1 open, only 2 open, both open), `invert2` for contact 2. app.js
  `windowStates()`; editor `windowsField()` (table only shown for logic table, new rows copy the previous row's wiring).
- 0.23.1 field: in the free grid an energy tile (content height, 1 row) made row 1 as tall as itself -> dead space
  beside it without cells. Now AUTO_H tiles without `sh` get align-self start + min-height --th, `watchRows()`
  (ResizeObserver) measures their natural height, stores the rows in `autoRows` (WeakMap per tile object, not saved)
  used by `freeSpan()`, and re-renders page + side once when that changes (not while a tile is dragged).
- 0.23.2: owner did not know how to remove a data point picked by mistake (emptying the field worked, but was not
  obvious) -> `stateField()` has a ✕ button (`.clearbtn`, only visible with a value) that empties the field.
- 0.24.0: owner asked for heating circuits to switch within one heating tile (as many as wanted, tile stays small) and
  whether the tile is for single-room control (yes). Thermostat options `circLabel` + `circuits` [{label, state,
  setStatus, status, humidity, mode, modeStatus, heating, window}] (max 12; stateIds: same r/w as the tile's own fields).
  app.js `thermoCircuits()` (own fields = circuit 1), `thermoCur(t)` = tile merged with the chosen circuit (index per
  device in localStorage `sv.circ.<id>.<label>`), used by tile/row/marker/sheet/plus/minus/mode; `circSwitcher()` ‹ › on
  the tile (replaces the label line), chips in the sheet, ⇄ in list rows; `circSwitch()` re-renders. Editor
  `circuitsField()`. Checked in Playwright.
- 0.24.1 field: mode buttons were built from the modeStatus data point's states when set - with the Ochsner the status
  codes differ from the mode codes, so buttons sent wrong values ("schaltet wirr"). Now `thermoModes()` only uses
  `modes` texts or the `mode` data point's states; highlight = `thermoModeKey()` (value of `mode`); `thermoMode()`
  shows modeStatus with its own states (row labelled "Status"). Circuits have their own `modes` (FBH 4 = Normal,
  radiators 2 = Normal).
- 0.24.2 field: still gaps between camera rows - a content tile with an own height (`sh`) only had min-height, taller
  content (the owner's HTML/windows list) stretched the rows it spans. Now `sizeTile()` gives AUTO_H tiles with `sh` a
  fixed height + class `fixh` (overflow hidden; .htmlhost / .wlist scroll, energy flow svg scaled to fit).
- 0.25.0: owner asked that the display turns on when it rings -> `www/screen.js` (`Screen`): per device
  localStorage `sv.screenOff` minutes (menu cycles 0/1/2/5/10/30/60, "jetzt ausschalten"), black `.screenoff` overlay
  (z-index 1000; pointerdown swallowed, wake on click so the waking tap switches nothing), not while a ring/call
  overlay is open or in edit mode; screen wake lock while awake, released when dark, requested again on ring
  (`Screen.ring()` from `checkRing()` and intercom.js `update()`); without the feature the ring lock is released after
  3 min. A browser cannot reliably switch on a monitor Windows turned off - recommended: Windows display off "never".
  Checked in Playwright (tap does not switch the tile below, ring wakes, off ignored while ringing).
- 0.26.0: owner asked that SmartView adapts to any browser/resolution -> tile page option `fit` width|screen +
  `designW` (320-4000, editor "Breite dieses Bildschirms übernehmen"): `fitWidth(page)` (not on the phone, not while
  editing), grid `.fit` with fixed width + CSS `zoom` (`applyFit`, again on resize; screen = also fits the height of
  #main), fixed --th/columns; `freeNarrow` uses designW; `watchRows` divides the rect by `grid._zoom` (Chromium's
  standardized zoom reports zoomed rects). Same time: full screen left when the tablet locks -> `Screen.fullscreen()`
  remembers the wish (localStorage `sv.fullscreen`), first tap afterwards only re-enters full screen (pointerdown
  swallowed, request in click); an exit without a visibility change within 2 s (Esc, back) clears the wish.
  Both checked in Playwright.
- 0.26.1: owner missed the option on floor plan pages -> `fit`/`designW` also for plan pages: `.plan.fit` gets
  width designW + CSS zoom (`applyPlanFit`: frame width / designW, screen = also the height left below the frame top,
  times the −/+ planZoom), so the symbols scale with the plan. Checked in Playwright (symbol = 3.14 % of the plan at
  every size, clicks still switch).
- 0.26.2: owner: "bei allen Arten von Ansichten" -> list pages too (`.list.fit`, same `applyFit`); fit is now kept for
  every page type. Screen mode keeps 10 px spare and floors the zoom (a 6 px scroll bar came back with lists).
- 0.26.3: owner: blind percent reversed (100 % = open) while up/down was right -> blind option `posInvert` ("Prozent
  umdrehen"): percent means 100 = closed when `closed100 XOR posInvert` (app.js `pctClosed100()`, main driveSafe/
  fireTimer, homekit.js sends the effective closed100); the boolean up/down still follows `closed100` only.
- 0.26.4: homekit-easy 0.4.2 got an up/down field `move` for blinds; a boolean blind state is treated as up/down there.
  homekit.js sends `moveInvert` when `closed100` is ticked, import of a move-only device -> tile state = move.
- 0.27.0: owner asked (as options) for several contacts per area ("Küche 1 offen"), showing only open ones (all closed =
  heading only) and other ideas -> windows rows `group` (stored only when set), tile options `onlyOpen`, `warnMin`
  (min, row class `long` + ⚠), `warnWhen` (read state, `windowsWarn()`: true and something open/tilted -> header
  badge `warnText`, rows `warnnow`, tile alert), `warnText`. app.js `windowEntries()` (groups: worst status, detail =
  open/tilted members, ts = since the first one opened). Checked in Playwright.
- 0.28.0: owner asked for an alarm tile with PIN protection (also for doors, on all tiles) and the suggested window
  messages. `lib/pin.js`: PIN only as scrypt hash `pinHash` in the layout; browsers get `pin: true` (`publicLayout()`
  on GET/PUT /api/layout), the editor sends digits (new), true (keep, `resolvePins()` copies the old hash) or nothing;
  server `_pinOk()` checks every ws set/pulse to a data point of ANY protected tile (`protectedIds()` +
  `tileWriteIds()`), replies {type:'pin', result need|wrong|locked}; `PinGuard` 5 wrong per address -> 5 min lock.
  No timers for PIN tiles until 0.60.0 (now saved with the PIN, see there). Client `withPin()`/`askPin()` (pad + keyboard,
  PIN cached 20 s per data point), wrong PIN restores the previous state. Tile type `alarm` {status, command, alarm,
  error, valueOff/Arm/Home, area -> `fillAlarm()` for NOX}. Window logic moved to `www/winlogic.js` (page + adapter);
  windows option `notify` -> main `checkWindows()` (on state changes + every 30 s; once per opening / per warning,
  nothing for what is already open at start) -> `notify()` app push + Telegram + WhatsApp. Checked in Playwright.
- 0.29.0: owner asked for several areas per alarm tile (like heating circuits) and, as a must, "scharfschaltbereit" and
  which detectors are open / triggered -> alarm states `ready`, `openText`, `alarmText` (NOX 0.1.7: areas.N.ready /
  openInputs / alarmInputs, filled by `fillAlarm()`), options `areaLabel` + `areas` [{label, area, status, command, …,
  values}] (each filled; stateIds/tileWriteIds include them). app.js `ALARM_KEYS`, `alarmAreas()`, `alarmCur()` (reuses
  circIndex/circSwitch/circSwitcher), `alarmLine(t, c, a)` (ALARM + detectors / ALARM in other area / not ready + open /
  ready / error), `alarmElsewhere(t)`; arming a not-ready area asks (confirm). Editor `alarmAreasField()`. Playwright.
- 0.29.1: owner: "bei der SPC auch" -> spc-edp 0.2.0 has areas.N.ready/openInputs/openCount/alarmInputs; `fillAlarm()`
  maps an spc-edp area (mode/setMode/triggered, no error state, values 0/3 and home 1 = part set A).
- 0.30.0: owner asked for a tick to make the alarm tile display only / switchable and to switch detectors off and on.
  Alarm options `control` (without: no buttons AND stateIds/tileWriteIds give no write ids for alarm tiles -
  `alarmWrites()`), `showDetectors` -> on PUT /api/layout server calls main `fillDetectors()` (async, before
  resolvePins/save): per area `detectors` [{label, open, deact}] from `<inst>.inputs.*.area` (NOX, deact =
  inputs.N.deactivated) or `<inst>.zones.*.area` (SPC, no deact); read always, deact writable with control (PIN
  protected via tileWriteIds). Sheet `alarmDetectors()` (offen/zu/abgeschaltet + Abschalten/Einschalten), info row
  "Abgeschaltet". PIN cache is now one {pin, until} for 20 s (several detectors = one PIN). Checked in Playwright.
- 0.31.0: owner asked for a tile for ioBroker.sonos-radio so its page need not open -> tile type `radio` {station (w),
  playing (w), volume (w), title, group, online; `roomLabel`, `rooms` [{label, station, …}] max 12}; layout `fillRadio()`
  fills the rest from `<inst>.rooms.<id>.station`. app.js `RADIO_KEYS`, `radioRooms()`/`radioCur()` (circIndex/circSwitch
  like alarm areas), sheet: station buttons from the station state's common.states, Stopp (playing false), volume ±5 (±2 since 0.31.5, owner asked).
  Grouping stays on the sonos-radio page. Checked in Playwright with fake states; not with real Sonos.
- 0.31.1: owner wanted a surveillance camera symbol for the site plan (the photo camera looked like a camera) -> icons
  `cctv` (default for camera tiles) and `dome`, both in layer kamera.
- 0.31.2: owner: PIN was not asked the second time ("eigentlich nicht gut") -> no PIN cache at all, `withPin()` asks
  before every protected command (also each detector).
- 0.31.3 field: owner saw setpoint 10 after "only hovering" over + (heating + floor heating). Hover writes nothing
  (checked in Playwright); but `thermoStep()` took an unknown/empty setpoint as 0 -> +0.5 clamped to min 10. Now it uses
  shown setpoint, else command, else feedback (comma strings parsed), else toast and no write. Cause in the field
  (which data point was empty) not confirmed.
- 0.31.4 field: log "warmwasser_soll ... value 10 less than min 35" (owner's own Ochsner data point, likely in a heating tile
  with min 10 for the rooms). `thermoStep()` clamps to the narrower of tile and data point limits; if they contradict
  (tile 10-30, data point 35-60) the data point's own range wins.
- 0.32.0: owner asked for a magnet contact symbol on the site plan (red open, orange tilted, optionally gone when closed) and
  a dehumidifier / air conditioner tile. Tile `contact` {state, tilt; invert, invert2, logic, map, hideClosed}: app.js
  `contactStatus()` = WinLogic.states with one row, tileState 'warn' (new orange class on tile/row/marker; contact markers
  filled red/orange), marker class `chide` (`contactHidden()`, never in edit mode). Tile `climate` {state, status, target,
  temp, humidity, mode, fan, alarm (w: state/target/mode/fan); climKind dehum|ac (icon dehum/aircon, step 5 / 0.5),
  invert, step, min, max, modes, fans}: `climChoices()` (own texts or data point states), `climStep()` reuses
  thermoStep, timers on/off (www + lib/timers ACTIONS, main.fireTimer like switch). Icons contact, dehum, aircon.
  Pitfall: classList.toggle(x, undefined) toggles - always pass a boolean. Checked in Playwright.
- 0.33.0: owner asked for the dehumidifier to switch on above a humidity and run down to the set value, with humidity and
  temperature of several rooms and the mean as threshold -> climate options `sensors` [{label, humidity, temp}] (read
  only), `auto`, `autoOn`, `autoOff` (0-100, autoOff < autoOn). main `checkClimate()` (after resubscribe and on changes of
  `climIds`): mean of the rooms' humidity (else the tile's own), zone high/mid/low per tile (`climZone`), acts only when the
  zone changes (also once after start), only if the device is not already in that state -> manual switching in between
  stays. app.js `climMean()`, tile shows "Ø 64 %", sheet rows per room + Mittelwert + Automatik. Checked in Playwright.
- 0.34.0: owner asked for several outside temperatures / humidities next to the clock -> layout `header` [{label, state,
  unit, decimals}] (max 8, read only, in stateIds), `#hvals` before `#clock` (hidden on the phone like the clock),
  app.js `renderHeader()` (in render() and refresh()), editor `headerField()` in the settings dialog. Checked in Playwright.
- 0.35.0: owner asked for a "leave home" button (all lights off, optionally blinds down, heating lower, alarm armed) and
  more ideas -> tile `leave` {lightsOff, blindsDown, heatMode, alarmArm (alarm tile id), radioOff, climateOff}, no own
  data points (commands go to other tiles' ids, already writable; their PINs apply). app.js `leavePlan()` (lights =
  switch/dimmer with `tileLayer()` licht and on; blinds 0 / awnings 100 via closed100/pctClosed100, locked ones skipped;
  thermostat modes incl. circuits; alarm areas with valueArm when control; radio/climate on -> off; open windows from
  windows/contact tiles as warning), sheet = summary + button, `leaveRun()` asks one PIN for all protected ids
  (`sendNow()` split from `send()`). Icon `leave`. Checked in Playwright.
- 0.36.0: owner wanted all four suggested extras -> scenes run in the adapter: `www/scenelogic.js` (UMD like winlogic,
  `plan(tile, tiles, st, {locked, dark})` -> {groups, now, later, warn, alarm}; page = preview, adapter = execution).
  leave options `delayMin` (blinds + alarm into `later`), `notify`, `external`; new tile `arrive` {alarmOff, heatMode,
  lights [tile ids], onlyDark, blindsUp, notify, external}. Server ws {type:'scene', page, tile, pin}: tile from the
  user's view (layoutFor), control right, one PIN checked against every protected tile involved (reply {type:'pin',
  scene}), `runScene()` with allowed = the user's write ids. main `runScene()` (pending timers per key; arrive cancels all,
  same key re-run cancels; alarm armed check after delay + 90 s -> warn/notify), `sceneStates()` creates/deletes
  `scenes.<page>_<tile>` buttons (external, no PIN!), `isDark()` from lib/sun.js. Tests shorten via `sceneMinute` /
  `sceneCheckMs`. Checked in Playwright and an adapter test.
- 0.37.0: owner asked for an FC20 fire panel tile -> type `fire` {alarm, alarmText, preAlarm, fault, faultText, disabled,
  disabledText, lastMsg, connection (r), reset, silence (w); panel 'fc20-cerberus-bacnet.N' -> `fillFire()` (empty fields or
  those of another FC20 instance), control, showDetectors, detectors [{label, state, alarm, fault, off, mode}]}. Writes
  only with control (`fireWrites()`, like alarm). main `fireDetectorsOf()` (objects.melder.*.state, sorted by name) on
  PUT /api/layout; `/api/energy` lists `fc20` instances for the editor (`fc20Field()`). app.js `fireInfo()` (ALARM >
  Voralarm > Störung > keine Verbindung > Abschaltung > Ruhe), `fireModes()` (off 12/0, on 11/1 from the mode's states),
  `fireDetectors()`; reset and switching a detector off ask first. Checked in Playwright + adapter test; not on the real FC20.
- 0.38.0: owner asked to choose lights / blinds and add ioBroker data points (also for arrive) -> leave `lightTiles`,
  `blindTiles` (empty = all), arrive `blindTiles`; both `extra` [{label, state, value, group light|blind|other}] (light/blind
  go with their tick, blind ones delayed; empty value: light false/true, blind true/false for leave/arrive; other only with
  a value). Extras are not in stateIds (page cannot write them); server `_scene` adds them to `allowed` for that button.
- 0.38.1: owner asked "und oder" -> `lightsFrom` / `blindsFrom` both (tiles + extra, default) | points (only extra).
- 0.39.0: owner asked to rename the window overview's texts ("alle Lichter sind aus"), own symbols, symbols only when on ->
  windows options `wordOpen/Tilt/Closed/All`, `iconOpen/Tilt/Closed` (ICONS or win-*), `openColor` bad|on (on = yellow, tile
  state 'on' instead of 'alert'). `WinLogic.words(t)`, `entries(list, words)`; app.js `winIcon()`; main window messages
  use the words. Checked in Playwright.
- 0.40.0: owner asked for closing the gate after some time, "only when a light barrier exists" -> gate `autoClose` (min),
  `autoSafe` (required tick: drive has light barrier / safety edge), `barrier` (r, true = interrupted, `barrierInvert`),
  `autoNotify`. main `checkGates()` (timer from the moment status = open, cleared when not; one close via `gateClose()` like
  the Zu button; barrier interrupted -> `due`, closes when free; 2 min later warn/notify if not closed). `gateMinute` /
  `gateCheckMs` for tests. Adapter test.
- 0.41.0: owner had the same tile twice (overview + plan) with diverging values / settings -> tile type `ref` {ref
  'page/tile'}; `www/reflogic.js` (UMD) `resolve()` = original's fields + own id/x/y/gx/gy/sw/sh/size/device/layer/rotate/
  label, `_ref` = original key, no homekit; `resolveAll()`. Client: `SV.raw` (editor draft, links stay links) vs `SV.layout`
  (resolved view); timers (`keyOf`), blind locks and scene runs use `_ref`; edit mode / missing original = placeholder.
  Server/main: stateIds of `RefLogic.resolveAll(view)` (only originals the user can see), PIN via the original's pinHash;
  server automations iterate the raw layout, so links never act twice. Tests + Playwright.
- 0.42.0: owner will need "Nicht stören" without ring tone at the intercom -> states `ring.dnd` (switch, io-package) and
  `ring.dndActive`; layout ring `dndFrom`/`dndTo` (HH:MM, over midnight) + `dndQuiet` (no Telegram/WhatsApp ring messages).
  main `dndInfo()` {on, manual, window, from, to}, `checkDnd()` every 30 s + after resubscribe -> server `dndChanged()`
  broadcast {type:'dnd'}; init carries `dnd`; ws {type:'dnd', on} (control right) -> `setDnd()`. Client `setDnd()` (🔕
  `#dndMark`), menu `dndMenuItem()`, intercom.js `ring()` silent while `SV.dnd.on`, `dndChanged()` stops a running tone.
  The picture still shows. Adapter test + Playwright (menu, mark).
- 0.43.0 field: the monitor stayed off when it rang (Windows had switched it off; a touch wakes it) -> `GET /api/ring`
  {ringing, dnd} (access key only, no user session; main `ringing()` from liveStates, ring state now always subscribed)
  + `tools/monitor-wecker.ps1/.cmd` (polls every 1 s, mouse_event +1/-1 px and SetThreadExecutionState on the rising
  edge, skipped while dnd unless `$WakeDuringDnd`). Not yet tried on the owner's touch PC.
- 0.44.0: owner wanted a push when washer / dishwasher (Home Connect, cloud adapter is fine for them) and dryer (no Home
  Connect -> Shelly plug) are finished, shown as Aus/Läuft/Fertig, several in one tile -> tile `appliances` {devices
  [{label, icon washer|dryer|dishwasher|oven|socket|bolt, kind power|state, state, onW, offMin | runAt, doneAt, remain}],
  notify, onlyActive, doneHours}. `www/applogic.js` (UMD: `reading()`, `matches()` like hpOff - texts contained, numbers exact,
  `remaining()`); main `checkAppliances()` = state machine per `page/tile/index` in `appMem` (appliances.json in the data dir):
  power needs 1 min >= onW to start (anti-crease turns), done after offMin below; state: run while runAt, done if then doneAt
  else off (cancelled), done -> off when neither (door opened); done ends by tap (ws {type:'appAck', key}, only tiles of the
  user's view), new run or doneHours; messages `notify(…, tag app-<key>)` (own tag so they do not replace each other); server
  init `apps` + broadcast {type:'apps'}. Client `appEntries()`/`appliancesHtml()` (rows reuse .win styles), `refreshApps()`,
  `tilePage()`. `appSec` shortens the second in tests. Adapter test + Playwright. Not yet with the owner's devices.
- 0.45.0: owner asked to choose the alarm areas of leave/arrive, a cooler symbol, and noted the data point trigger has no
  PIN -> option `alarmAreas` (indexes into [alarm tile, ...areas], empty = all; editor kind `alarmareas` = checkboxes
  redrawn when the alarm tile select changes), arrive `extAlarm`: `SceneLogic.plan(..., {external})` skips disarming
  unless ticked (warning text) - main `runScene(..., {external: true})` from the scenes.* state; arming via data point
  stays allowed. Icons `leave` (house + arrow out), `arrive` (arrow in, now arrive's default), `away` (house + lock).
- 0.45.1: owner wants to switch off open detectors like in the fire tile (NOX works with showDetectors + control; SPC
  has no inhibit in spc-edp - EDP zone inhibit/isolate exists per HSYCO docs but the binary/XML command is not in spcedp's
  PROTOCOL.md; not guessed, asked the owner for the Vanderbilt EDP spec) -> `alarmDetectors()` sorts open first (row .open).
- 0.46.0: owner asked for an own alarm delay on leave, a push when armed / not armed, and pushes for burglar and fire alarm ->
  leave `alarmDelayMin` (empty = with delayMin, 0 = now; SceneLogic `alarmLater` map, ids() includes it, server PIN loop too;
  main pending key `<key>#alarm`, check timer `<key>#check` after the alarm delay + sceneCheckMs), `alarmNotify` ("scharf ✓" /
  "NICHT scharf", own tag). main `checkAlarmPush()` (on changes of `alarmPushIds`, initial after resubscribe = no messages):
  alarm tiles `notify` (alarm rising per area -> "🚨 ALARM <area>" with alarmText after `alarmTextWait` 1.5 s, falling ->
  "Alarm beendet"), `notifyMode` (scharf / intern scharf / unscharf changes); fire tiles `notify` (alarm, preAlarm),
  `notifyFault`. Adapter tests.
- 0.46.1: owner saw the ⚠ on a tile and could not tell which data point -> app.js `missingIds()` / `warnMark()` (title + tap
  -> toast with the ids, capture listener so the tile does not switch), edit.js `stateName()` shows "gibt es nicht" in red
  (`.statename.missing`) for ids the adapter reports missing. The adapter log already had "Data point … does not exist".
- 0.47.0: owner asked to copy tiles with a count -> edit.js `copyDialog()` (1-30, target page incl. plan pages: x/y side by
  side +4 %, else x/y/gx/gy dropped; numbered labels "Licht 3" -> 4, 5 …; hkId dropped). Found on the way: copies lost the
  PIN (resolvePins looked up the new id) -> copies send `pinFrom: 'page/tile'`, `resolvePins()` uses it first. Unit test +
  Playwright.
- 0.47.1: owner: leave sent push + Telegram + WhatsApp, wants to choose -> tile option `channels` {app, telegram, whatsapp}
  (layout: leave, arrive, windows, gate, appliances, alarm, fire; missing = all), `main.notify(title, body, page, tag, ch)`
  sends only the ticked ways; every call site passes its tile's `channels`. Editor kind `channels` (row like the push
  rules). Adapter test + Playwright.
- 0.48.0: owner asked whether alarms can be acknowledged in the alarm tile -> state `ack` (w, tile level), `fillAlarm()` sets
  NOX `<inst>.control.ackAll` (SPC none), `alarmWrites()` includes it (only with control, PIN via tileWriteIds); sheet button
  "Alarm quittieren" (data-a alarmack, primary while an alarm is on) -> send(t.ack, true). Unit test + Playwright.
- 0.48.1: owner found two PINs for disarm + acknowledge tiresome -> `SV.sheetPin` {sheet, pin, until 60 s}: `withPin()` reuses
  the PIN only while the same sheet object is open; cleared by closeSheet() and any pin reply (wrong/locked). Still asked on
  every new opening (owner's 0.31.2 wish). Playwright.
- 0.48.2: owner did not see any detector switches in the alarm tile -> detectors need showDetectors + `area` (nox_…areas.N)
  + NOX `inputs.N.area` (export list) and a save; empty lists were silent. Now main `fillDetectors()` warns in the log and
  `alarmDetectors()` shows the reason in the sheet (alarmCur copies `area` for it; not in ALARM_KEYS, not a data point).
- 0.48.3: owner found no picker for the area field -> edit.js `areaSelect()` (kind `alarmarea`, also in alarmAreasField):
  options from `/api/objects` `states` (ids `(nox_alarmzentrale|spc-edp).N.areas.M.(state|mode)`, names from `folders`),
  unknown current value kept as "(nicht gefunden)". Playwright.
  Field: owner confirmed the alarm tile with area picker + detectors works ("Perfekt Funktioniert").
- 0.48.4 field: owner's dishwasher showed OperationState.Run in ioBroker but "Aus" in the tile - most likely the device's
  kind was left on the default "Leistung" (power, needs a number). `AppLogic.kindOf()`: a non-numeric text value counts as
  status; main `checkAppliances()` uses it instead of d.kind. Not yet confirmed that this was the cause.
- 0.48.5 field: dishwasher still not shown as running (dryer via Shelly works; tile probably has onlyActive) -> info log on
  every appliance status change and on the first reading (value + kind) to diagnose.
- 0.48.6: owner asked that the running devices (onlyActive) fit into the tile -> app.js `fitApps()` (only tiles with own height,
  class fixh): adds c1 (compact rows), c2 (no "seit/noch" line), c3 (two columns, names ellipsized) until the list fits. Playwright.
- 0.49.0: owner could not move tiles on the phone (free page: narrow fallback sorted page.tiles, render re-sorted by gy/gx) and
  wanted the browser layout untouched -> page `phoneOrder` (tile pages): app.js `phoneOrdered()` (phone device or free + narrow)
  / `byPhoneOrder()` (unknown tiles at the end), grid `data-phone`; edit.js sortable writes phoneOrder there, page dialog can
  reset it. List pages still share one order. Playwright (scratchpad sv/phord-ui.js).
- 0.50.0: owner has a Shelly RGBW in the bathroom, wants it in SmartView and on ONE KNX rocker (browse colors, dim, color
  changer, dimmable) -> tile `color` {state, bright, rgb (text #rrggbb / #rrggbbww / r,g,b, format kept from the current value),
  red/green/blue (scaled by object max, else 255), white, knxSwitch, knxDim (DPT 3.007), knxStatus, knxBright (feedback, never
  the button's own GA - cleanLayout drops it); colors "Name=#rrggbb|w50|fx;…", fxTime}. `www/colorlogic.js` (UMD: presets,
  formats, `dimDir()` raw 4 bit / {decr_incr,data} / JSON / signed, `current()`, `matchPreset()`), `lib/colorlight.js`
  `ColorLights` (main `colorLights()`; short top = on, when on = next preset; bottom = off; dim steps 5 % / 300 ms until stop,
  1-100 %, 15 s cap; software color changer = hue round, paused by off and resumed by on; own echoes ignored via state.from).
  Page commands via ws {type:'color', key, action} (server `_color`: tile in the user's view, write right on state, PIN).
  Leave/arrive treat color tiles as lights. Shelly data points from iobroker.shelly 12.0.0 (Gen1 lights.*, Gen2 RGBW0.*).
  Unit tests + Playwright. Not tried with the owner's Shelly / KNX (format of DPT 3 in their KNX adapter unknown - warns).
- 0.50.1 field: tile works, KNX button does nothing. Bus monitor (owner) looks right: switch 0/1/42 DPT 1.001 Ein/Aus, dim 0/1/43
  DPT 3.007 $01/$00/$09/$08 (raw values dimDir understands). Full path works with fake states -> info log of the watched KNX
  ids per tile and of every knxSwitch/knxDim event (value, ack, from) to see what reaches SmartView.
- 0.50.1 field, solved: cause was the KNX IP router (N 146/02) filter table - group telegrams used only inside line 1.1
  never reached openKNX (routing). Owner set the router to "weiterleiten" and re-programmed it: KNX button works.
- 0.51.0: owner asked for a tile for the dreame adapter (L10/L20) and Husqvarna Automower 320 (GPS true, workAreas, stayOutZones,
  canConfirmError; no headlights), open for other brands, with the map in the sheet -> tile `robot` {status, battery, error,
  connected, start, resume, pause, home, homeNext, stop (buttons, true), lat, lon, track, mapImage, areaId, areaStart; options
  robotSrc (any data point of the device -> `fillRobot()` via `www/robotlogic.js` `template()`; NOT `device`, that is the
  tile's all/phone/touch field), robotKind, texts, runAt, mapMode none|url|image|gps, mapUrl (http(s) or web:/path = web
  adapter, port/https from main `webInfo()` in the ws init), mapImg + cal "x,y=lat,lon;x,y=lat,lon" (north up, linear),
  areas (husqvarna workAreas.*.name, main `fillRobotAreas()` in fillDetectors on save)}. Sheet keeps the map iframe over
  re-renders (`iframe.robframe` data-src); http map inside https page -> link instead. Editor `robotMapField()` (upload, tap
  two points, prompt coordinates, mower position suggested). Dreame live map = adapter's own page via web (socket.io).
  Stay-out zones / error confirm not built (no ACTIONS in husqvarna-automower 0.5.0). Unit tests + Playwright; not with
  the real devices.
- 0.52.0: owner wanted the robot picked like the alarm / fire instance -> editor kind `robotdev` (`robotField()`, list from
  `/api/energy` `robots` = main `robotDevices()`: husqvarna `*.system.name`, dreame `*.remote.start-clean|start-mow`, value =
  device prefix, sets robotKind; old data point values map to their device). Stay-out zones + confirm error: owner's fork
  andreaslampl/ioBroker.husqvarna-automower 0.6.0-beta.13 (upstream main + `stayOutZones.<zone>.name/enable` -> PATCH
  stayOutZones/<id>, `ACTIONS.CONFIRMERROR` -> POST errors/confirm, endpoints as in openHAB's automower binding; also fixed
  STARTINWORKAREA path case + area 0). Tile fields confirm (w), confirmable (r), dirty (r), option `zones` [{label, state}]
  (filled in `fillRobotAreas()`, read+write in stateIds/tileWriteIds). Sheet: "Fehler quittieren" while an error (and
  confirmable), zone rows aktiv/aus (toast while dirty). Playwright; not with the real mower.
- 0.52.1 field: owner saw no Dreame map - the mapMode select sent its first option "none" for new tiles, so the template
  never set "url". Editor now has "automatisch" (empty) first; existing tiles: choose "Kartenseite" by hand.
- 0.52.2 field: map still missing (tile saved with "none" by 0.52.0) -> fillRobot turns mapMode none + no mapUrl into the template
  map (mapUrl is always stored now, so a later "keine" sticks). Dreame map works in the adapter after updating it to 0.4.12
  (was 0.4.1). Tile showed "Störung (68)" = dreame "Wischpad entfernen" -> error text from the error data point's states,
  sheet shows status + ⚠ error line.
- 0.52.2 field: map still missing - 0.52.0 had stored mapUrl (template) but mapMode "none", so the migration (no mapUrl)
  did not apply; owner set "Kartenseite" by hand -> confirmed: Dreame map shows in the robot tile ("Perfekt Funktioniert").
- 0.53.0: owner asked to switch several data points with one tile and for on/off delays -> switch/dimmer option `also`
  [ids], `onDelay`/`offDelay` (s), `autoOff` (min, staircase light); blind `also` only. `lib/switchctl.js` `SwitchCtl` (main
  `switchCtl()`/`ctlTiles()`): main.setValue routes ids of such tiles through it unless `raw` (so page, timers, scenes,
  wind protection all get it); also ids are not page-writable (only main writes them); pending {key: {at, on}} broadcast
  {type:'pending'} + init, tile line "⏱ Ein in …" (`pendHtml`, 1 s countdown); dimmer tap = switch + level commands are
  collected into one pending; no optimistic display for delayed ids (`delayedIds()`). setValue: number -> boolean target
  is now `> 0`. Unit tests + Playwright.
- 0.53.1: energy-view.js = energie 0.9.0 render.js (car charge level ring + "Wallbox · 63 %" at the wallbox consumer).
- 0.53.2: owner wanted buttons on the small robot tile and asked why "nur über http" -> tile: status as tval, "Name · 100 %",
  `.ctl` start/pause/home (`robotButtons()`, icons play/pause); webBase() also remembers an enabled web instance with
  native.secure (`sslPort` in webInfo), `robotMapUrl()` uses it inside the https app (owner: create web.1 with HTTPS + acme
  collection, web.0 http stays for VIS). Playwright.
- 0.54.0: owner asked for a car tile, open for brands, picked like an instance -> tile `car` {soc, range, charging, power, plugged,
  locked, mileage, target, lat, lon, updated (r), climate, charge (w, optional); option carSrc = car folder}. `www/carlogic.js`
  (ADAPTERS list, FIELDS = regex lists per field, `match()` first hit on ids sorted short first, `chargeText()` VW
  CHARGE_STATE_* / Tesla texts - "ready" before "charging", `plugged()`). main `carDevices()` (folders <adapter>.<n>.<car>
  with a soc match; `/api/energy` cars) + `fillCar()` in fillDetectors on save (only empty fields or other cars of the
  same adapter). VW ID via vw-connect 0.10.1 = EU Data Act `statuseudata.*` (names vary per car; owner's soc is
  battery_level_HV.value). Tile: soc + bar + "241 km · lädt 10,8 kW"; sheet rows + OSM link. Unit tests + Playwright with
  fake vw-connect states; not with the owner's car.
- 0.54.1: owner asked (advice: keep car + wallbox separate, link them) -> wallbox option `carTile` (editor kind `cartile`): app.js
  `wbCar()`, `wbCarLine()` ("ID.4 63 % · 241 km" unless plugged is known false and not charging), tile line `.wbcar`, sheet
  button `wbcar` opens the car sheet; car soc/range in the wallbox tile's tileIds (refresh). Playwright.
- 0.54.2 field, confirmed: Dreame map embedded in the https app via web.1 (port 8443, HTTPS). web 8.0.0 has no LE tab:
  @iobroker/webserver uses all acme collections by SNI when `leCollection` is unset (defaultPublic = fallback only).
- 0.55.0: owner asked for a tick to allow / forbid changing the heating set point -> thermostat `fixedSet` ("Sollwert nur
  anzeigen"): stateIds/tileWriteIds drop `state` (also of circuits) from the writes, sheet/row without − / +, plus/minus
  ignored; mode stays writable. Unit test + Playwright (forged ws set refused).
- 0.55.1: owner wanted the day values to follow the day chosen in the energy sheet -> `energySheet()` heading `[data-stitle]`, past
  day = `day.summary` from energie (History.days, 400 days; none -> hint), live values only while today is shown. Playwright
  (day API mocked).
- 0.56.0: owner asked for a switch that sends only true / only false and a push button mode -> switch `sendMode` '' | true | false |
  push + `pushTime` (s, 0.1-10, default 0.5). SwitchCtl handles these tiles: on/off commands become the fixed value or a press
  (true, release after pushTime; invert swaps), skipped when the own `status` already shows the target (io.value = liveStates);
  page holds push tiles via `data-push` (document pointerdown/up -> ws set {hold: true}; release not before pushTime, safety 30 s;
  with PIN one press). Without status the tile shows Taster / Impuls; push tiles have no long press / time switch in the page.
  Unit tests + Playwright (scratchpad sv/push-ui.js).
- 0.57.0: owner asked for several central functions in one tile (Licht Zentral Aus, EG, OG …; blinds; suggested scenes) -> switch /
  blind / button options `entryLabel` + `entries` [{label, state, status (switch/blind), stop (blind), sendMode (switch), value
  (button)}] (max 30; stateIds/tileWriteIds: state+stop w, status r; PIN covers them). app.js `tileEntries()` = virtual tiles
  (tile + entry fields, own state = entry 1 if set; no also/delays), tile shows `entriesSummary()` and opens the sheet,
  `entriesSheet()` rows with data-a ent-on/off/up/down/stop/press + data-e -> `entryAction()` (push entries via data-push);
  main `ctlTiles()` adds switch entries with sendMode as `page/tile#n`. Time switch since 0.57.1; wind lock only for the
  tile's own blinds. Editor `entriesField()` (↑ ↓, new rows copy sendMode). Unit test + Playwright (scratchpad sv/ent-ui.js).
- 0.57.1: owner needs the time switch exactly there -> timer entries `targets` [0 = own state, n = entries[n-1]] (lib/timers.js
  cleanEntry; empty = all), main `fireTimer()` resolves the entries and calls `fireOne()` per target; button tiles get timers too
  (action 'press', writes value or true). Timer editor: checkbox row per entry (default first entry, new rows copy the targets,
  save refuses none ticked). Playwright (scratchpad sv/enttimer-ui.js).
- 0.57.2: owner tried the profile on a private iPhone and got "Überprüfe das Profil in den Einstellungen" (normal since iOS 12) ->
  lib/pages.js iPhone steps explain that message, where "Profil geladen" is (or VPN und Geräteverwaltung, ~8 min validity), the
  trust switch, "nicht privat" hint, and the Let's Encrypt route (no profile needed, company iPhones).
- 0.58.0: owner asked for iRobot in the robot tile -> RobotLogic.template `roomba.N` (ioBroker.roomba 1.3.0 by Zefau, one robot per
  instance, read from its npm package _NODES.js): states.status (phase text; ROOMBA_TEXTS), states.battery, missions.current.error
  (bool), states._connected, commands.start/pause/resume/dock/stop, map = missions.current.mapImage (data URL, needs canvas in the
  roomba adapter) -> mapMode image. main `robotDevices()` lists `roomba.*.commands.start` (name from device.name). Unit test +
  Playwright (scratchpad sv/roomba-ui.js); not with a real Roomba.
- 0.59.0: owner wants to use an iPad with iOS 9.3.5 (Safari 9: no arrow functions/async/grid - the app cannot run there) ->
  SmartView Lite: `/lite` (server maps to www/lite.html), `www/lite.js` plain ES5 (test/lite.test.js rejects newer syntax/methods;
  checked with acorn ecmaVersion 5 once), `lite.css` without grid/flex gap/variables. Uses /api/layout (401 -> own login form,
  POST /api/login) + the same /ws (init/state/pin/error; layout -> reload), so rights/PIN are unchanged; PIN via prompt().
  Tiles: heading, switch (sendMode, push via touchstart/touchend + ws set hold), dimmer, blind, button, entries, value, multi,
  thermostat (circuits, fixedSet), ref resolved; others skipped. index.html: inline ES5 check (arrow + flatMap + async via
  new Function) -> location.replace('/lite' + search). Playwright (scratchpad sv/lite-ui.js, lite-redirect.js); not on a real iOS 9.
- 0.59.1 field: owner could not pick the iRobot - roomba 1.3.0 creates commands.* / device.* only after it connected to the robot
  (preferences received), so `robotDevices()` found nothing -> lists `system.adapter.roomba.*` instances ("– noch nicht verbunden"
  unless states._connected is true). main onStateChange re-reads the object of a subscribed id whose meta had no type (did not
  exist at subscribe time). Playwright (sv/roomba-ui.js with a never-connected roomba.1).
- 0.60.0: owner wants time switches on PIN tiles, with the PIN asked -> asked on SAVING (it cannot be asked at 7:00): lib/pin.js
  `pinHashesFor(layout, tile, tileWriteIds)` (own PIN + other tiles protecting the same ids) + `pinSig()` (sha256 of the hashes,
  16 hex); server PUT /api/timers needs `pin` in the body when hashes exist (PinGuard, 403 {pin need|wrong|locked}), stores
  `pinSig` in the timer (Timers.set third arg; the PIN itself is never stored); main `fireTimer(…, key)` fires a protected tile
  only if timer.pinSig equals the current sig (PIN changed -> warn, skip). Client Timers.supports allows PIN tiles, save asks
  askPin(). Adapter test + Playwright (scratchpad sv/pintimer-ui.js).
- 0.61.0: owner wanted the time switch for gate / door tiles -> lib/timers ACTIONS gate open|close, main `fireOne()` -> `gateTimer()`:
  already open/closed -> nothing; single impulse + unknown/moving -> nothing; close only with `autoSafe` (same rule as autoClose)
  and not while `gateBlocked()`; then `gateOpen()` (new, like gateClose) / `gateClose()`; skips logged. www/timers.js ACTIONS gate
  + warning in the editor when Zu without autoSafe; supports() accepts open/close ids. Adapter test + Playwright (sv/gatetimer-ui.js).
- 0.62.0: owner asked for cameras in Lite -> camera tiles as single pictures (`/cam/<id>.jpg?t=` every 1.5 s, not while
  document.hidden; old Safari cannot be trusted with MJPEG), `camSrc` keeps the last loaded URL so re-renders (every state change
  rebuilds #main) show it at once; tap -> `#camov` full view outside #main. Two per row (inline-block 49 %, border-box). ES5
  check + Playwright (sv/litecam-ui.js).
- 0.62.1 (first pushed as 0.61.1 by mistake - lower than 0.62.0; renumbered in 0.63.0): owner's door has a motor lock, no light barrier -> gate option `gateKind` gate|lock (SELECTS, editor "Art"); lock: main
  gateTimer / checkGates do not need `autoSafe` (nothing moves), timers.js no warning, app.js gateText Versperrt/Entriegelt and
  "schon versperrt"/"versperren?". Adapter test (gate timer test) + Playwright (sv/locktimer-ui.js).
- 0.63.0: owner asked to move tiles in Lite -> page `liteOrder` (cleanLayout keeps it for every page type, the app editor's PUT
  keeps it) set only via POST /api/liteorder {page, order} (admin + allowEdit; copies the stored layout, so pinHash etc. stay);
  lite.js `ordered()` (unknown tiles at the end), "Anordnen" button (allowEdit from /api/layout) -> `renderArrange()` list with
  ▲ ▼ (no dragging: reliable on iOS 9), Fertig posts, the {type:'layout'} broadcast reloads. Adapter test + Playwright (sv/litearr-ui.js).
- 0.64.0: owner: fit should apply to the device where it is set (touch PC fitted, bigger PC monitor normal) -> per-device override
  in localStorage `sv.fit.<page>` {fit off|width|screen, designW}: app.js `pageFit(page)` (override wins, 'off' = none) used by
  fitWidth/applyFit/plan fit; ⚙ menu `fitMenuItem()` cycles as-set/off/width/screen for the shown page (designW = page's or this
  screen's width); page dialog "Anpassen gilt für" all | device (device: localStorage + page.fit cleared). Playwright with two
  viewports (sv/devfit-ui.js, devfit-dlg.js).
- 0.65.0: owner asked for fire detectors as floor plan symbols (incl. heat detectors and sounders) -> tile `firedet` {state, alarm, preAlarm,
  fault, disabled (r), mode (w only with `control`: `fireDetWrites()`); options fireSrc (FC20 channel objects.melder|sounder.<id>), fdKind
  ''|smoke|heat|manual|sounder, fdAuto}. main `fireDevices()` (channels of all FC20 instances, `/api/energy` fireDevs), `fillFireDet()` in
  fillDetectors on save (only existing sub states, label if empty), static `SmartView.fireKind(objectName, folder)` (SOUNDER/MANUAL/HEAT
  in the BACnet name, else smoke). Icons smokedet/heatdet/callpoint/sounder (layer brand). app.js `fdInfo()`, tileState alert/warn/
  fault/detoff (new classes fault yellow, detoff grey crossed; firedet alert marker filled red + pulse), sheet with Abschalten /
  Einschalten (`fireModes()`, action fdself, confirm). Editor `fireDevField()` (optgroups per panel), plan toolbar `fireAllButton()`
  (missing ones in rows of 12 at the top left, layer brand). Adapter test + Playwright (sv/firedet-ui.js); not on the real FC20.
- 0.65.1: owner: arrows do not fit a motor lock -> gateKind lock: `gateButtons()` unlock / lock icons (new icon `unlock`) with Aufsperren /
  Zusperren, default tile icon lock, timer editor words. Playwright (sv/lockbtn-ui.js).
- 0.65.2: owner put the plan as a planview tile on the main page; a tap on an empty spot jumped to the plan page -> planview option `openPlan`
  (default off: tileTap does nothing, no .tap class). Playwright (sv/planview-tap.js).
- 0.65.3: owner's touch PC (board NP93-2930, Celeron N2930, 2 GB soldered RAM - no slot on either side, mSATA SSD) is too slow
  for Windows 11 -> `tools/linux-kiosk/`: `kiosk-setup.sh` (Debian 13 netinst without desktop; asks SV_URL, SV_LOCAL, key, DuckDNS IP
  -> /etc/hosts; installs Xorg + Chromium + PipeWire, user kiosk with getty autologin -> startx `smartview-kiosk` (-nocursor; xset
  DPMS from SCREEN_OFF_MIN; Chromium kiosk loop with autoplay + use-fake-ui-for-media-stream, insecure-origin flag for http URLs,
  clears exit_type), `smartview-wecker` (curl /api/ring each second, rising edge -> xset dpms force on), masks sleep targets,
  unattended-upgrades, Sunday 4:17 reboot) + `ANLEITUNG.md` (German). Checked: bash -n, shellcheck, wake loop against a fake
  /api/ring. Not run on a real Debian / the owner's hardware.
- 0.65.4: owner prefers Ubuntu -> kiosk-setup.sh detects it (/etc/os-release ID): Google Chrome from Google's apt repo
  (Ubuntu's chromium is a snap), BROWSER/PROFILE in the conf; ANLEITUNG.md = Ubuntu Server (not minimized, no LVM on
  the 32 GB SSD, OpenSSH, no snaps, sudo -i), Debian as alternative. Checked: bash -n, shellcheck; not on real Ubuntu.
- 0.66.0: owner wanted SmartView from outside without VPN; has an IONOS Debian VPS (RustDesk server) -> `tools/remote/`:
  `vps-setup.sh` (WireGuard svtunnel 10.77.0.1, keys kept on re-run, Caddy block between `# smartview-begin/end` ->
  reverse_proxy 10.77.0.2:8098, prints a base64 code), `iobroker-setup.sh <code>` (wg 10.77.0.2, PostUp nft table
  `svtunnel`: from the tunnel only the SmartView port + ping; checked in a netns: 8098 reachable, 8081 blocked) +
  ANLEITUNG.md. Server: instance options `proxyIps` (requests from there = external), `externalLock` none|pin|read,
  `externalUrl` (appLink). External: without users everything 403 (also ws), always login, /api/ring refused, `_ip()` =
  last X-Forwarded-For for login limit / PinGuard / logs; `_access()` drops PIN ids (pin) or all writes + control (read),
  timers PUT refused, scenes with PIN tiles refused. Intercom audio from outside not possible (WebRTC, no TURN). Adapter
  test; scripts: bash -n + shellcheck, not run on a real VPS.
- 0.67.0: owner (uses Microsoft Authenticator) wanted a second factor for access from outside -> `lib/totp.js` (RFC 6238 SHA1,
  6 digits, 30 s, ±1 step, checked against the RFC vectors; a counter is accepted only once via `totpUsed`), users.json
  `totp` secret per user + sessions `mfa`; instance option `external2fa` (default true): external login needs `code`
  (no authenticator -> refused with a hint to set it up at home), external requests / ws accept only mfa sessions
  (`session(token, needMfa)`), 401 carries `twofa` (login form shows the code field, also Lite). POST /api/2fa/start (secret
  pending 10 min, otpauth URI, QR SVG via `qrcode` 1.5.4) / confirm {code} / off {code}; admin `totpReset` in the users
  dialog. Menu item "Zwei-Faktor (Authenticator): ein/aus" (www/users.js `twofa()`). Adapter tests + Playwright
  (sv/twofa-ui.js: setup via QR dialog at home, same browser then external -> code form -> app).
- 0.67.1: owner asked to say it is meant for a VPS -> admin header "… über einen eigenen VPS-Server (optional)" + info text
  (empty = nothing changes), menu "Zwei-Faktor für VPS-Zugriff", hint in the 2FA dialog.
- 0.67.2: owner's touch PC is built into the wall (no USB keyboard) and the kiosk showed the login -> www/users.js `keyboard()`:
  QWERTZ on-screen keyboard under the login form on touch devices (opens by itself unless iPhone/iPad/Android/Mac UA, there a
  ⌨ button), inputmode none while open, keys keep the focus (pointerdown prevented), ⏎ = next field / submit. Playwright
  (sv/osk-ui.js). Workaround before: xdotool via SSH (`su - kiosk -c "DISPLAY=:0 xdotool type …"`).
- 0.67.3 field: kiosk runs on the owner's touch PC (Debian, static IP in the smart home VLAN), but Chromium covered only part of the
  screen (no window manager) -> smartview-kiosk passes --window-position=0,0 --window-size from `xrandr` (current mode);
  kiosk-setup.sh re-run takes the answers from /etc/smartview-kiosk.conf (HOSTS_NAME/IP now stored there too).
- 0.68.0: owner asked for a waste calendar from the Müll App (Klagenfurt + Ferlach both use Symvaro's Müll App, which offers an iCal
  subscription per address: app.muellapp.com/web-reminder?channel=calendar -> app.muellapp.com/ical/<id>?area_filter=…; host not
  reachable from the build environment, format = standard iCal) -> tile `waste` {sources [{label, url}] (webcal -> https),
  wasteDays, hide, notify, notifyTime, channels}. `www/wastelogic.js` (UMD: parse with folding/escapes/UTC/simple RRULE+EXDATE,
  `kindOf()` colours, `days()`, `dayText()`), main `refreshWaste()` (fetch per tile on link change or every `wasteEvery` 6 h,
  keeps old dates on errors, waste.json), `checkWaste(now)` (once per day between notifyTime and +2 h: "Morgen: … (Klagenfurt) ·
  … (Ferlach)"), server init `waste` + {type:'waste'}, ws `wasteRefresh` (control). app.js `wasteHtml()` (tile span 2, AUTO_H),
  sheet 60 days + reload button; icon `trash`. Unit + adapter tests, Playwright (sv/waste-ui.js). Not yet with the real Müll App.
- 0.68.1: owner asked to put the setup guide into the tile settings -> `wasteSourcesField()` starts with a `<details class="guide">`
  (open while no link is set): steps with a link to the Müll App calendar page, other iCal sources, two houses, reload/⚠.
- 0.68.2 field (touch PC photo): header values overlapped "SmartView" and the last value was cut. #top is a grid item spanning
  the 1fr track, its min-content (nowrap values) widened the grid past the screen -> `#top { min-width: 0 }`, #title flex none,
  #hvals flex 0 1 auto + min-width 0; app.js `fitHeader()` (after renderHeader + on resize) hides values from the end until
  nothing is cut and the title is clear. Playwright (sv/header-ui.js: 1024/1280/1920).
- Field (0.48.4/0.48.5 dishwasher): real cause found later - the owner's firewall blocked api.home-connect.com for the ioBroker
  host (implicit deny), so the Home Connect adapter never got data. Allowed -> works (same for vw-connect's EU Data Act portal).
- 0.68.3: owner could hardly see the call photos on the touch PC -> www/intercom.js `showPhoto(photos, i)`: tap a call list photo ->
  full screen `.photoview` (z 900, object-fit contain, caption result · time · caller, ‹ › / swipe > 60 px / arrow keys, tap or ✕ /
  Esc closes; img draggable false - a native image drag swallowed the mouse swipe). `showCalls` exported for tests. Playwright
  (sv/callphoto-ui.js, history API mocked).
- 0.69.0: owner: no PIN needed for arming (leaving the house), only for disarming / switching detectors off, as an option ->
  alarm option `pinArmFree` (only with control): layout `pinFreeValues(t)` (command -> valueArm/valueHome unless = valueOff,
  detectors' deact -> false), pin.js `pinFree()` (value free only if EVERY PIN tile writing the id allows it); server
  `_access().free`, `_pinOk` lets `set` with such a value pass (logged), `_scene` skips them; init `pinFree` -> client
  `withPin(id, fn, value)`. Ack keeps the PIN. Adapter test.
- 0.69.1 field (Debian kiosk, first real calls): display did not wake on the first ring, no audio either way, answering slow
  (owner tapped twice). Fixes: intercom.js `answering` guard (button "Verbinde …", disabled; a second answer() made a second
  RTCPeerConnection + answer); main `ringIds()` = layout ring.state AND `<livecam>.intercom.ringing`, both subscribed, /api/ring
  true if any (a SIP call only set livecam's state when ring.state pointed elsewhere); kiosk Chromium
  `--disable-features=Translate,WebRtcHideLocalIpsWithMdns` (one flag - Chromium keeps only the last; mDNS .local host
  candidates cannot be resolved by livecam across VLANs). Audio cause not proven yet (asked for wpctl status / mic).
- 0.70.0: owner asked for volume sliders on the display -> call overlay `.callvol` (only while this device has the call):
  🔊 / 🎤 0-300 % in localStorage `sv.call.vol` / `sv.call.mic`; Web Audio: mic -> GainNode -> MediaStreamDestination
  track for the peer connection, remote stream -> GainNode -> destination with the <audio> element muted (Chromium only
  feeds a remote WebRTC stream to Web Audio while an element plays it); without Web Audio audio.volume (max 100 %).
  Playwright e2e with real livecam + fake 2N (sv/vol-e2e.js): double tap = one 200 OK, mic 0 % = silent RTP, 300 % louder.
- 0.70.1 field (touch PC, Realtek-like "Internes Audio"): mic works but hissed - Mic Boost 3 (+30 dB) + Capture 100 % (+30 dB);
  "Mic" playback is off (no loopback). Kiosk conf `SPK_VOL` (1.0), `MIC_VOL` (0.8), `MIC_BOOST` (1, empty = untouched), set at
  every X start after wpctl (PipeWire may move the boost with the volume); package rtkit. Debian has no sudo: `su -`,
  `runuser -u kiosk -- env XDG_RUNTIME_DIR=/run/user/<uid> wpctl …`.
- 0.70.2 field: touch PC was black twice until the power button was pressed (Sat 11:58, Mon 13:43; journal just stops, no
  shutdown, no OOM, 29 °C). Celeron N2930 = Bay Trail (known random freezes; intel_idle.max_cstate=1 is the usual cure, offered
  to the owner, not set by the script). Script: systemd `RuntimeWatchdogSec=60` (iTCO_wdt) so a freeze restarts by itself;
  /etc/cron.d/smartview-kiosk-reboot chmod 644 (was 664 -> cron "INSECURE MODE", the weekly reboot never ran).
- 0.71.0: owner could reach the volume sliders only while it rang and asked to call the door station from inside ->
  livecam 0.4.0 `dial` (outgoing SIP, see its CLAUDE.md); intercom.js `startAudio(deliver, outgoing)` shared by
  `answer()` and `dial(station)` (ws {type:'dial', sdp, station}), menu items "📞 <name> anrufen" from livecam's
  `state.stations`, overlay text "Rufe … an" (state `calling`), an error while idle frees the mic (cleanup).
  Playwright e2e with real livecam + fake answering station (sv/dial-e2e.js). Real 2N must auto-answer: not tried yet.
- 0.71.1 field: waste tile showed "Viktring: fetch failed" (Node fetch hides the reason in err.cause) -> static
  `SmartView.netError(err, url)` names host + DNS / refused / unreachable / reset / certificate; used in `fetchCalendar()`.
- Field (0.71.x), confirmed: waste tile works with the real Müll App iCal link (app.muellapp.com/ical/<id>?area_filter=…&reminder)
  once the owner's firewall allowed app.muellapp.com for the ioBroker host (owner had allowed it for the touch PC).
- 0.72.0: owner wanted a tap on a push to open a list of the sent messages (removed after some time) and "offline" outside
  the WLAN -> `lib/pushlog.js` `PushLog` (pushlog.json, newest first, max 300, pruned by layout `pushKeep` 1-90 days,
  default 7); main `recordMessage()` in fireRule / notify / sendMessage (every way: app, Telegram, WhatsApp; ways stored),
  `pushPayload(entry, tag)` = {title, body, url `./?log=<id>#<page>`, tag, id, ts, keep}; server GET `/api/pushlog`
  (r.pages filter: entries of hidden pages dropped, no page = everybody), broadcast {type:'pushlog'}. `www/meldungen.js`
  (`Meldungen`: sheet grouped by day, highlight + scroll for ?log=<id> (param removed with replaceState), page button,
  unseen count per device localStorage `sv.logSeen` as badge `#menuBtn[data-count]`, menu item). `www/sw.js`: push also
  stored in Cache Storage `sv-meldungen` (keep, max 200); fetch handler only for navigations: network, after 10 s or on
  error an inline offline page with the device's received messages. Editor field "Meldungen aufbewahren (Tage)".
  Adapter test + Playwright (sv/log-ui.js: badge, ?log highlight, offline page via context.setOffline). Not yet on the iPhone.
- 0.72.1 field: owner's iPhone showed the list; the page button ("Start" = page name) was unclear -> `.logpage` "zur Seite" + name ›.
- 0.72.2 field: owner: no audio either way on iPhone and touch PC, kiosk display did not wake. Client made safer: AudioContext
  created inside the tap (before getUserMedia); plain mic track / unmuted <audio> by default, `micBoost()` (replaceTrack via a
  GainNode) only when 🎤 != 100 %, `speakerBoost()` only when 🔊 > 100 %, both only with a running context (`liveCtx()`).
  e2e (sv/call-e2e.js: real livecam Intercom + CamServer, fake answering station, SmartView proxy) passes with default
  levels, 200/150 %, and autoplay requiring a gesture. livecam 0.4.1 logs candidates + packet counts to find the real cause.
- Field, confirmed: talking with the real 2N works from the iPhone (after livecam 0.4.2 port range + firewall rules between
  the Security and Smarthome VLANs) and from the Debian kiosk touch PC (after re-running kiosk-setup.sh - the mDNS flag
  of 0.69.1 was missing).
- 0.73.0: owner asked to see livecam's AI detection on the live pictures and in the Meldungen list -> camera options `detect`
  (cleanTile sets `detectBoxes` = `<camera>.detect.boxes`, AFTER the options loop) and `detectLog` ''|list|push (+ `channels`).
  app.js `drawDetect()` overlay `.detov` (object-fit cover/contain mapped, boxes per group + `.detbadge`) on tiles, list rows and
  the full view (`openCam(..., t)`). main `detTiles` (subscribed boxes ids), `checkDetect()` (group new in the boxes, 60 s per
  tile+group, `detCooldown`), `detectMessage()` (waits `detPhotoWait` 3 s for a fresh `detect.photoUrl`, else camera jpg),
  `recordMessage(..., image)`; PushLog stores `pushlog/<id>.jpg` (pruned with the entry), GET `/api/pushlog/<id>.jpg` (page
  filter); push: app + `telegramPhoto()` + WhatsApp text. meldungen.js `.logimg` thumbnail, tap -> `.photoview`. Adapter test
  + Playwright (sv/det-ui.js). Not yet with the owner's cameras.
- 0.74.0: owner asked to report detections only while the alarm is armed -> camera options `detectWhen` ''|armed|set (set = also
  part set) + `detectAlarm` (alarm tile id, editor kind alarmtile; only alarm tile = default); main `detectArmed()` ->
  `SceneLogic.alarmArmed(a, st, how)` (any area of the tile). Boxes on the picture stay always. Adapter test.
- 0.74.1: livecam 0.9.0 writes the VMS's boxes into `cameras.<id>.detect.boxes` (with `st: 1` = standing still / parked):
  `drawDetect()` draws them grey dashed (`.detbox.still`) and leaves them out of the count; `checkDetect()` ignores them.
- 0.74.2: owner (after the kiosk fix): now a tap on the dark monitor switches the tile below -> screen.js option per device
  `sv.screenLock` 'no' ("Bildschirm wach halten: nein", menu item; also `?wakelock=0` in the URL stores it): `holdLock(on,
  ringing)` only holds a lock while it rings; overlay + first-tap swallow unchanged. Kiosk: SmartView overlay 1 min +
  SCREEN_OFF_MIN 2 (ANLEITUNG.md). Playwright (sv/lock-ui.js: no lock while awake, lock on ring, tap writes nothing).
- Kiosk field (Nov 2026): touch PC still goes "off" at night (needs the power button) although
  `intel_idle.max_cstate=1` is active (checked in /proc/cmdline). Journal just stops (18.11. after 08:17 and 23:05:55, no
  shutdown). Hardware watchdog iTCO_wdt runs (systemd 1 min) and DID reboot after a sysrq crash test - so either a full
  SoC hang (Bay Trail Linux freeze, watchdog in the same chip) or power loss / thermal cut. Owner doubts heat (Windows ran
  heavier and was rarely off). Waiting: owner added /etc/cron.d/temp-log (logger -t temp, thermal zones every minute) ->
  after the next outage `journalctl -b -1 -t temp -n 15` (time of the stop + temperature). Power LED is not visible (PC inside
  the wall) -> tell apart by the power button (short press starts = was off, long press needed = hung) / switch port link.
  Result 19.11.: off again, last temp-log 15:40 (zone values 79-80 / 70-71 / 70-71 °C, steady, no rise before the stop) ->
  high for idle (in the wall, max_cstate=1 adds heat) but no visible run-up; asked for zone types + trip points, top, and
  short vs long press. Answer: zones acpitz / soc_dts0 / soc_dts1, critical trip 100 °C on all (kernel would shut down
  orderly with a log line) -> heat ruled out as the cause. top: chromium ~1 core, load 0.35, RAM ok. Remaining: full SoC hang
  (watchdog in the same chip) or power loss -> recommended the Shelly + ping + BIOS route. Owner: a SHORT press starts it ->
  it was really off = power loss / supply dip (livecam notes: the touch monitor drew too much power for its supply and switched
  off). Advised BIOS "Restore on AC Power Loss = Power On" first + check / replace the power supply (asked for its label).
  Owner: Windows 11 was rarely off -> differences: kiosk SCREEN_OFF_MIN default 0 (monitor backlight on 24/7, Windows turned
  it off) and max_cstate=1 -> advised SCREEN_OFF_MIN=10 + remove max_cstate=1 again. Supply label: 12 V 5 A (60 W) - enough on
  paper for the panel PC, so an aged / cheap supply or a loose plug is suspected; suggested a quality 12 V supply with
  reserve (e.g. Mean Well GST90A12, same barrel plug - measure it). Owner's conf already has SCREEN_OFF_MIN='2' (real DPMS off),
  so the backlight is not the difference -> next: BIOS power-on after AC loss, measure the 12 V at the plug, replace the supply.
  SOLVED (22.11., owner): after switching SmartView's own "Bildschirm aus" (black overlay of www/screen.js) to "nie" and leaving
  only the kiosk DPMS (SCREEN_OFF_MIN), the touch PC never went off again. Most likely the overlay's screen wake lock kept
  Chromium from letting X blank the monitor -> backlight on 24/7 -> the 12 V 5 A supply gave up. ANLEITUNG.md now says to set
  "Bildschirm aus" to "nie" on the kiosk. (If touching screen.js: a wake lock blocks DPMS on X kiosks.)
  Offered next: BIOS "Restore on AC Power Loss = Power On" + Shelly plug + ping adapter + logik rule (off/on after 5 min
  unreachable); long term an N100 mini PC.
- 0.75.0: owner pasted the VMS chat's guide "Fernzugang ohne VPN" + its relay server `alvms-relay.py` (now in tools/remote, the
  owner's own VMS code) -> instance option `remoteMode` ''|funnel|relay. Requests on internal ports on 127.0.0.1 count as outside
  (`SmartServer._remoteKind()` by req.socket.localPort; proxyIps still works): funnel = HTTP `remoteHttpPort` (8111), visitor =
  LAST X-Forwarded-For; relay = HTTPS `remoteTlsPort` (8112, cert from `relayCertCollection` or the main one, else own + warn),
  visitor from `RelayClient.visitor(localPort)`. `lib/funnel.js` (tailscale status/funnel status --json, `funnel --bg --https=p
  http://127.0.0.1:port`, approval link login.tailscale.com caught within `funnelWaitMs`, operator hint, off only our port, never
  reset; remote.json remembers it to switch off when the mode changes), check every 5 min. `lib/relay.js` (ALVMS1 HMAC line, OK/ERR,
  P->p, G<ip>\n + raw TLS piped to the local TLS port, pool 8 refilled at once, backoff 2…30 s, key 24 bytes base64url in
  remote.json - never in the instance config). States info.remote / info.remoteUrl; appLink uses the remote URL when externalUrl is
  empty. users.js recovery codes (10, abcde-fghij without 0o1li, sha256 only, once each, kept on save, dropped with totp); 2fa API
  and /api/remote* refused from outside; me.recoveryLeft/me.remote. www/users.js: menu "Fernzugang" (admin, home: state, approval
  link, URL + QR, add line, new key, users without 2FA), codes shown once (copy/print), login "Handy verloren?" switches the code
  field to text. Tests: test/remote.test.js runs the real alvms-relay.py (40 parallel requests, unknown SNI dropped) and a fake
  tailscale CLI; Playwright sv/remote-ui.js. TURN for intercom audio from outside not built (werift 0.24.4 TURN client unchecked).
  Not yet with the owner's Tailscale / IONOS server.
- 0.75.1: owner asked to try intercom sound from outside -> livecam 0.10.0 TURN (see its CLAUDE.md); www/intercom.js passes
  `state.ice` (only sent by livecam while its TURN server answers) to RTCPeerConnection. FERNZUGANG.md: TURN section.
  e2e with a real coturn in the scratchpad (sv/turn-e2e.js). Not yet on the owner's server / phone.
- 0.76.0: owner wanted Christmas lights (dusk on, off at a time, morning on at a time, off at dawn, manual too) with the weather
  station's brightness, in the tiles' time switches (logik would also work: threshold + NOT + delay + weekly timer + AND) ->
  layout `twilight` {state, dark 20, bright 50 lx, delay 5 min} (settings dialog, in stateIds read -> subscribed); lib/timers.js
  entries `at` 'dark'|'bright' (events when the hysteresis state flips after `delay`; once per day per entry; first reading at
  start sets the state without switching; sensor missing / no number / older than 2 h -> behave like sunset / sunrise via
  timeOn), `onlyDark` on time/sun entries (skipped while bright; without sensor the sun decides), timer `season` {from, to}
  'DD.MM' (over new year; tick + next() honour it). `twilightNow()` -> GET /api/timers `twilight` {dark, lux, source, set} shown in
  the editor. Unit test (cloud shorter than the delay, 06:00 only dark, lux between thresholds keeps the state, season) +
  Playwright (sv/xmas-ui.js). Not yet with the owner's weather station.
- 0.76.1: owner's weather station has an on/off dusk value -> `luxNow()` maps boolean / true|false|on|off|ein|aus to -1 (dark) /
  1e9 (bright) so thresholds + delay still apply, `twilight.invert` (true = bright), no staleness check for such values (written
  only on change); twilightNow source 'flag'. Unit test.
- 0.77.0: owner asked to pick appliances like the robot, "eigentlich alle Marken" -> main `applianceDevices()` (in /api/energy
  `appliances`): Home Connect (`homeconnect.*.status.BSH_Common_Status_OperationState`, name = device object, remain
  RemainingProgramTime), Samsung SmartThings (`(washer|dryer|dishwasher)OperatingState.machineState(.value)`, runAt run;pause,
  doneAt stop, remain completionTime = ISO end time -> AppLogic.remaining() handles date texts), plugs (shelly Relay/Switch/PM1
  Power|APower, tasmota/sonoff ENERGY_Power), then any adapter via objectList(): id/name/parent folder names match appliance
  words + (status-like last segment or name, not door/connect/error…) or (W/value.power and power-ish name, not energy/total);
  generic runAt 'run;betrieb;läuft;wash;rinse;spin;dry;pause;delay', doneAt 'finish;end;done;fertig;complete'; label = device-level
  folder name; max 300. Editor devicesField(): select "Gerät auswählen" (optgroups per source) fills the row. AEG / Electrolux /
  Miele / LG adapters were NOT checked against real installs - only the generic word scan. Adapter test + Playwright
  (sv/app-pick-ui.js).
- 0.78.0: owner asked to control WiiM playlists -> sonos-radio 0.4.0 (rooms.<id>.preset number with preset names, .control
  next|prev|pause|resume). Radio tile states `preset` (w), `control` (w); main fillDetectors() fills them for the tile and its
  rooms only when those objects exist (Sonos rooms have none - no missing ⚠) and drops them when gone; app.js RADIO_KEYS +
  `radioPresets()` (buttons from the preset state's states without 0, primary = playing preset; ⏮ pause/resume ⏭),
  actions rpreset / rctl. Playwright (sv/wiim-ui.js). Not yet with the owner's WiiM.
- 0.78.2: owner: an "off" entry should be able to say "nur wenn es hell ist" -> timer entries `onlyBright` (exclusive with onlyDark),
  editor select immer / nur wenn dunkel / nur wenn hell instead of the checkbox. Unit test + Playwright (sv/xmas-ui.js).
  0.78.3: owner found the select confusing -> two ticks, ticking one disables (greys out, `.check.cond.dis`) the other.
- 0.78.1: sonos-radio 0.5.0 gives Sonos rooms presets too (favorites + Sonos playlists) -> heading "Favoriten & Playlists".
- 0.79.0: owner asked for the two open ideas. (1) Alarm areas mirrored by ioBroker.bruecke: layout `alarmArea()` (also
  `bruecke.N.<site>.<nox_alarmzentrale|spc-edp>.N.areas.M`; inst keeps the mirror prefix) used by `fillAlarm()` and main
  `detectorsOf()`; editor `areaSelect()` lists them as "<site name> · <area name>". (2) Charts: `lib/history.js` (pickInstance:
  tile `history` > system.config defaultHistory > first of history/sql/influxdb; points(), chartSeries() for chart/value/multi),
  main `history(t, hours, end)` (sendTo getHistory: numbers average count 300, booleans none + the value before the start, live
  value appended at "now"; `recorded` from common.custom[inst].enabled), `enableRecording()` on save for chart tiles with `record`
  (extendForeignObject custom {enabled: true}, logged), GET `/api/history?page&tile&hours&end` (only chart/value/multi tiles of
  the user's resolved view), `/api/history/instances` (admin). Tile `chart` {rows (like multi, max 8), hours (RANGES), history,
  record, yMin, yMax}, AUTO_H, span 2. `www/chartview.js` (one panel per unit - never two scales, booleans as strips, legend
  with newest value for 2+, crosshair + tooltip, ResizeObserver redraw; colours --c1..--c8 in app.css, dataviz reference
  palette light/dark). app.js `chartTile()` (reload every 5 min), `histPanel()` (6 h/24 h/7 d/30 d/1 y, ‹ ›; in value/multi
  sheets `.histslot`, kept over re-renders, hidden when not recorded), `chartSheet()`. Adapter + unit tests, Playwright
  (scratchpad sv/chart-ui.js, chart-phone.js, fake history.0). Not yet with the owner's history adapter.
- 0.80.0: owner asked for Roborock in the robot tile -> RobotLogic.template `roborock.N.Devices.<duid>` (ioBroker.roborock 0.8.0 by
  copystring, read from its npm package src: deviceStatus.state (state codes, English common.states -> ROBOROCK_TEXTS German),
  deviceStatus.battery, deviceStatus.error_code (0 = none), deviceInfo.online, commands.app_start (also resume) / app_pause /
  app_charge / app_stop, map.mapBase64 = data URL -> mapMode image; runAt 5;11;16;17;18;29). main `robotDevices()` lists
  `roborock.*.Devices.*.commands.app_start` (name from the device object). Room cleaning (floors.<map>.<segment> +
  app_segment_clean) not built. Unit + adapter test; not with a real Roborock.
- 0.81.0: owner wanted the Roborock rooms -> robot field `segStart` (w, roborock commands.app_segment_clean), option `segRooms`
  [{label, state, floor}] filled on save by main `roborockRooms(prefix)` (boolean states floors.<map>.<numeric id>, name = room
  name; floor = value of floors.<map>.name, else "Etage n"; only set when > 1 floor) - read+write in stateIds/tileWriteIds. The
  adapter cleans the rooms whose switch is true on the CURRENT floor (V1: map_status >> 2; B01: current_map_id; B01 with no
  room true = full clean) and never resets them -> app.js `robotRooms()` chips (selection `SV.robRooms` per tile, first time =
  the switches' values), `robclean` writes every changed switch (chosen true, others false), then segStart after 800 ms. Roborock
  template has no `resume` (app_start = same as start). Unit + adapter test, Playwright (sv/roborock-ui.js); not with a real Roborock.
- 0.82.0: owner asked for rooms with Dreame and iRobot. iRobot: roomba 1.3.0 has no room / region cleaning at all (checked
  _NODES.js + roomba.js) -> not possible, told the owner. Dreame 0.4.12 (TA2k, read from its npm main.js): switches
  `remote.custom-room-cleaning.map-<map id>.<slug>` (native.roomId, name = room name), `.active-map` (string map id, NEVER set by
  the adapter itself - start aborts without it, only checkboxes of the active map count), `.start` (button). Template dreame
  vacuum: segStart + new field `segMap` (w); main `dreameRooms()` (channel map-<id> name = floor, rooms carry `map`). app.js:
  picking a room of another floor clears the other floors' picks (also roborock); robclean writes segMap (if different) first,
  then the switches, start after 1 s. Adapter test + Playwright (sv/dreame-ui.js); not with the owner's Dreame.
- 0.82.1 field (Debian kiosk): ⏰ and other emoji missing, time inputs with AM/PM -> kiosk-setup.sh installs fonts-noto-color-emoji +
  locales (de_AT.UTF-8 generated), smartview-kiosk exports LANG/LANGUAGE/LC_TIME de_AT and passes `--lang=de-AT` (checked in headless
  Chromium: input type=time 02:30 PM with en-US, 14:30 with de-AT). Owner has to re-run the script (ANLEITUNG "Skript aktualisieren").
- 0.82.2 field: emoji fixed by 0.82.1 on the kiosk, but the time field still showed AM/PM (--lang/LANG did not take on the
  owner's Debian Chromium; cause not found) -> www/timers.js no longer uses input type=time: two selects (`.tpart`, 00-23 : 00-59,
  "Uhr"), independent of the browser language. Playwright with locale en-US (sv/time24-ui.js).
- 0.82.3 field (owner's video, iPad Lite): camera pictures went black for seconds - every state change rebuilt #main, the new <img>
  had to load its picture again (proxy sent no-store). lite.js render() puts the old camera <img> elements back (by data-cam),
  `loadCam()` preloads into `new Image()` and only then sets the visible src (failed load keeps the old picture); server `_camera`
  sends `private, max-age=60` for jpg requests with ?t= (unique address), else no-store. Playwright (sv/litecam2.js: slow fake
  camera 700 ms, 30 re-renders: before blank in 13/30 samples with the element-only fix, now 0/30; elements kept).
- 0.83.0: owner's colleague (WiiM via sonos-radio) did not know which data point to pick -> radio option `radioSrc`
  ('sonos-radio.N', editor kind `radioinst` = `radioField()`, list `/api/energy` `radios` = main `radioInstances()`; preselected
  only for NEW tiles - existing tiles without radioSrc keep their hand-picked rooms). main `fillRadioRooms(t)` in fillDetectors
  (before the WiiM preset block): channels `<inst>.rooms.*` with a `.station` state, sorted by name; first = tile's own fields
  (others cleared when the room changes, fillRadio refills) + roomLabel, rest = `rooms` (old entries' fields kept). Editor
  `radioManual()` moves the hand fields (station .. Weitere Räume help) into `.radiomanual`, hidden while an instance is chosen.
  Adapter test + Playwright (sv/radio-inst.js: new tile -> instance preselected, manual fields hidden, save -> 2 rooms).
- 0.83.1 field (owner's LattePanda V1, Debian 13 kiosk for testing, later a colleague's): only boot messages visible although X +
  Chromium ran - xrandr showed DSI-1 1024x600 connected primary (+ HDMI-2 connected, desktop 2390x768), the window went to 0,0 =
  DSI. Goodix touch (i2c GDIX1001) probe failed -121 at boot. smartview-kiosk now picks one output: conf `SCREEN_OUTPUT` (kept on
  re-run), else the first connected HDMI/DP/DVI/VGA, else the first one; others `--off`, chosen `--auto --primary --pos 0x0`, window
  size from that output's current mode. Checked with a fake xrandr (bash), shellcheck; not yet on the LattePanda.
- 0.83.2 field (LattePanda): the eGalax USB touch was soldered by the owner with D+ / D- swapped (enumerated as low-speed, error
  -71 on every port, Windows "nicht erkannt") - swapping white / green fixed it; then the touch did not hit right. Kiosk script:
  package xinput, `touch_setup()` in smartview-kiosk (every device with 'libinput Calibration Matrix' -> `xinput map-to-output` to
  the chosen output, optional conf `TOUCH_MATRIX` 9 numbers, kept on re-run; again after 10 s for late USB touch). bash -n +
  shellcheck; not yet on the LattePanda.
- 0.83.3 field: owner's video - the eGalax EXC7200 (capacitive, both matrices identity, only HDMI-2 1366x768 active) still hit
  elsewhere, direction not recognisable -> `smartview-kalibrieren` (root): resets 'libinput Calibration Matrix' to identity on all
  touch devices, flag /tmp/smartview-kalibrieren (owned by the kiosk user) + pkill Chromium; the kiosk loop then opens
  file:///usr/local/share/smartview-kiosk/kalibrieren.html once (5 red crosses at 10/90 % + centre, least squares fit of the
  affine map raw -> target per axis, shows the TOUCH_MATRIX line, blue check dots with the new matrix, "Nochmal"). Kiosk user name
  in /usr/local/bin/smartview-kiosk.user. Checked in Playwright with simulated scale+shift and mirror (exact results); not on the LattePanda.
- 0.83.4 field: owner ran smartview-kalibrieren as the normal user (install -o / pkill not permitted, the flag file stayed owned by
  that user - the kiosk could not delete it) -> root check at the start; told the owner to rm the flag as root.
- Field, confirmed (LattePanda + eGalax EXC7200 via HDMI-2): smartview-kalibrieren gave TOUCH_MATRIX '-0.9981 0 1.0004 -0.0223
  -1.0134 1.0449 0 0 1' (= 180° turned + small correction); after adding it to the conf the touch hits right ("super Funktioniert").
- 0.84.0: owner's Wernig home ventilation needs 3 switched contacts (stage 1 = K1, 2 = K1+K2, 3 = K1+K2+K3), has a heating register
  (may only run when outside temp >= X or the heating pump runs), wanted air quality automatic (no sensors yet), stages configurable for
  other units, one tile with time switch -> tile `vent` {temp, pump, aq (r); options outputs [ids, max 9], stageMap "1;1,2;1,2,3" (empty =
  cumulative), stageNames, minTemp (default 5), pumpInvert, aqStages "800=2;1200=3", aqBase (1), aqHyst (50), boostMin (30), boostStage}.
  `www/ventlogic.js` (UMD: stages/pattern/actual, `lock()` = temp >= minTemp (+0.5 K once locked) OR pump; a configured sensor without
  value = locked, `autoStage()` with hysteresis, `wanted()`), `lib/ventctl.js` `VentCtl` (main `ventCtl()`/`ventTiles()`, vent.json keeps
  {mode off|manual|auto, stage, boostUntil}; first start takes the stage the contacts show; writes only differing contacts, off first, on
  after 300 ms; lock -> all off, stage kept; external valid stage (not within 5 s after own write = actuator echo) becomes manual, a pattern
  fitting no stage is re-checked after 2 s (KNX central functions switch contact by contact); auto changes at most every 2 min; tick 30 s).
  Contacts are read-only for the page (stateIds read only), tileWriteIds = outputs (PIN); ws {type:'vent', key, action off|stage|auto|boost|
  boostoff, arg, pin} -> server `_vent` (tile in view / via link, control right, PIN on outputs[0]; init pinIds adds `_ventPinIds`), broadcast
  {type:'vents', vents, now}. Timers ACTIONS vent stage (value)|off|auto|boost -> main fireOne -> command. app.js ventInfo/ventSheet/refreshVents.
  Not in Lite. Unit + adapter tests, Playwright (scratchpad sv/vent-ui.js). Not yet with the owner's Wernig / sensors.
- 0.84.1 field: during heat pump defrosting the pump stops -> lock -> off (fine), but the ventilation did not start again when the
  pump ran again (still within the schedule). Reproduced: contacts switched off from elsewhere (old KNX logic / the unit) slightly
  BEFORE "pump off" arrived were taken over as mode off. Now external changes are taken over only after `settleMs` 3 s, only while
  allowed, never within `lockQuietMs` 30 s of a lock change; option `ignoreExt` ("Schalten von außen nicht übernehmen") always
  restores SmartView's stage; contact writes logged at info. Unit tests (defrost race fails with 0.84.0). Not confirmed in the field.
- 0.84.2: owner wired a home button to the LattePanda's Arduino (said D5 + GND; the pin finder showed A1 - sketch watches both): short = screen dark -> wake, else start page; long
  (2 s) = dark + touch locked; a touch on the dark screen only wakes. `tools/linux-kiosk/home-taste/home-taste.ino` (Leonardo as
  USB keyboard: short = Home, long = Ctrl+Shift+End then "AUS" on the USB serial port); app.js keydown (not in inputs / edit mode):
  Home -> `Screen.isOff()` ? wake : closeSheet + all `.overlay` (PIN pad cancelled via its background click) + hand-opened camera +
  first visible page; Ctrl+Shift+End -> `Screen.off()`. screen.js `?screenoff=N` stores the minutes. Kiosk script: `smartview-taste`
  (reads /dev/serial/by-id/*Arduino*|*Leonardo* at 9600 - never 1200 = boot loader -> `xset dpms force off`), kiosk user in dialout,
  page URL gets `wakelock=0&screenoff=SCREEN_OFF_MIN`, DPMS = that + 10 s (overlay first, so a DPMS-off touch only wakes; no
  wake lock = the 22.11. power problem). Playwright (sv/home-key.js); script bash -n + shellcheck; not on the LattePanda yet.
  Field: the button is also the HDMI board's key - holding it 2 s starts the board's "burn mode" (colour test) -> sketch:
  double press (400 ms) = screen off, long press off by default (`LONG_MS` 0).
  0.84.4: owner switched the burn mode off in the board's factory menu (M.NT68676.3) and wants ONE press = toggle (on -> off,
  off -> on; touch also wakes). Sketch now only writes "TASTE" on the serial port (no keyboard); `smartview-taste` decides by
  `xset q` "Monitor is Off|Standby|Suspend": off -> dpms force on + `xdotool key Home` (SmartView only removes its overlay), on ->
  `xdotool key ctrl+shift+End` + 0.5 s + dpms force off; presses < 800 ms apart ignored; old "AUS" still handled. Package xdotool.
  Simulated with fake xset/xdotool + fifo (scratchpad tt/). Field, confirmed: works on the owner's LattePanda ("Funktioniert").
  Same session: LattePanda speaker = HDMI 3 (set as default sink), USB sound card mic input works (finger test 0.99) but the
  owner's mic delivered silence (0.001) - mic / wiring suspected. Later the owner fixed the mic: speech RMS 0.012 at 1.0 (silence
  0.0004); `wpctl set-volume <source> 2.5` -> RMS 0.10, peak 0.73 -> MIC_VOL '2.5' (USB card has no boost control). Call test pending.
  Field, confirmed: the LattePanda kiosk was moved to the colleague's ioBroker (conf SV_URL/SV_LOCAL/SV_KEY, own hosts line
  removed, Chromium profile deleted, kiosk-setup.sh re-run) and works there.
- 0.84.5: owner asked whether the Dreame map works via Tailscale - no: the live map is the web adapter's page (web.1:8443) in an iframe,
  funnel / relay only forward SmartView (and proxying the web adapter would expose its socket.io = every data point). app.js
  `robotMap()`: mapMode url + `SV.me.external` -> picture from `mapImage` (Dreame `<did>.map.maps.<n>.image`, needs canvas in the
  dreame adapter; mower `<did>.map.mapImage`) + hint, else hint only. Playwright (sv/dreame-away.js: home iframe, away img).
  Field: owner set up Tailscale Funnel with FortiGate rules for the ioBroker host (wildcard FQDN *.tailscale.com TCP 443, UDP
  3478 + 41641 to all; wildcard needs the host's DNS through the FortiGate) -> "Perfekt Funktioniert" (remote access via Tailscale).
- Tailscale field (6.12.): funnel URL stopped working although "Funnel on" and 127.0.0.1:8111 answered 200. Cause: FortiGate rule
  with wildcard FQDN *.tailscale.com (ioBroker used an external DNS, so the wildcard was empty / stale): netcheck UDP false,
  home DERP fell to São Paulo (geo-blocked, timeout), later Frankfurt + Let's Encrypt (funnel cert) timed out too. Fixed by rule
  ioBroker -> all, TCP 443 + UDP 3478 + 41641; ioBroker DNS set to the Forti via netplan (dhcp4-overrides use-dns false);
  tailnet policy `"derpMap": {"Regions": {"11": null}}`. FERNZUGANG.md has a troubleshooting section now. Confirmed: works again.
- 0.85.0: owner asked to show energie 0.10.0's billing year in the energy tile -> energy `show` 'bill' + section at the bottom of
  `energySheet()` (only when live.bill exists); app.js `billHtml(b, big)` (% over/under plan, bar used vs. expected marker, projection,
  money from live.bill.result). Playwright (sv/bill-ui.js, fake energie.0.live).
- 0.86.0: owner asked for a weather forecast (tile only) -> tile `weather` {place, lat, lon (empty = system.config location via
  timers.location), wxDays 2-7, state (r, own outside temperature shown big)}. `www/weatherlogic.js` (UMD: Open-Meteo URL with
  timeformat=unixtime + timezone=auto, `compact()` = now / 48 hours / 7 days + utc offset, WMO `CODES` German texts + icons
  wx-*, night variants, `dayName()`/`timeText()` in the place's time, `upcoming()`, `places()` for geocoding). main
  `refreshWeather()` (one request per place 'lat,lon' (3 decimals), every 30 min, 10 min after an error, old forecast kept,
  weather.json; `fetchImpl` for tests), `weatherInfo()` per tile key ('noplace' without coordinates), server init `weather`
  + {type:'weather'}, GET `/api/weather/places?q=` (admin, editor `weatherPlaceField()`). app.js weatherHead/Html/SheetHtml
  (hours strip, day rows with range bar), icons wx-clear/night/partly/partlynight/cloud/fog/drizzle/rain/showers/sleet/snow/
  thunder. Data CC BY 4.0 -> "Wetterdaten: Open-Meteo.com" in the sheet. ioBroker must reach api.open-meteo.com (FortiGate).
  Unit + adapter test (test/fake-weather.js), Playwright (scratchpad sv/wx-ui.js). Not yet with the real API (not reachable
  from the build environment - answer shape from the Open-Meteo docs).
- 0.87.0: owner asked for the tile label outside as an option -> layout `labelOut` (settings "Beschriftung über den Kacheln") +
  tile `labelPos` '' | out | in (tile dialog, not on plan pages; in reflogic OWN). app.js `labelOut(t)`, `fillTile()` wraps
  `fillTileInner()`: `loTile` makes `tlabel()` / inner name lines empty, `outLabel()` keeps `.olbl` as first child; CSS `.tile.lout`
  (margin-top --lo 22px, overflow visible + clip-path inset so content stays clipped), `sizeTile()` adds --lo per extra row.
  Found on the way: `.grid.free > .tile` fixed height also cut weather / waste / appliances (now excluded like windows).
  Playwright (scratchpad sv/lo-ui.js: normal, free, phone).
- 0.87.1 field: https (DuckDNS name, port 443) showed the SW offline page on PC + touch PC, http 8098 fine. `ss`: tailscaled
  listened on <tailscale ip>:443 (Funnel --https=443), SmartView had no 443 at all - Linux refuses 0.0.0.0:443 while another
  socket listens on one address:443 (EADDRINUSE; before, SmartView had probably started first). main `listenAll()`: on
  EADDRINUSE every own LAN address (not 100.64/10) + 127.0.0.1 one by one, warn. Adapter test occupies 127.0.0.2:port.
  Field, confirmed: https via the DuckDNS name works again with Funnel on 443 ("Läuft wieder Perfekt").
- 0.87.2 field: panel said "Batterie schwach", the fire sheet listed "Brand Wohnzimmer" as green "Abnormal" (BACnet life safety
  state 16 without fault flag). `fireDetectors()` / `fdInfo()`: a state text other than Ruhe/Normal/OK counts as fault (orange);
  fc20-cerberus-bacnet 0.4.1 also counts 16 as fault (summary.fault, tile Störung, notifyFault push).
- 0.87.3 field (sheet photo): "Abnormal (Wartung, z. B. Batterie)" pushed the detector name out of the row (horizontal scroll).
  `fireDetectors()` drops a trailing "(…)" from texts over 12 chars (full text in the title), CSS `.mrow.det > b` ellipsis /
  max-width 55 %, name min-width 4em, button flex none. Checked with a static page in Playwright.
- 0.87.4 field (sheet photo): info inputs "Mio 1 Keller offen" etc. (NOX profile 1 "Kein Alarm", not counted for ready) were
  listed as red open detectors -> main `detectorsOf()` skips NOX inputs whose `<base>.noAlarm` (nox 0.1.8) is true; the list is
  built on saving the layout, so the owner has to save once. Adapter test.
- Ideas not done yet: none open in SmartView. Time switch "dunkel, frühestens ab" not needed (owner: already covered).
- 0.43.1: wallbox tile with the ocpp adapter (owner's FoxESS-made wallbox): `OCPP_TEXT` / `wbStatusText()` translate the connector
  status for status/plugged.

## Conventions

- UI texts and README in German, code and comments in English.
- Bump `version` in both `package.json` and `io-package.json` and add a `news` entry.
- Install on the ioBroker host: `iobroker url https://github.com/andreaslampl/ioBroker.smartview`.
- Run `npm test` before committing.
- Don't put the owner's IP addresses in the repository (use x.x.x.x / 192.168.1.x examples).
- Controlling stays limited to data points configured as control fields in the layout.
