#!/bin/bash
# SmartView kiosk on a small PC with Debian 13 or Ubuntu Server LTS (no desktop): starts straight into SmartView in
# full screen (Chromium / Google Chrome, touch, speaker + microphone for the intercom) and wakes the monitor when the
# doorbell rings. Ubuntu ships Chromium only as a snap (slow, awkward in a kiosk) -> Google Chrome from Google's own
# apt repository there.
#
# Run once as root on a fresh install without desktop (Debian: only "SSH-Server" + "Standard-Systemwerkzeuge"):
#   bash kiosk-setup.sh
# The settings below are asked for when they are empty. Run it again any time to change them.
set -euo pipefail

# ---------------- settings ----------------
SV_URL="${SV_URL:-}"            # what the kiosk shows, e.g. https://deinname.duckdns.org  or  http://192.168.1.10:8098
SV_LOCAL="${SV_LOCAL:-}"        # SmartView in the LAN for the doorbell check (http, port 8098), e.g. http://192.168.1.10:8098
SV_KEY="${SV_KEY:-}"            # access key of SmartView, empty if none is set
HOSTS_NAME="${HOSTS_NAME:-}"    # DuckDNS name to resolve locally (works without internet), e.g. deinname.duckdns.org
HOSTS_IP="${HOSTS_IP:-}"        # LAN IP of the ioBroker for that name
SCREEN_OFF_MIN="${SCREEN_OFF_MIN:-0}"   # monitor off after this many minutes without touching (0 = never)
WAKE_DURING_DND="${WAKE_DURING_DND:-1}" # 1 = wake the monitor also during "Nicht stören"
SPK_VOL="${SPK_VOL:-1.0}"       # speaker volume at start (0.0-1.5)
TOUCH_MATRIX="${TOUCH_MATRIX:-}"    # touch calibration (libinput Calibration Matrix, 9 numbers); empty = none
SCREEN_OUTPUT="${SCREEN_OUTPUT:-}"  # screen output (e.g. HDMI-2, see xrandr); empty = external screen first, else the first one
MIC_VOL="${MIC_VOL:-0.8}"       # microphone volume at start (1.0 = 100 %, above = software gain)
MIC_BOOST="${MIC_BOOST:-1}"     # ALSA "Mic Boost" step (0-3, each +10 dB; empty = leave as it is) - 3 rauscht stark
KIOSK_USER=kiosk

if [ "$(id -u)" != 0 ]; then
    echo "Bitte als root starten (su - , dann: bash kiosk-setup.sh)" >&2
    exit 1
fi

# run again: keep the answers of the last run (/etc/smartview-kiosk.conf)
if [ -f /etc/smartview-kiosk.conf ]; then
    # shellcheck disable=SC1091
    eval "$(grep -E '^(SV_URL|SV_LOCAL|SV_KEY|SCREEN_OFF_MIN|WAKE_DURING_DND|HOSTS_NAME|HOSTS_IP|SPK_VOL|MIC_VOL|MIC_BOOST|SCREEN_OUTPUT|TOUCH_MATRIX)=' /etc/smartview-kiosk.conf | sed 's/^/OLD_/')"
    SV_URL="${SV_URL:-${OLD_SV_URL:-}}"
    SV_LOCAL="${SV_LOCAL:-${OLD_SV_LOCAL:-}}"
    SV_KEY="${SV_KEY:-${OLD_SV_KEY:-}}"
    SCREEN_OFF_MIN="${OLD_SCREEN_OFF_MIN:-$SCREEN_OFF_MIN}"
    WAKE_DURING_DND="${OLD_WAKE_DURING_DND:-$WAKE_DURING_DND}"
    HOSTS_NAME="${HOSTS_NAME:-${OLD_HOSTS_NAME:-}}"
    HOSTS_IP="${HOSTS_IP:-${OLD_HOSTS_IP:-}}"
    SPK_VOL="${OLD_SPK_VOL:-$SPK_VOL}"
    MIC_VOL="${OLD_MIC_VOL:-$MIC_VOL}"
    [ -n "${OLD_MIC_BOOST+x}" ] && MIC_BOOST="$OLD_MIC_BOOST"
    SCREEN_OUTPUT="${SCREEN_OUTPUT:-${OLD_SCREEN_OUTPUT:-}}"
    TOUCH_MATRIX="${TOUCH_MATRIX:-${OLD_TOUCH_MATRIX:-}}"
    KEEP_KEY=1
    echo "Vorhandene Einstellungen werden übernommen (ändern: nano /etc/smartview-kiosk.conf)."
fi

ask() { # ask VAR "question" [default]
    local cur="${!1}"
    if [ -z "$cur" ]; then
        read -r -p "$2${3:+ [$3]}: " cur
        cur="${cur:-${3:-}}"
    fi
    printf -v "$1" '%s' "$cur"
}
ask SV_URL "Adresse, die der Touch-PC zeigen soll (z. B. https://deinname.duckdns.org)"
ask SV_LOCAL "SmartView im Heimnetz für die Klingel-Abfrage (z. B. http://192.168.1.10:8098)"
[ -n "${KEEP_KEY:-}" ] || ask SV_KEY "Zugangsschlüssel von SmartView (leer lassen, wenn keiner)" ""
case "$SV_URL" in
    https://*.duckdns.org*)
        [ -n "$HOSTS_NAME" ] || HOSTS_NAME="$(printf '%s' "$SV_URL" | sed -E 's#^https://([^/:]+).*#\1#')"
        [ -n "$HOSTS_IP" ] || HOSTS_IP="$(awk -v n="$HOSTS_NAME" '$2 == n {print $1; exit}' /etc/hosts)"
        ask HOSTS_IP "IP des ioBroker für $HOSTS_NAME (damit es auch ohne Internet geht)"
        ;;
esac

echo "== Pakete installieren (dauert ein paar Minuten) =="
export DEBIAN_FRONTEND=noninteractive
DISTRO="$(. /etc/os-release && echo "${ID:-debian}")"
apt-get update
apt-get install -y --no-install-recommends \
    xserver-xorg xinit x11-xserver-utils xinput xdotool fonts-dejavu-core fonts-noto-color-emoji locales \
    pipewire pipewire-pulse wireplumber pipewire-alsa alsa-utils rtkit \
    curl ca-certificates gnupg dbus-user-session \
    unattended-upgrades
if [ "$DISTRO" = ubuntu ]; then
    # Ubuntu: Chromium only as a snap -> Google Chrome (.deb, updated by apt like everything else)
    install -d -m 755 /etc/apt/keyrings
    curl -fsSL https://dl.google.com/linux/linux_signing_key.pub | gpg --dearmor --yes -o /etc/apt/keyrings/google-chrome.gpg
    echo "deb [arch=amd64 signed-by=/etc/apt/keyrings/google-chrome.gpg] https://dl.google.com/linux/chrome/deb/ stable main" \
        >/etc/apt/sources.list.d/google-chrome.list
    apt-get update
    apt-get install -y google-chrome-stable
    BROWSER=google-chrome-stable
    PROFILE=google-chrome
else
    apt-get install -y chromium
    BROWSER=chromium
    PROFILE=chromium
fi

# German locale: Chromium shows times as 14:30 instead of 2:30 PM (time fields, dates)
if [ -f /etc/locale.gen ]; then
    sed -i 's/^# *\(de_AT.UTF-8 UTF-8\)/\1/' /etc/locale.gen
    grep -q '^de_AT.UTF-8' /etc/locale.gen || echo 'de_AT.UTF-8 UTF-8' >>/etc/locale.gen
    locale-gen
else
    locale-gen de_AT.UTF-8
fi

echo "== Benutzer $KIOSK_USER =="
if ! id "$KIOSK_USER" >/dev/null 2>&1; then
    adduser --disabled-password --gecos "" "$KIOSK_USER"
fi
usermod -aG audio,video,input,dialout "$KIOSK_USER"

echo "== Automatisch anmelden auf Bildschirm 1 =="
mkdir -p /etc/systemd/system/getty@tty1.service.d
cat >/etc/systemd/system/getty@tty1.service.d/autologin.conf <<EOF
[Service]
ExecStart=
ExecStart=-/sbin/agetty --autologin $KIOSK_USER --noclear %I \$TERM
EOF

# the kiosk never sleeps
systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target >/dev/null
# hardware watchdog: if the system freezes (screen black, nothing reacts) the board restarts it by itself after 1 min
install -d /etc/systemd/system.conf.d
printf '[Manager]\nRuntimeWatchdogSec=60\n' >/etc/systemd/system.conf.d/smartview-watchdog.conf

echo "== Einstellungen speichern =="
cat >/etc/smartview-kiosk.conf <<EOF
SV_URL='$SV_URL'
SV_LOCAL='$SV_LOCAL'
SV_KEY='$SV_KEY'
SCREEN_OFF_MIN='$SCREEN_OFF_MIN'
WAKE_DURING_DND='$WAKE_DURING_DND'
BROWSER='$BROWSER'
PROFILE='$PROFILE'
HOSTS_NAME='$HOSTS_NAME'
HOSTS_IP='$HOSTS_IP'
# sound at every start: speaker / microphone volume (wpctl), Mic Boost 0-3 (empty = leave as it is)
SPK_VOL='$SPK_VOL'
MIC_VOL='$MIC_VOL'
MIC_BOOST='$MIC_BOOST'
# screen output (xrandr name, e.g. HDMI-2 or DSI-1); empty = external screen (HDMI/DP) first - some boards report a
# built-in panel connector (DSI/eDP) that has nothing attached
SCREEN_OUTPUT='$SCREEN_OUTPUT'
# touch calibration: 9 numbers "a b c d e f 0 0 1" (libinput Calibration Matrix); empty = as the touch reports it
TOUCH_MATRIX='$TOUCH_MATRIX'
EOF
chmod 644 /etc/smartview-kiosk.conf

if [ -n "$HOSTS_NAME" ] && [ -n "$HOSTS_IP" ]; then
    sed -i "/[[:space:]]$HOSTS_NAME\$/d" /etc/hosts
    printf '%s\t%s\n' "$HOSTS_IP" "$HOSTS_NAME" >>/etc/hosts
fi

echo "== Monitor-Wecker =="
install -m 755 /dev/stdin /usr/local/bin/smartview-wecker <<'EOF'
#!/bin/bash
# Asks SmartView every second whether the doorbell rings (/api/ring) and switches the monitor on (X11 DPMS).
. /etc/smartview-kiosk.conf
url="$SV_LOCAL/api/ring"
[ -n "$SV_KEY" ] && url="$url?key=$SV_KEY"
was=0
while true; do
    r="$(curl -s -m 3 "$url" || true)"
    ringing=0; dnd=0
    case "$r" in *'"ringing":true'*) ringing=1 ;; esac
    case "$r" in *'"dnd":true'*) dnd=1 ;; esac
    if [ "$ringing" = 1 ] && [ "$was" = 0 ] && { [ "$WAKE_DURING_DND" = 1 ] || [ "$dnd" = 0 ]; }; then
        xset dpms force on 2>/dev/null || true
        xset s reset 2>/dev/null || true
    fi
    was="$ringing"
    sleep 1
done
EOF

echo "== Home-Taste (LattePanda, Arduino an D5) =="
install -m 755 /dev/stdin /usr/local/bin/smartview-taste <<'EOF'
#!/bin/bash
# LattePanda home button (SmartView tools/linux-kiosk/home-taste): the Arduino writes "TASTE" to its USB serial port on
# every press -> monitor on: SmartView's black screen (Ctrl+Shift+End) + monitor off; monitor off: monitor on + Home key
# (SmartView only takes its black screen away). "AUS" (older sketch): monitor off.
last=0
while true; do
    dev=""
    for d in /dev/serial/by-id/*Arduino* /dev/serial/by-id/*Leonardo* /dev/serial/by-id/*LattePanda*; do
        if [ -e "$d" ]; then dev="$d"; break; fi
    done
    # never 1200 baud: that resets the Leonardo into its boot loader
    if [ -n "$dev" ] && stty -F "$dev" 9600 raw -echo 2>/dev/null; then
        while IFS= read -r line; do
            case "$line" in
                TASTE*)
                    now=$(date +%s%N)
                    [ $(( (now - last) / 1000000 )) -lt 800 ] && continue
                    last=$now
                    if xset q 2>/dev/null | grep -Eq 'Monitor is (Off|Standby|Suspend)'; then
                        xset dpms force on 2>/dev/null
                        sleep 0.3
                        xdotool key Home 2>/dev/null
                    else
                        xdotool key ctrl+shift+End 2>/dev/null
                        sleep 0.5
                        xset +dpms 2>/dev/null
                        xset dpms force off 2>/dev/null
                    fi ;;
                AUS*) sleep 0.3; xset +dpms 2>/dev/null; xset dpms force off 2>/dev/null ;;
            esac
        done <"$dev"
    fi
    sleep 10
done
EOF

echo "== Touch-Kalibrierung (Befehl smartview-kalibrieren) =="
install -d /usr/local/share/smartview-kiosk
cat >/usr/local/share/smartview-kiosk/kalibrieren.html <<'EOF'
<!doctype html>
<html lang="de"><head><meta charset="utf-8"><title>Touch kalibrieren</title>
<style>
html,body{margin:0;height:100%;background:#111;color:#eee;font:20px system-ui,sans-serif;overflow:hidden;touch-action:none;user-select:none}
#t{position:absolute;width:60px;height:60px;margin:-30px 0 0 -30px;pointer-events:none}
#t:before,#t:after{content:"";position:absolute;background:#ff5050}
#t:before{left:29px;top:0;width:2px;height:60px}#t:after{top:29px;left:0;height:2px;width:60px}
#msg{position:absolute;left:50%;top:30%;transform:translate(-50%,-50%);text-align:center;max-width:90%}
#res{font:bold 26px monospace;color:#7fd37f;margin:16px 0;user-select:text}
.dot{position:absolute;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;background:#4aa3ff;pointer-events:none}
button{font-size:22px;padding:12px 24px;margin:8px;border-radius:10px;border:0;background:#2f81f7;color:#fff}
</style></head><body>
<div id="t"></div><div id="msg"></div>
<script>
// targets in fractions of the screen; the touch reports raw positions (calibration matrix = identity while calibrating)
var T = [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9], [0.5, 0.5]];
var got = [], M = null, i = 0;
var t = document.getElementById('t'), msg = document.getElementById('msg');
function show() {
  if (i < T.length) {
    t.style.display = '';
    t.style.left = T[i][0] * 100 + '%';
    t.style.top = T[i][1] * 100 + '%';
    msg.innerHTML = 'Touch kalibrieren<br><small>Tippe genau auf die Mitte des roten Kreuzes (' + (i + 1) + ' von ' + T.length + ')</small>';
  }
}
// least squares for x = a*u + b*v + c (3 unknowns), solved with Cramer's rule
function fit(k) {
  var S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], r = [0, 0, 0];
  got.forEach(function (g, n) {
    var row = [g[0], g[1], 1];
    for (var p = 0; p < 3; p++) { for (var q = 0; q < 3; q++) S[p][q] += row[p] * row[q]; r[p] += row[p] * T[n][k]; }
  });
  function det(A) { return A[0][0] * (A[1][1] * A[2][2] - A[1][2] * A[2][1]) - A[0][1] * (A[1][0] * A[2][2] - A[1][2] * A[2][0]) + A[0][2] * (A[1][0] * A[2][1] - A[1][1] * A[2][0]); }
  var D = det(S), out = [];
  for (var c = 0; c < 3; c++) { var A = S.map(function (row, n) { return row.map(function (v, m) { return m === c ? r[n] : v; }); }); out.push(det(A) / D); }
  return out;
}
function done() {
  t.style.display = 'none';
  var x = fit(0), y = fit(1);
  M = x.concat(y).map(function (v) { return Math.round(v * 10000) / 10000; });
  var line = "TOUCH_MATRIX='" + M.join(' ') + " 0 0 1'";
  msg.innerHTML = 'Fertig. Diese Zeile in /etc/smartview-kiosk.conf eintragen, dann reboot:<div id="res">' + line + '</div>' +
    '<small>Zum Prüfen jetzt irgendwo tippen: der blaue Punkt zeigt, wo der Touch mit den neuen Werten landet.</small><br>' +
    '<button id="again">Nochmal</button>';
  document.getElementById('again').onclick = function (e) { e.stopPropagation(); got = []; M = null; i = 0; clearDots(); show(); };
  window.calibration = line;
}
function clearDots() { [].slice.call(document.querySelectorAll('.dot')).forEach(function (d) { d.remove(); }); }
document.addEventListener('pointerdown', function (e) {
  if (e.target.tagName === 'BUTTON') return;
  var u = e.clientX / innerWidth, v = e.clientY / innerHeight;
  if (M) {
    var d = document.createElement('div'); d.className = 'dot';
    d.style.left = (M[0] * u + M[1] * v + M[2]) * 100 + '%'; d.style.top = (M[3] * u + M[4] * v + M[5]) * 100 + '%';
    document.body.appendChild(d); return;
  }
  got.push([u, v]); i++;
  if (i < T.length) show(); else done();
});
show();
</script></body></html>
EOF
install -m 755 /dev/stdin /usr/local/bin/smartview-kalibrieren <<'EOF'
#!/bin/bash
# shows the calibration page on the kiosk screen: touch matrix back to "as reported", Chromium restarts with the page
if [ "$(id -u)" != 0 ]; then
    echo "Bitte als root ausführen: zuerst  su -  dann  smartview-kalibrieren"
    exit 1
fi
. /etc/smartview-kiosk.conf
user=kiosk
[ -f /usr/local/bin/smartview-kiosk.user ] && user="$(cat /usr/local/bin/smartview-kiosk.user)"
for id in $(runuser -u "$user" -- env DISPLAY=:0 xinput list --id-only 2>/dev/null); do
    runuser -u "$user" -- env DISPLAY=:0 xinput list-props "$id" 2>/dev/null | grep -q 'libinput Calibration Matrix' || continue
    runuser -u "$user" -- env DISPLAY=:0 xinput set-prop "$id" 'libinput Calibration Matrix' 1 0 0 0 1 0 0 0 1
done
install -o "$user" -m 644 /dev/null /tmp/smartview-kalibrieren
pkill -u "$user" -f -- '--kiosk' || true
echo "Am Display erscheinen jetzt rote Kreuze. Danach die angezeigte TOUCH_MATRIX-Zeile in /etc/smartview-kiosk.conf eintragen und reboot."
EOF
echo "$KIOSK_USER" >/usr/local/bin/smartview-kiosk.user

echo "== Kiosk-Start =="
install -m 755 /dev/stdin /usr/local/bin/smartview-kiosk <<'EOF'
#!/bin/bash
# X session of the kiosk: screen saver / monitor off, sound + microphone on, wake-up script, Chromium (restarted if it ends)
. /etc/smartview-kiosk.conf
# German: 24-hour times (14:30, no AM/PM) and German texts in Chromium
export LANG=de_AT.UTF-8 LANGUAGE=de_AT:de LC_TIME=de_AT.UTF-8
xset s off
if [ "${SCREEN_OFF_MIN:-0}" -gt 0 ]; then
    xset +dpms
    # 10 s after SmartView's own black screen (same minutes, see sv_page): a touch on the dark monitor only wakes
    xset dpms 0 0 $((SCREEN_OFF_MIN * 60 + 10))
else
    xset dpms 0 0 0
    xset -dpms
fi
/usr/local/bin/smartview-wecker &
/usr/local/bin/smartview-taste &
# speaker and microphone: on and loud enough (PipeWire starts with the login)
( sleep 5
  wpctl set-mute @DEFAULT_AUDIO_SINK@ 0 2>/dev/null; wpctl set-volume @DEFAULT_AUDIO_SINK@ "${SPK_VOL:-1.0}" 2>/dev/null
  wpctl set-mute @DEFAULT_AUDIO_SOURCE@ 0 2>/dev/null; wpctl set-volume @DEFAULT_AUDIO_SOURCE@ "${MIC_VOL:-0.8}" 2>/dev/null
  # after wpctl: PipeWire may move the boost together with the volume; a high boost is what makes the hiss
  [ -n "${MIC_BOOST:-}" ] && amixer -q -c 0 sset 'Mic Boost' "$MIC_BOOST" 2>/dev/null ) &
extra=()
# without a window manager Chromium does not size itself to the screen -> take the screen size from X
# one screen only: the chosen output (or an external one first), the others off - Chromium opens at 0,0 on it
outs="$(xrandr 2>/dev/null | awk '$2 == "connected" {print $1}')"
out="${SCREEN_OUTPUT:-}"
[ -n "$out" ] || out="$(printf '%s\n' "$outs" | grep -E '^(HDMI|DP|DVI|VGA)' | head -n 1)"
[ -n "$out" ] || out="$(printf '%s\n' "$outs" | head -n 1)"
if [ -n "$out" ]; then
    for o in $outs; do
        [ "$o" = "$out" ] || xrandr --output "$o" --off 2>/dev/null
    done
    xrandr --output "$out" --auto --primary --pos 0x0 2>/dev/null
    sleep 1
fi
size="$(xrandr 2>/dev/null | awk -v o="$out" '$1 == o {f = 1; next} f && /^[^ ]/ {f = 0} f && /\*/ {print $1; exit}')"
[ -n "$size" ] || size="$(xrandr 2>/dev/null | awk '/\*/ {print $1; exit}')"
# touch screens (absolute devices with a calibration matrix): onto the chosen screen, own calibration if set; again after
# 10 s for USB touch controllers that come up late
touch_setup() {
    for id in $(xinput list --id-only 2>/dev/null); do
        xinput list-props "$id" 2>/dev/null | grep -q 'libinput Calibration Matrix' || continue
        [ -n "$out" ] && xinput map-to-output "$id" "$out" 2>/dev/null
        # shellcheck disable=SC2086
        [ -n "${TOUCH_MATRIX:-}" ] && xinput set-prop "$id" 'libinput Calibration Matrix' $TOUCH_MATRIX 2>/dev/null
    done
}
touch_setup
( sleep 10; touch_setup ) &
case "$size" in
    [0-9]*x[0-9]*) extra+=("--window-position=0,0" "--window-size=${size%x*},${size#*x}") ;;
esac
case "$SV_URL" in
    http://*) extra+=("--unsafely-treat-insecure-origin-as-secure=$(printf '%s' "$SV_URL" | sed -E 's#^(http://[^/]+).*#\1#')") ;;
esac
# SmartView: black screen after SCREEN_OFF_MIN (first touch only wakes) and no wake lock (it would keep X from switching
# the monitor off)
sv_page="$SV_URL"
if [ "${SCREEN_OFF_MIN:-0}" -gt 0 ]; then
    q="wakelock=0&screenoff=$SCREEN_OFF_MIN"
    base="${SV_URL%%#*}"
    hash=""
    [ "$base" != "$SV_URL" ] && hash="#${SV_URL#*#}"
    case "$base" in
        *\?*) sv_page="$base&$q$hash" ;;
        *) sv_page="$base?$q$hash" ;;
    esac
fi
prefs="$HOME/.config/${PROFILE:-chromium}/Default/Preferences"
while true; do
    # smartview-kalibrieren: show the touch calibration page once instead of SmartView
    page="$sv_page"
    if [ -f /tmp/smartview-kalibrieren ]; then
        rm -f /tmp/smartview-kalibrieren
        page="file:///usr/local/share/smartview-kiosk/kalibrieren.html"
    fi
    # no "restore pages?" bubble after a power cut
    [ -f "$prefs" ] && sed -i 's/"exited_cleanly":false/"exited_cleanly":true/; s/"exit_type":"[^"]*"/"exit_type":"Normal"/' "$prefs"
    "${BROWSER:-chromium}" --kiosk --no-first-run --no-default-browser-check --noerrdialogs --disable-infobars --disable-session-crashed-bubble \
        --disable-translate --disable-features=Translate,WebRtcHideLocalIpsWithMdns --password-store=basic \
        --autoplay-policy=no-user-gesture-required --use-fake-ui-for-media-stream \
        --overscroll-history-navigation=0 --disable-pinch --check-for-update-interval=31536000 \
        --renderer-process-limit=2 --disk-cache-size=52428800 --lang=de-AT \
        "${extra[@]}" "$page"
    sleep 2
done
EOF

KHOME="$(getent passwd "$KIOSK_USER" | cut -d: -f6)"
cat >"$KHOME/.bash_profile" <<'EOF'
# start the kiosk on screen 1 (other screens: Strg+Alt+F2 for a login)
if [ -z "${DISPLAY:-}" ] && [ "$(tty)" = /dev/tty1 ]; then
    exec startx /usr/local/bin/smartview-kiosk -- -nocursor
fi
EOF
chown "$KIOSK_USER:$KIOSK_USER" "$KHOME/.bash_profile"

echo "== Sicherheits-Updates automatisch, jeden Sonntag 4:17 Neustart =="
dpkg-reconfigure -f noninteractive unattended-upgrades >/dev/null 2>&1 || true
echo '17 4 * * 0 root /sbin/reboot' >/etc/cron.d/smartview-kiosk-reboot
# cron ignores files that group/others may write ("INSECURE MODE") - the umask of "su" can leave them 664
chmod 644 /etc/cron.d/smartview-kiosk-reboot

echo
echo "Fertig. Jetzt neu starten:  reboot"
echo "Einstellungen später ändern: nano /etc/smartview-kiosk.conf  (dann reboot)"
