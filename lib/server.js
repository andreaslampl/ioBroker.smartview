'use strict';

/*
 * Web server for SmartView, the same app on HTTP (touch PC, VIS iframe) and HTTPS (iPhone home
 * screen app with push - needs the own CA installed once):
 *   /                      the app (www/), /manifest.json, /sw.js
 *   /lite                  SmartView Lite for old browsers (www/lite.html, lite.js in ES5)
 *   /zertifikat            certificate install page, /smartview-ca.crt, /smartview.mobileconfig
 *   /api/layout            GET / PUT (editor)
 *   /api/objects, /api/values  object browser for the editor
 *   /api/cameras           livecam cameras
 *   /api/upload?name=      upload of a floor plan image -> {file}
 *   /api/push/*            key, subscribe, unsubscribe, status, test
 *   /api/homekit[/devices] homekit-easy: instance + last sync, its devices to take over (editor)
 *   /api/history?page=&tile=&hours=&end=   chart data of a tile (history / sql / influxdb adapter)
 *   /api/energy            instances of the energie adapter (editor); /api/energy/day?instance=&date= day chart
 *   /files/<name>          uploaded images
 *   /cam/<camera>.jpg|.mjpeg  livecam images through this server (no mixed content on HTTPS)
 *   /ws                    live values and commands
 *   /api/login, /api/logout, /api/users   users (optional, lib/users.js)
 * Optional access key: ?key=... once, then a cookie. With users every request needs a session
 * (cookie sv_session) and is limited to the user's pages and rights - checked here, not in the app.
 */

const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { WebSocketServer } = require('ws');
const { stateIds, tileWriteIds, pinFreeValues, cameraIds, ICONS, TYPES } = require('./layout');
const QRCode = require('qrcode');
const totp = require('./totp');
const { resolvePins, publicLayout, protectedIds, pinFree, pinHashesFor, pinSig, PinGuard } = require('./pin');
const { rights, layoutFor } = require('./users');
const RefLogic = require('../www/reflogic');
const { caDer, mobileconfig } = require('./certs');
const { certPage } = require('./pages');
const { TONE_LABELS, toneEngine } = require('./tones');

const WWW = path.join(__dirname, '..', 'www');
const TYPES_MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.json': 'application/json; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
};

class SmartServer {
    /**
     * @param {object} o
     * @param {import('./layout').LayoutStore} o.store
     * @param {import('./push').Push} o.push
     * @param {object} o.adapter {stateInfo(id), setValue(id, val), objectList(fresh), stateValues(ids),
     *   cameras(), cameraUrl(id, kind), layoutChanged(), pushTest()}
     */
    constructor({ store, push, adapter, users = null, usersOff = false, intercom = null, accessKey = '', allowEdit = true, certs = null, proxyIps = [], externalLock = 'none', external2fa = true, remote = null, log }) {
        // access from outside through an own reverse proxy (e.g. a VPS with Caddy + WireGuard): requests from these
        // addresses always need a user login; externalLock 'pin' = PIN tiles not switchable, 'read' = only viewing
        this.proxyIps = new Set(proxyIps.map(a => String(a).trim()).filter(Boolean));
        this.externalLock = ['pin', 'read'].includes(externalLock) ? externalLock : 'none';
        this.external2fa = external2fa !== false; // from outside: password + authenticator code
        // remote access without VPN (Tailscale Funnel / own relay server): they only forward to internal ports on
        // 127.0.0.1, so everything arriving there is "from outside". remote = {funnelPort, relayPort, visitor(port)}
        this.remote = remote;
        this.totpPending = new Map(); // userId -> {secret, until} while the QR code is shown
        this.users = users;
        this.usersOff = usersOff;
        this.intercom = intercom;
        this.store = store;
        this.push = push;
        this.adapter = adapter;
        this.accessKey = accessKey;
        this.allowEdit = allowEdit;
        this.certs = certs;
        this.log = log;
        this.servers = [];
        this._version = 0; // bumped when users change (rights of open connections)
        this.wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
        this.pinGuard = new PinGuard();
        this.wss.on('connection', (ws, req) => this._client(ws, req));
    }

    _makeServer(secure, tls = () => this._tls()) {
        const handler = (req, res) => {
            this._handle(req, res, secure).catch(err => {
                if (!res.headersSent) {
                    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
                }
                res.end(err.message);
            });
        };
        const server = secure ? https.createServer(tls(), handler) : http.createServer(handler);
        server.secure = secure;
        server.tls = tls;
        server.on('upgrade', (req, socket, head) => {
            const url = new URL(req.url, 'http://localhost');
            const r = this._external(req) && !this.usersEnabled ? null : this._rights(req);
            if (url.pathname === '/intercom/ws' && this.intercom && this._allowed(req, url) && r && r.intercom) {
                this.intercom.handleUpgrade(req, socket, head);
                return;
            }
            if (url.pathname !== '/ws' || !this._allowed(req, url) || !r) {
                socket.destroy();
                return;
            }
            this.wss.handleUpgrade(req, socket, head, ws => this.wss.emit('connection', ws, req));
        });
        server.on('clientError', (err, socket) => socket.destroy());
        this.servers.push(server);
        return server;
    }

    /** Let's Encrypt certificate (acme adapter) if there is one, else the own one. */
    _tls() {
        const t = this.certs.trusted;
        return t ? { cert: t.cert, key: t.key } : { cert: this.certs.server.cert, key: this.certs.server.key };
    }

    /** The certificate was renewed: new connections use it at once. */
    updateCertificate() {
        for (const s of this.servers) {
            if (s.secure) {
                s.setSecureContext(s.tls());
            }
        }
    }

    listen(port, secure, host = '0.0.0.0', tls) {
        const server = this._makeServer(secure, tls);
        return new Promise((resolve, reject) => {
            server.once('error', err => {
                this.servers = this.servers.filter(x => x !== server);
                reject(err);
            });
            server.listen(port, host, () => {
                server.removeListener('error', reject);
                resolve(server.address());
            });
        });
    }

    close() {
        if (this.intercom) {
            this.intercom.close();
        }
        for (const ws of this.wss.clients) {
            ws.terminate();
        }
        return Promise.all(
            this.servers.map(s => {
                s.closeAllConnections();
                return new Promise(resolve => s.close(() => resolve()));
            }),
        );
    }

    // ---------------- access ----------------

    _cookieKey(req) {
        const m = /(?:^|;\s*)sv_key=([^;]+)/.exec(req.headers.cookie || '');
        return m ? decodeURIComponent(m[1]) : '';
    }

    _session(req) {
        const m = /(?:^|;\s*)sv_session=([^;]+)/.exec(req.headers.cookie || '');
        return m ? decodeURIComponent(m[1]) : '';
    }

    get usersEnabled() {
        return Boolean(this.users && this.users.enabled && !this.usersOff);
    }

    /** Rights of the request (see lib/users.js); null = login needed. */
    _rights(req) {
        const enabled = this.usersEnabled;
        return rights(enabled ? this.users.session(this._session(req), this._external(req) && this.external2fa) : null, enabled);
    }

    _sessionCookie(token, secure) {
        const age = token ? 315360000 : 0;
        return `sv_session=${encodeURIComponent(token)}; Path=/; Max-Age=${age}; SameSite=Lax${secure ? '; Secure' : ''}; HttpOnly`;
    }

    /** Request came through the reverse proxy for access from outside. */
    _external(req) {
        return this._remoteKind(req) !== '' || (this.proxyIps.size > 0 && this.proxyIps.has(String(req.socket.remoteAddress || '').replace(/^::ffff:/, '')));
    }

    /** 'funnel' / 'relay' when the request came in on one of the internal remote access ports */
    _remoteKind(req) {
        const r = this.remote;
        const lp = req.socket.localPort;
        if (!r || !lp) {
            return '';
        }
        return lp === r.funnelPort ? 'funnel' : lp === r.relayPort ? 'relay' : '';
    }

    /** Address of the browser: behind the proxy the one it reports (last X-Forwarded-For entry), else the socket's. */
    _ip(req) {
        const own = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
        const kind = this._remoteKind(req);
        if (kind === 'relay') {
            // the relay client knows the visitor's address by the local source port of its connection
            const v = this.remote.visitor && this.remote.visitor(req.socket.remotePort);
            return `${v || 'extern'} (von außen)`;
        }
        if (kind === 'funnel') {
            // Tailscale appends the real address as the LAST X-Forwarded-For entry (earlier ones can be forged)
            const fwd = String(req.headers['x-forwarded-for'] || '').split(',').map(x => x.trim()).filter(Boolean).pop();
            return `${fwd || 'extern'} (von außen)`;
        }
        if (this._external(req)) {
            const fwd = String(req.headers['x-forwarded-for'] || '').split(',').map(x => x.trim()).filter(Boolean).pop();
            return fwd ? `${fwd} (von außen)` : `${own} (von außen)`;
        }
        return own;
    }

    _allowed(req, url) {
        if (!this.accessKey) {
            return true;
        }
        return url.searchParams.get('key') === this.accessKey || this._cookieKey(req) === this.accessKey;
    }

    // ---------------- http ----------------

    _json(res, status, data) {
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(data === undefined ? '' : JSON.stringify(data));
    }

    async _body(req, limit = 2e6, raw = false) {
        const chunks = [];
        let size = 0;
        for await (const c of req) {
            size += c.length;
            if (size > limit) {
                throw new Error('Zu groß');
            }
            chunks.push(c);
        }
        const buf = Buffer.concat(chunks);
        if (raw) {
            return buf;
        }
        const text = buf.toString('utf8');
        return text ? JSON.parse(text) : {};
    }

    async _handle(req, res, secure) {
        const url = new URL(req.url, 'http://localhost');
        const p = url.pathname;
        // from outside only with users (a login is the minimum on the internet)
        if (this._external(req) && !this.usersEnabled) {
            res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>SmartView</title>' +
                '<body style="font-family:sans-serif;background:#0f1216;color:#e8eaed;padding:24px"><h2>SmartView von außen gesperrt</h2>' +
                '<p>Für den Zugriff aus dem Internet müssen in SmartView zuerst Benutzer angelegt werden (Menü → Benutzer, im Heimnetz).</p></body>');
            return;
        }
        const keyOk = this._allowed(req, url);
        if (keyOk && this.accessKey && url.searchParams.get('key') === this.accessKey && this._cookieKey(req) !== this.accessKey) {
            res.setHeader('Set-Cookie', `sv_key=${encodeURIComponent(this.accessKey)}; Path=/; Max-Age=315360000; SameSite=Lax${secure ? '; Secure' : ''}; HttpOnly`);
        }

        // ---- public: certificate, manifest, service worker, app files ----
        if (p === '/zertifikat') {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(certPage({ urls: this.adapter.urls(), hasCert: Boolean(this.certs), trusted: Boolean(this.certs && this.certs.trusted), secure }));
            return;
        }
        if (p === '/smartview-ca.crt' && this.certs) {
            res.writeHead(200, { 'Content-Type': 'application/x-x509-ca-cert', 'Content-Disposition': 'attachment; filename="smartview-ca.crt"' });
            res.end(caDer(this.certs.ca));
            return;
        }
        if (p === '/smartview.mobileconfig' && this.certs) {
            res.writeHead(200, { 'Content-Type': 'application/x-apple-aspen-config', 'Content-Disposition': 'attachment; filename="smartview.mobileconfig"' });
            res.end(mobileconfig(this.certs.ca, this.store.layout.title || 'SmartView'));
            return;
        }
        if (p === '/tones-engine.js') {
            // ring tones of livecam (lib/tones.js runs in the browser)
            res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
            res.end(`'use strict';\nconst TONE_LABELS = ${JSON.stringify(TONE_LABELS)};\nconst toneEngine = ${toneEngine.toString()};\n`);
            return;
        }
        if (p === '/manifest.json') {
            const title = this.store.layout.title || 'SmartView';
            const key = keyOk && this.accessKey ? `?key=${encodeURIComponent(this.accessKey)}` : '';
            return this._json(res, 200, {
                name: title,
                short_name: title,
                start_url: `./${key}`,
                scope: './',
                display: 'standalone',
                background_color: '#0f1216',
                theme_color: '#0f1216',
                icons: [
                    { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
                    { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
                ],
            });
        }

        // ---- protected ----
        if (p.startsWith('/api/') || p.startsWith('/files/') || p.startsWith('/cam/') || p.startsWith('/web/')) {
            if (!keyOk) {
                res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
                res.end('Zugriff verweigert: Schlüssel fehlt (?key=...)');
                return;
            }
            return this._api(req, res, url, p, secure);
        }

        // SmartView Lite for old devices (iPad with iOS 9): www/lite.html + lite.js (ES5)
        const file = p === '/' ? 'index.html' : p === '/lite' || p === '/lite/' ? 'lite.html' : p.slice(1);
        // app files and www/vendor/ (pdf.js for the PDF import of floor plans)
        if (/^(vendor\/)?[\w.-]+$/.test(file) && TYPES_MIME[path.extname(file)]) {
            const full = path.join(WWW, file);
            if (fs.existsSync(full)) {
                const headers = { 'Content-Type': TYPES_MIME[path.extname(file)], 'Cache-Control': 'no-cache' };
                if (file === 'sw.js') {
                    headers['Service-Worker-Allowed'] = '/';
                }
                res.writeHead(200, headers);
                fs.createReadStream(full).pipe(res);
                return;
            }
        }
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Nicht gefunden');
    }

    async _api(req, res, url, p, secure) {
        // ---- doorbell state for the monitor wake-up script on the touch PC (tools/monitor-wecker.ps1): only a yes/no,
        // so the access key is enough (no user login) ----
        if (p === '/api/ring' && req.method === 'GET') {
            if (this._external(req)) {
                return this._json(res, 403, { error: 'Nur im Heimnetz' });
            }
            const d = this.adapter.dnd ? this.adapter.dnd() : null;
            return this._json(res, 200, { ringing: Boolean(this.adapter.ringing && this.adapter.ringing()), dnd: Boolean(d && d.on) });
        }
        // ---- login: works without a session ----
        if (p === '/api/login' && req.method === 'POST') {
            if (!this.usersEnabled) {
                return this._json(res, 200, { ok: true });
            }
            const body = await this._body(req, 4096);
            const ip = this._ip(req);
            try {
                const mfa = this._external(req) && this.external2fa;
                const token = this.users.login(body.name, body.password, ip, req.headers['user-agent'], { mfa, code: body.code });
                res.setHeader('Set-Cookie', this._sessionCookie(token, secure));
                this.log.info(`SmartView: ${String(body.name).slice(0, 40)} logged in from ${ip}`);
                return this._json(res, 200, { ok: true });
            } catch (err) {
                this.log.warn(`SmartView: failed login for "${String(body.name || '').slice(0, 40)}" from ${ip}`);
                return this._json(res, 403, { error: err.message });
            }
        }
        if (p === '/api/logout' && req.method === 'POST') {
            if (this.users) {
                this.users.logout(this._session(req));
            }
            res.setHeader('Set-Cookie', this._sessionCookie('', secure));
            return this._json(res, 200, { ok: true });
        }
        const r = this._rights(req);
        if (!r) {
            if (p === '/api/layout') {
                // the app shows the login form; the names are not listed
                return this._json(res, 401, { error: 'Bitte anmelden', login: true, twofa: this._external(req) && this.external2fa, title: this.store.layout.title || 'SmartView' });
            }
            res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Bitte anmelden');
            return;
        }
        const adminOnly = () => {
            if (r.admin) {
                return false;
            }
            this._json(res, 403, { error: 'Nur für Administratoren' });
            return true;
        };
        if (p === '/api/layout' && req.method === 'GET') {
            return this._json(res, 200, {
                layout: publicLayout(layoutFor(this.store.layout, r)),
                allowEdit: this.allowEdit && r.admin,
                icons: ICONS,
                types: Object.keys(TYPES),
                me: { usersEnabled: this.usersEnabled, name: r.user ? r.user.name : '', admin: r.admin, control: r.control, manageUsers: Boolean(this.users) && this.allowEdit && r.admin, totp: Boolean(r.user && r.user.totp), recoveryLeft: r.user && r.user.totp ? (r.user.recovery || []).length : 0, external: this._external(req), remote: this._remoteKind(req) },
            });
        }
        // ---- remote access without VPN: status / address / relay key (admins, only at home) ----
        if (p.startsWith('/api/remote') && this.adapter.remoteInfo) {
            if (!r.admin) {
                return this._json(res, 403, { error: 'Nur für Administratoren' });
            }
            if (this._external(req)) {
                return this._json(res, 403, { error: 'Fernzugang lässt sich nur im Heimnetz ändern' });
            }
            if (p === '/api/remote' && req.method === 'GET') {
                const info = await this.adapter.remoteInfo();
                info.withoutTotp = this.users ? this.users.list().filter(u => !u.totp).map(u => u.name) : [];
                info.usersEnabled = this.usersEnabled;
                if (info.url) {
                    info.qr = await QRCode.toString(info.url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
                }
                return this._json(res, 200, info);
            }
            if (p === '/api/remote/action' && req.method === 'POST') {
                const body = await this._body(req, 4096);
                try {
                    await this.adapter.remoteAction(String(body.action || ''));
                } catch (err) {
                    return this._json(res, 400, { error: err.message });
                }
                return this._json(res, 200, { ok: true });
            }
            return this._json(res, 404, { error: 'Unbekannt' });
        }
        // ---- own authenticator (second factor for access from outside) ----
        if (p.startsWith('/api/2fa/') && req.method === 'POST') {
            if (!r.user) {
                return this._json(res, 400, { error: 'Nur mit Benutzern' });
            }
            if (this._external(req)) {
                return this._json(res, 403, { error: 'Zwei-Faktor lässt sich nur im Heimnetz ändern' });
            }
            const body = await this._body(req, 4096);
            const user = this.users.byId(r.user.id);
            if (p === '/api/2fa/start') {
                const secret = totp.newSecret();
                this.totpPending.set(user.id, { secret, until: Date.now() + 10 * 60000 });
                const link = totp.uri(this.store.layout.title || 'SmartView', user.name, secret);
                const qr = await QRCode.toString(link, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
                return this._json(res, 200, { secret: secret.replace(/(.{4})/g, '$1 ').trim(), uri: link, qr });
            }
            if (p === '/api/2fa/confirm') {
                const pend = this.totpPending.get(user.id);
                if (!pend || pend.until < Date.now()) {
                    return this._json(res, 400, { error: 'Abgelaufen – bitte neu beginnen' });
                }
                const k = totp.verify(pend.secret, body.code);
                if (k < 0) {
                    return this._json(res, 403, { error: 'Code passt nicht – Uhrzeit am Handy prüfen und den aktuellen Code eingeben' });
                }
                this.totpPending.delete(user.id);
                this.users.setTotp(user.id, pend.secret, k);
                const recovery = this.users.newRecovery(user.id);
                this.log.info(`SmartView: ${user.name} hat die Zwei-Faktor-Anmeldung eingerichtet`);
                return this._json(res, 200, { ok: true, recovery });
            }
            if (p === '/api/2fa/recovery') {
                // new recovery codes (the old ones stop working); needs a current code from the app
                if (!user.totp || totp.verify(user.totp, body.code, user.totpUsed) < 0) {
                    return this._json(res, 403, { error: 'Code passt nicht' });
                }
                return this._json(res, 200, { recovery: this.users.newRecovery(user.id) });
            }
            if (p === '/api/2fa/off') {
                if (!user.totp || totp.verify(user.totp, body.code, user.totpUsed) < 0) {
                    return this._json(res, 403, { error: 'Code passt nicht' });
                }
                this.users.setTotp(user.id, '');
                this.log.info(`SmartView: ${user.name} hat die Zwei-Faktor-Anmeldung ausgeschaltet`);
                return this._json(res, 200, { ok: true });
            }
            return this._json(res, 404, { error: 'Unbekannt' });
        }
        if (p === '/api/users' && req.method === 'GET') {
            if (adminOnly()) {
                return;
            }
            return this._json(res, 200, { users: this.users ? this.users.list() : [], pages: this.store.layout.pages.map(pg => ({ id: pg.id, name: pg.name })), emergency: this.usersOff });
        }
        if (p === '/api/users' && req.method === 'PUT') {
            if (adminOnly()) {
                return;
            }
            if (!this.users || !this.allowEdit) {
                return this._json(res, 403, { error: 'Bearbeiten ist in den Instanz-Einstellungen gesperrt' });
            }
            const wasEnabled = this.users.enabled;
            const list = this.users.save(await this._body(req, 64 * 1024), this.store.layout.pages.map(pg => pg.id));
            const me = r.user && this.users.byId(r.user.id);
            let stay = null;
            if (this.users.enabled && !this.usersOff) {
                if (!wasEnabled) {
                    // whoever creates the first users is logged in as the (first) admin
                    stay = list.find(u => u.admin).id;
                } else if (me && !this.users.session(this._session(req))) {
                    // own password changed: stay logged in
                    stay = me.id;
                }
            }
            if (stay) {
                const mfa = this._external(req) && Boolean(me && me.totp);
                res.setHeader('Set-Cookie', this._sessionCookie(this.users.createSession(stay, req.headers['user-agent'], mfa), secure));
            }
            this.log.info(`SmartView: users saved (${list.length})`);
            this._version++;
            this._broadcast({ type: 'layout' });
            return this._json(res, 200, { users: list });
        }
        // SmartView Lite: own tile order of one page (only this field changes; the app's layout stays as it is)
        if (p === '/api/liteorder' && req.method === 'POST') {
            if (adminOnly()) {
                return;
            }
            if (!this.allowEdit) {
                return this._json(res, 403, { error: 'Bearbeiten ist in den Instanz-Einstellungen gesperrt' });
            }
            const body = await this._body(req, 64 * 1024);
            const copy = JSON.parse(JSON.stringify(this.store.layout));
            const page = copy.pages.find(x => x.id === body.page);
            if (!page || !Array.isArray(body.order)) {
                return this._json(res, 400, { error: 'Unbekannte Seite' });
            }
            page.liteOrder = body.order;
            const saved = this.store.save(copy);
            await this.adapter.layoutChanged();
            this._broadcast({ type: 'layout' });
            return this._json(res, 200, { order: (saved.pages.find(x => x.id === body.page) || {}).liteOrder || [] });
        }
        if (p === '/api/layout' && req.method === 'PUT') {
            if (adminOnly()) {
                return;
            }
            if (!this.allowEdit) {
                return this._json(res, 403, { error: 'Bearbeiten ist in den Instanz-Einstellungen gesperrt' });
            }
            const body = await this._body(req);
            // alarm tiles: the detectors of their areas from the NOX / SPC adapter
            await this.adapter.fillDetectors(body);
            const saved = this.store.save(resolvePins(body, this.store.layout));
            await this.adapter.layoutChanged();
            this._broadcast({ type: 'layout' });
            return this._json(res, 200, publicLayout(saved));
        }
        if (['/api/objects', '/api/values', '/api/cameras', '/api/upload'].includes(p) && adminOnly()) {
            return;
        }
        if (p === '/api/objects') {
            const { list, folders } = await this.adapter.objectList(url.searchParams.get('fresh') === '1');
            const body = Buffer.from(JSON.stringify({ states: list, folders }));
            const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
            if (/\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
                res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip' });
                res.end(zlib.gzipSync(body));
            } else {
                res.writeHead(200, headers);
                res.end(body);
            }
            return;
        }
        if (p === '/api/values' && req.method === 'POST') {
            const ids = await this._body(req);
            return this._json(res, 200, await this.adapter.stateValues(Array.isArray(ids) ? ids.map(String) : []));
        }
        if (p === '/api/cameras') {
            return this._json(res, 200, await this.adapter.cameras());
        }
        if (p === '/api/upload' && req.method === 'POST') {
            if (!this.allowEdit) {
                return this._json(res, 403, { error: 'Bearbeiten ist gesperrt' });
            }
            const data = await this._body(req, 20e6, true);
            return this._json(res, 200, { file: this.store.saveFile(url.searchParams.get('name') || 'bild.png', data) });
        }
        // sent messages ("Meldungen"): only those of pages this user may see (no page = for everybody)
        if (p === '/api/pushlog' && req.method === 'GET') {
            const all = this.adapter.pushLog ? this.adapter.pushLog() : [];
            return this._json(res, 200, { keep: this.store.layout.pushKeep || 7, entries: r.pages ? all.filter(e => !e.page || r.pages.has(e.page)) : all });
        }
        const lm = /^\/api\/pushlog\/([a-z0-9]+)\.jpg$/.exec(p);
        if (lm && req.method === 'GET') {
            const e = (this.adapter.pushLog ? this.adapter.pushLog() : []).find(x => x.id === lm[1] && x.image);
            const file = e && (!r.pages || !e.page || r.pages.has(e.page)) && this.adapter.pushLogImage ? this.adapter.pushLogImage(e.id) : null;
            if (!file || !fs.existsSync(file)) {
                return this._json(res, 404, { error: 'Kein Foto' });
            }
            res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400' });
            fs.createReadStream(file).pipe(res);
            return;
        }
        if (p === '/api/timers' && req.method === 'GET') {
            const all = this.adapter.timers();
            if (!r.pages) {
                return this._json(res, 200, all);
            }
            const timers = {};
            for (const [key, t] of Object.entries(all.timers || {})) {
                if (r.pages.has(key.split('/')[0])) {
                    timers[key] = t;
                }
            }
            return this._json(res, 200, { ...all, timers });
        }
        const tm = /^\/api\/timers\/([\w-]+)\/([\w-]+)$/.exec(p);
        if (tm && req.method === 'PUT') {
            // time switches are part of operating, not of editing the layout: allowed without edit mode
            if (!r.control || (r.pages && !r.pages.has(tm[1]))) {
                return this._json(res, 403, { error: 'Keine Berechtigung' });
            }
            // PIN protected tile: the time switch acts without a PIN later, so it can only be saved with the PIN
            const tile = this.adapter.tileByKey(`${tm[1]}/${tm[2]}`);
            const body = await this._body(req);
            const hashes = tile ? pinHashesFor(this.store.layout, tile, tileWriteIds) : [];
            if (this._external(req) && (this.externalLock === 'read' || (this.externalLock === 'pin' && hashes.length))) {
                return this._json(res, 403, { error: 'Von außen gesperrt (Einstellung der SmartView-Instanz)' });
            }
            if (hashes.length) {
                const addr = this._ip(req);
                if (!body.pin) {
                    return this._json(res, 403, { error: 'PIN nötig', pin: 'need' });
                }
                const result = this.pinGuard.check(addr, String(body.pin), hashes);
                if (result !== 'ok') {
                    this.log.warn(`SmartView: ${result === 'locked' ? 'PIN gesperrt (zu viele Fehlversuche)' : 'falsche PIN'} für die Zeitschaltuhr ${tm[1]}/${tm[2]} von ${addr}`);
                    return this._json(res, 403, { error: result === 'locked' ? 'Zu viele Fehlversuche – 5 Minuten gesperrt' : 'Falsche PIN', pin: result });
                }
                this.log.info(`SmartView: Zeitschaltuhr ${tm[1]}/${tm[2]} mit PIN gespeichert von ${addr}`);
            }
            delete body.pin;
            const saved = this.adapter.setTimer(`${tm[1]}/${tm[2]}`, body, pinSig(hashes));
            this._broadcast({ type: 'timers' });
            return this._json(res, 200, saved);
        }
        if (p === '/api/telegram' && req.method === 'GET') {
            if (adminOnly()) {
                return;
            }
            return this._json(res, 200, { instances: await this.adapter.telegramInstances() });
        }
        if (p === '/api/telegram/test' && req.method === 'POST') {
            if (adminOnly()) {
                return;
            }
            if (!this.store.layout.telegram.instance) {
                return this._json(res, 400, { error: 'Zuerst die Telegram-Instanz wählen und die Ansicht speichern' });
            }
            const sent = await this.adapter.telegramTest();
            return this._json(res, 200, { sent });
        }
        if (p === '/api/energy') {
            if (adminOnly()) {
                return;
            }
            return this._json(res, 200, { instances: await this.adapter.energyInstances(), chargers: this.adapter.chargerInstances ? await this.adapter.chargerInstances() : [], fc20: this.adapter.fc20Instances ? await this.adapter.fc20Instances() : [], radios: this.adapter.radioInstances ? await this.adapter.radioInstances() : [], fireDevs: this.adapter.fireDevices ? await this.adapter.fireDevices().catch(() => []) : [], robots: this.adapter.robotDevices ? await this.adapter.robotDevices().catch(() => []) : [], cars: this.adapter.carDevices ? await this.adapter.carDevices().catch(() => []) : [], appliances: this.adapter.applianceDevices ? await this.adapter.applianceDevices().catch(() => []) : [] });
        }
        if (p === '/api/history') {
            // chart of a tile the user can see (chart / value / multi tiles; only their own data points)
            if (!this.adapter.history) {
                return this._json(res, 404, { error: 'nicht verfügbar' });
            }
            const view = RefLogic.resolveAll(layoutFor(this.store.layout, r));
            const page = view.pages.find(pg => pg.id === url.searchParams.get('page'));
            const tile = page && page.tiles.find(t => t.id === url.searchParams.get('tile'));
            if (!tile || !['chart', 'value', 'multi'].includes(tile.type)) {
                return this._json(res, 403, { error: 'Keine passende Kachel' });
            }
            return this._json(res, 200, await this.adapter.history(tile, Number(url.searchParams.get('hours')) || 24, Number(url.searchParams.get('end')) || 0));
        }
        if (p === '/api/weather/places') {
            // place search in the weather tile dialog (editor)
            if (adminOnly()) {
                return;
            }
            try {
                return this._json(res, 200, { places: this.adapter.weatherPlaces ? await this.adapter.weatherPlaces(url.searchParams.get('q') || '') : [] });
            } catch (err) {
                return this._json(res, 502, { error: err.message });
            }
        }
        if (p === '/api/history/instances') {
            if (adminOnly()) {
                return;
            }
            return this._json(res, 200, this.adapter.historyInstances ? await this.adapter.historyInstances() : { instances: [], default: '' });
        }
        if (p === '/api/energy/day') {
            // only for an energy tile the user can see
            const inst = url.searchParams.get('instance') || '';
            const visible = layoutFor(this.store.layout, r).pages.some(pg => pg.tiles.some(t => t.type === 'energy' && t.instance === inst));
            if (!visible) {
                return this._json(res, 403, { error: 'Keine Energiefluss-Kachel für diese Instanz' });
            }
            const date = url.searchParams.get('date') || '';
            return this._json(res, 200, await this.adapter.energyDay(inst, /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null));
        }
        if (p === '/api/homekit' || p === '/api/homekit/devices') {
            if (adminOnly()) {
                return;
            }
            return this._json(res, 200, p === '/api/homekit' ? await this.adapter.homekit() : await this.adapter.homekitDevices());
        }
        if (p === '/api/whatsapp' && req.method === 'GET') {
            if (adminOnly()) {
                return;
            }
            return this._json(res, 200, { instances: await this.adapter.whatsappInstances() });
        }
        if (p === '/api/whatsapp/test' && req.method === 'POST') {
            if (adminOnly()) {
                return;
            }
            if (!this.store.layout.whatsapp.instance) {
                return this._json(res, 400, { error: 'Zuerst die WhatsApp-Instanz wählen und die Ansicht speichern' });
            }
            return this._json(res, 200, { sent: await this.adapter.whatsappTest() });
        }
        if (p === '/api/push/key') {
            return this._json(res, 200, { publicKey: this.push.publicKey });
        }
        if (p === '/api/push/subscribe' && req.method === 'POST') {
            const body = await this._body(req);
            this.push.subscribe(body.subscription, body.name);
            this.adapter.pushDevices(this.push.count);
            return this._json(res, 200, { ok: true });
        }
        if (p === '/api/push/unsubscribe' && req.method === 'POST') {
            const body = await this._body(req);
            this.push.unsubscribe(String(body.endpoint || ''));
            this.adapter.pushDevices(this.push.count);
            return this._json(res, 200, { ok: true });
        }
        if (p === '/api/push/status' && req.method === 'POST') {
            const body = await this._body(req);
            return this._json(res, 200, { registered: this.push.has(String(body.endpoint || '')), devices: this.push.count });
        }
        if (p === '/api/push/test' && req.method === 'POST') {
            const result = await this.push.send({ title: this.store.layout.title || 'SmartView', body: 'Test-Mitteilung – Mitteilungen funktionieren.', url: './', tag: 'test' });
            return this._json(res, 200, result);
        }
        let m = /^\/files\/([\w.-]+)$/.exec(p);
        if (m) {
            const full = this.store.filePath(m[1]);
            if (full && fs.existsSync(full)) {
                res.writeHead(200, {
                    'Content-Type': TYPES_MIME[path.extname(full).toLowerCase()] || 'application/octet-stream',
                    'Cache-Control': 'max-age=86400',
                    // uploaded SVGs must not run scripts
                    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:",
                    'X-Content-Type-Options': 'nosniff',
                });
                fs.createReadStream(full).pipe(res);
                return;
            }
        }
        m = /^\/api\/intercom\/history(?:\/(\d+)\.jpg)?$/.exec(p);
        if (m && this.intercom) {
            if (!r.intercom) {
                return this._json(res, 403, { error: 'Keine Berechtigung' });
            }
            return this.intercom.history(res, m[1]);
        }
        m = /^\/web\/(.+\.(png|jpe?g|gif|svg|webp|ico|bmp))$/i.exec(p);
        if (m) {
            // pictures of the ioBroker web adapter (VIS), e.g. symbols in an HTML table from a script
            return this._webFile(res, m[1], m[2].toLowerCase());
        }
        m = /^\/cam\/(.+)\.(jpg|mjpeg)$/.exec(p);
        if (m) {
            const cam = decodeURIComponent(m[1]);
            if (!r.admin && !cameraIds(layoutFor(this.store.layout, r)).includes(cam)) {
                return this._json(res, 403, { error: 'Keine Berechtigung' });
            }
            return this._camera(req, res, cam, m[2]);
        }
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Nicht gefunden');
    }

    /** A picture from the ioBroker web adapter (same host) - only image files, SVG without scripts. */
    async _webFile(res, file, ext) {
        const base = await this.adapter.webBase();
        if (!base || file.split('/').includes('..')) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Nicht gefunden');
            return;
        }
        const u = new URL(`${base}/${file.split('/').map(encodeURIComponent).join('/')}`);
        const lib = u.protocol === 'https:' ? https : http;
        const up = lib.get(u, { rejectUnauthorized: false, timeout: 10000 }, upRes => {
            const type = { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', ico: 'image/x-icon', bmp: 'image/bmp' }[ext];
            res.writeHead(upRes.statusCode || 502, {
                'Content-Type': type,
                'Cache-Control': 'max-age=86400',
                'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:",
                'X-Content-Type-Options': 'nosniff',
            });
            upRes.pipe(res);
        });
        up.on('timeout', () => up.destroy(new Error('timeout')));
        up.on('error', () => {
            if (!res.headersSent) {
                res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
            }
            res.end();
        });
    }

    /** Pass a livecam image/stream through. */
    async _camera(req, res, id, kind) {
        const target = await this.adapter.cameraUrl(id, kind);
        if (!target) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Kamera nicht gefunden');
            return;
        }
        const u = new URL(target);
        if (kind === 'jpg') {
            u.searchParams.set('fresh', '1');
        }
        const lib = u.protocol === 'https:' ? https : http;
        const up = lib.get(u, { rejectUnauthorized: false, timeout: 15000 }, upRes => {
            // single pictures with a time stamp in the address (?t=) may be kept briefly: the address is unique anyway, and
            // SmartView Lite preloads the next picture and then shows the same address (old Safari would load it twice)
            const stamped = kind === 'jpg' && /[?&]t=\d+/.test(req.url || '');
            const headers = { 'Content-Type': upRes.headers['content-type'] || 'image/jpeg', 'Cache-Control': stamped ? 'private, max-age=60' : 'no-store' };
            res.writeHead(upRes.statusCode || 502, headers);
            upRes.pipe(res);
        });
        up.on('timeout', () => up.destroy(new Error('timeout')));
        up.on('error', err => {
            if (!res.headersSent) {
                res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
            }
            res.end(`Kamera nicht erreichbar: ${err.message}`);
        });
        res.on('close', () => up.destroy());
    }

    // ---------------- live values ----------------

    /** What a connection may read and write - with users checked again on every use. */
    _access(ws) {
        if (ws.access && ws.access.version === this._version && ws.access.layout === this.store.layout) {
            return ws.access;
        }
        const r = ws.external && !this.usersEnabled ? null : this.usersEnabled ? rights(this.users.session(ws.token, ws.external && this.external2fa), true) : rights(null, false);
        const view = r ? layoutFor(this.store.layout, r) : null;
        // links ("Verknüpfung") count with the data points of their original - only if the user can see the original
        const { read, write } = view ? stateIds(RefLogic.resolveAll(view)) : { read: [], write: [] };
        // data points of PIN protected tiles (of the whole layout: a tile on another page protects them too)
        const pins = protectedIds(this.store.layout, tileWriteIds); // originals carry the PIN, links write the same ids
        const free = pinFree(this.store.layout, tileWriteIds, pinFreeValues); // e.g. arming without PIN
        let canWrite = r && r.control ? write : [];
        let control = Boolean(r && r.control);
        if (ws.external && this.externalLock === 'read') {
            canWrite = [];
            control = false;
        } else if (ws.external && this.externalLock === 'pin') {
            canWrite = canWrite.filter(id => !pins.has(id));
        }
        ws.access = { version: this._version, layout: this.store.layout, view, user: r && r.user ? r.user.name || '' : '', control, ok: Boolean(r), read: new Set(read), write: new Set(canWrite), pins, free };
        if (!r) {
            ws.close();
        }
        return ws.access;
    }

    _client(ws, req) {
        ws.token = this._session(req);
        ws.external = this._external(req);
        ws.addr = this._ip(req);
        const { read, write, pins, free } = this._access(ws);
        const states = {};
        for (const id of read) {
            states[id] = this.adapter.stateInfo(id);
        }
        this._send(ws, {
            type: 'init',
            states,
            writable: [...write],
            // ventilation tiles: commands go through the adapter, their first contact carries the PIN
            pinIds: [...write, ...this._ventPinIds(ws)].filter(id => pins.has(id)),
            pinFree: Object.fromEntries([...free].filter(([id]) => write.has(id)).map(([id, v]) => [id, [...v]])),
            locks: this.adapter.locks ? this.adapter.locks() : {},
            dnd: this.adapter.dnd ? this.adapter.dnd() : null,
            apps: this.adapter.appliances ? this.adapter.appliances() : {},
            waste: this.adapter.waste ? this.adapter.waste() : {},
            weather: this.adapter.weather ? this.adapter.weather() : {},
            colors: this.adapter.colors ? this.adapter.colors() : {},
            vents: this.adapter.vents ? this.adapter.vents() : {},
            now: Date.now(),
            web: this.adapter.webInfo ? this.adapter.webInfo() : null,
            pending: this.adapter.pending ? this.adapter.pending() : {},
        });
        ws.on('message', data => {
            let msg;
            try {
                msg = JSON.parse(data.toString());
            } catch {
                return;
            }
            if (msg.type === 'set' && typeof msg.id === 'string') {
                // only data points that the layout lets the page write
                if (!this._access(ws).write.has(msg.id)) {
                    this._send(ws, { type: 'error', text: `Nicht freigegeben: ${msg.id}` });
                    return;
                }
                if (!this._pinOk(ws, msg)) {
                    return;
                }
                // hold: push button tile held on the page (true = pressed, false = released)
                Promise.resolve(this.adapter.setValue(msg.id, msg.val, msg.hold === true ? { hold: true } : undefined)).catch(err => this._send(ws, { type: 'error', text: err.message }));
            }
            // "Haus verlassen" / "Ankommen": runs in the adapter (also delayed), one PIN for all protected data points
            if (msg.type === 'scene' && typeof msg.tile === 'string') {
                this._scene(ws, msg).catch(err => this._send(ws, { type: 'error', text: err.message }));
            }
            // "Nicht stören" from the menu (anyone who may switch)
            if (msg.type === 'dnd' && this.adapter.setDnd) {
                if (!this._access(ws).control) {
                    return this._send(ws, { type: 'error', text: 'Nur ansehen – du darfst hier nicht schalten' });
                }
                Promise.resolve(this.adapter.setDnd(Boolean(msg.on))).catch(err => this._send(ws, { type: 'error', text: err.message }));
            }
            // household appliance "Fertig" tapped away - only for a tile this user can see
            if (msg.type === 'appAck' && typeof msg.key === 'string' && this.adapter.appAck) {
                const [pid, tid] = msg.key.split('/');
                const view = this._access(ws).view;
                const page = view && view.pages.find(p => p.id === pid);
                if (page && page.tiles.some(t => t.id === tid && t.type === 'appliances')) {
                    this.adapter.appAck(msg.key);
                }
            }
            // waste calendar: fetch again now (button in the sheet)
            if (msg.type === 'wasteRefresh' && this.adapter.wasteRefresh) {
                if (!this._access(ws).control) {
                    return this._send(ws, { type: 'error', text: 'Nur ansehen – du darfst hier nicht schalten' });
                }
                Promise.resolve(this.adapter.wasteRefresh()).catch(err => this._send(ws, { type: 'error', text: err.message }));
            }
            // color light: presets, own color, color changer run in the adapter
            if (msg.type === 'color' && typeof msg.key === 'string' && typeof msg.action === 'string' && this.adapter.colorCommand) {
                this._color(ws, msg);
            }
            // ventilation: stage / automatic / boost run in the adapter (lib/ventctl.js)
            if (msg.type === 'vent' && typeof msg.key === 'string' && typeof msg.action === 'string' && this.adapter.ventCommand) {
                this._vent(ws, msg);
            }
            // impulse (gate push button): true, then false after `ms`
            if (msg.type === 'pulse' && typeof msg.id === 'string') {
                if (!this._access(ws).write.has(msg.id)) {
                    this._send(ws, { type: 'error', text: `Nicht freigegeben: ${msg.id}` });
                    return;
                }
                if (!this._pinOk(ws, msg)) {
                    return;
                }
                const ms = Math.min(5000, Math.max(200, Number(msg.ms) || 1000));
                Promise.resolve(this.adapter.setValue(msg.id, true))
                    .then(() => new Promise(r => setTimeout(r, ms)))
                    .then(() => this.adapter.setValue(msg.id, false, { force: true }))
                    .catch(err => this._send(ws, { type: 'error', text: err.message }));
            }
        });
        // keep connections through NAT/VPN alive and detect dead ones
        ws.alive = true;
        ws.on('pong', () => {
            ws.alive = true;
        });
    }

    async _scene(ws, msg) {
        const acc = this._access(ws);
        const page = acc.view && acc.view.pages.find(p => p.id === msg.page);
        const tile = page && page.tiles.find(t => t.id === msg.tile && (t.type === 'leave' || t.type === 'arrive'));
        if (!tile) {
            return this._send(ws, { type: 'error', text: 'Unbekannte Kachel' });
        }
        if (!acc.control) {
            return this._send(ws, { type: 'error', text: 'Nur ansehen – du darfst hier nicht schalten' });
        }
        const key = `${page.id}/${tile.id}`;
        const plan = this.adapter.scenePlan(tile);
        const sets = [];
        for (const m of [plan.now, plan.later, plan.alarmLater]) {
            for (const [id, v] of m) {
                // arming an alarm tile with "Scharfschalten ohne PIN" needs no PIN in the scene either
                if (acc.pins.has(id) && !(acc.free.has(id) && acc.free.get(id).has(String(v)))) sets.push(acc.pins.get(id));
            }
        }
        if (sets.length && ws.external && this.externalLock === 'pin') {
            return this._send(ws, { type: 'error', text: 'Von außen gesperrt: diese Szene schaltet PIN-geschützte Kacheln' });
        }
        if (sets.length) {
            if (!msg.pin) {
                return this._send(ws, { type: 'pin', scene: key, result: 'need' });
            }
            // one PIN for all: it has to fit every protected tile involved
            for (const hashes of new Set(sets)) {
                const result = this.pinGuard.check(ws.addr, String(msg.pin), hashes);
                if (result !== 'ok') {
                    this.log.warn(`SmartView: ${result === 'locked' ? 'PIN gesperrt (zu viele Fehlversuche)' : 'falsche PIN'} für ${tile.label || key} von ${ws.addr}`);
                    return this._send(ws, { type: 'pin', scene: key, result });
                }
            }
        }
        // the tile's own extra data points are allowed for this button only (they are not writable from the page)
        const allowed = new Set([...acc.write, ...(tile.extra || []).map(e => e.state)]);
        const res = await this.adapter.runScene(tile, page.id, { source: acc.user || ws.addr, allowed });
        this._send(ws, { type: 'scene', key, ...res });
    }

    _color(ws, msg) {
        const acc = this._access(ws);
        const [pid, tid] = msg.key.split('/');
        const page = acc.view && acc.view.pages.find(p => p.id === pid);
        const tile = page && page.tiles.find(t => t.id === tid && t.type === 'color');
        if (!tile) {
            return this._send(ws, { type: 'error', text: 'Unbekannte Kachel' });
        }
        const id = tile.state || tile.bright || tile.rgb;
        if (!id || !acc.write.has(id)) {
            return this._send(ws, { type: 'error', text: 'Nur ansehen – du darfst hier nicht schalten' });
        }
        if (!['toggle', 'on', 'off', 'next', 'preset', 'rgb', 'fx'].includes(msg.action) || !this._pinOk(ws, { ...msg, id })) {
            return;
        }
        Promise.resolve(this.adapter.colorCommand(msg.key, msg.action, msg.arg, acc.user || ws.addr)).catch(err => this._send(ws, { type: 'error', text: err.message }));
    }

    _ventPinIds(ws) {
        const view = this._access(ws).view;
        return view ? RefLogic.resolveAll(view).pages.flatMap(p => p.tiles).filter(t => t.type === 'vent' && (t.outputs || []).length).map(t => t.outputs[0]) : [];
    }

    _vent(ws, msg) {
        const acc = this._access(ws);
        const [pid, tid] = msg.key.split('/');
        const page = acc.view && acc.view.pages.find(p => p.id === pid);
        let tile = page && page.tiles.find(t => t.id === tid);
        // a link acts through its original (key = original's 'page/tile', the link must be in the user's view)
        if (!tile && acc.view) {
            const link = acc.view.pages.flatMap(p => p.tiles).find(t => t.type === 'ref' && t.ref === msg.key);
            const [op, ot] = msg.key.split('/');
            const opage = link && this.store.layout.pages.find(p => p.id === op);
            tile = opage && opage.tiles.find(t => t.id === ot);
        }
        if (!tile || tile.type !== 'vent' || !(tile.outputs || []).length) {
            return this._send(ws, { type: 'error', text: 'Unbekannte Kachel' });
        }
        if (!acc.control) {
            return this._send(ws, { type: 'error', text: 'Nur ansehen – du darfst hier nicht schalten' });
        }
        if (!['off', 'stage', 'auto', 'boost', 'boostoff'].includes(msg.action)) {
            return;
        }
        const id = tile.outputs[0];
        if (ws.external && this.externalLock === 'pin' && acc.pins.has(id)) {
            return this._send(ws, { type: 'error', text: 'Von außen gesperrt (PIN-Kachel)' });
        }
        if (!this._pinOk(ws, { ...msg, type: 'vent', id })) {
            return;
        }
        try {
            this.adapter.ventCommand(msg.key, msg.action, msg.arg, acc.user || ws.addr);
        } catch (err) {
            this._send(ws, { type: 'error', text: err.message });
        }
    }

    /** PIN protected data point: the command must carry the right PIN (wrong ones are counted per address). */
    _pinOk(ws, msg) {
        const acc = this._access(ws);
        const hashes = acc.pins.get(msg.id);
        if (!hashes) {
            return true;
        }
        // set with a value the tile allows without PIN (alarm tile: arming, switching a detector on)
        if (msg.type === 'set' && !msg.hold && acc.free.has(msg.id) && acc.free.get(msg.id).has(String(msg.val))) {
            this.log.info(`SmartView: Befehl ohne PIN (erlaubt) für ${msg.id} = ${msg.val} von ${ws.addr}`);
            return true;
        }
        if (!msg.pin) {
            this._send(ws, { type: 'pin', id: msg.id, result: 'need' });
            return false;
        }
        const result = this.pinGuard.check(ws.addr, String(msg.pin), hashes);
        if (result !== 'ok') {
            this.log.warn(`SmartView: ${result === 'locked' ? 'PIN gesperrt (zu viele Fehlversuche)' : 'falsche PIN'} für ${msg.id} von ${ws.addr}`);
            this._send(ws, { type: 'pin', id: msg.id, result });
            return false;
        }
        this.log.info(`SmartView: Befehl mit PIN für ${msg.id} von ${ws.addr}`);
        return true;
    }

    /** A data point of the layout changed. */
    stateChanged(id, info) {
        const text = JSON.stringify({ type: 'state', id, state: info });
        for (const ws of this.wss.clients) {
            if (ws.readyState === 1 && this._access(ws).read.has(id)) {
                ws.send(text);
            }
        }
    }

    ping() {
        if (this.intercom) {
            this.intercom.ping();
        }
        for (const ws of this.wss.clients) {
            if (!ws.alive) {
                ws.terminate();
                continue;
            }
            ws.alive = false;
            ws.ping();
        }
    }

    _send(ws, msg) {
        if (ws.readyState === 1) {
            ws.send(JSON.stringify(msg));
        }
    }

    /** "Nicht stören" on / off (switch or time window) */
    dndChanged(d) {
        this._broadcast({ type: 'dnd', dnd: d });
    }

    /** household appliances: {'page/tile/index': {status, since, runSince}} */
    pendingChanged(pending) {
        this._broadcast({ type: 'pending', pending });
    }

    ventsChanged(vents) {
        this._broadcast({ type: 'vents', vents, now: Date.now() });
    }

    colorsChanged(colors) {
        this._broadcast({ type: 'colors', colors });
    }

    /** a message was sent: pages fetch /api/pushlog again (filtered per user there) */
    pushLogChanged() {
        this._broadcast({ type: 'pushlog' });
    }

    /** weather forecasts fetched again: {'page/tile': {data, updated, error}} */
    weatherChanged(weather) {
        this._broadcast({ type: 'weather', weather });
    }

    /** waste calendars fetched again: {'page/tile': {entries, updated, error}} */
    wasteChanged(waste) {
        this._broadcast({ type: 'waste', waste });
    }

    appsChanged(apps) {
        this._broadcast({ type: 'apps', apps });
    }

    /** Wind/rain locks of blinds changed: {'page/tile': {reason, until}} */
    locksChanged(locks) {
        this._broadcast({ type: 'locks', locks });
    }

    _broadcast(msg) {
        const text = JSON.stringify(msg);
        for (const ws of this.wss.clients) {
            if (ws.readyState === 1) {
                ws.send(text);
            }
        }
    }
}

module.exports = { SmartServer };
