package server

import (
	"html/template"
	"net"
	"net/http"
)

// setupPage is served over plain HTTP to the phone (no data, no token): it
// hands out the CA certificate, explains how to install it on Android or an iPhone, and
// checks live whether the phone now trusts the HTTPS server.
var setupPage = template.Must(template.New("setup").Parse(`<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pennylope · phone setup</title>
<style>
:root{color-scheme:dark;--g:#34c77b}
body{font:16px/1.5 system-ui,sans-serif;margin:0;background:#0b0d0c;color:#e8ece9;padding:20px;max-width:560px;margin:auto}
h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:22px 0 6px}
.muted{color:#9aa49e;font-size:14px}
.btn{display:block;text-align:center;background:var(--g);color:#052a14;font-weight:700;padding:14px;border-radius:12px;text-decoration:none;margin:10px 0}
ol{padding-left:20px}li{margin:6px 0}b{color:#fff}
.box{border-radius:12px;padding:14px;margin:12px 0;background:#171a18;border:1px solid #2a2f2c}
.ok{border-color:var(--g)}.ok b{color:var(--g)}
.warn{background:#2a1a12;border-color:#7a3d1d}
code{background:#222;padding:1px 5px;border-radius:5px}
.tabs{display:flex;gap:6px;margin:14px 0 0}
.tabs button{flex:1;font:inherit;font-weight:600;padding:9px;border-radius:10px;border:1px solid #2a2f2c;background:#171a18;color:#9aa49e}
.tabs button[aria-selected=true]{background:#123522;border-color:var(--g);color:#fff}
</style></head><body>
<h1>📱 Set up your phone</h1>
<p class="muted">Your phone needs to trust your PC's certificate once. Without it the phone won't install the app or keep it working offline.</p>
<div class="tabs" role="tablist"><button type="button" data-os="android" role="tab">Android</button><button type="button" data-os="ios" role="tab">iPhone</button></div>
<div id="status" class="box">⏳ Checking whether this phone trusts your PC…</div>

<section data-for="android">
<h2>1 · Download the certificate</h2>
<a class="btn" href="/ca.crt" download="pennylope-ca.crt">Download pennylope-ca.crt</a>
<div class="box warn">Don't tap the downloaded file. Android won't install a CA certificate that way. Use Settings, as in step 2.</div>

<h2>2 · Install it as a <i>CA certificate</i></h2>
<ol>
<li>Open the phone's <b>Settings</b> and search for <b>CA certificate</b>. Tap the result.<br>
<span class="muted">Or go there by hand:<br>
Pixel / stock Android: Security &amp; privacy → More security &amp; privacy → Encryption &amp; credentials → Install a certificate → CA certificate<br>
Samsung: Security and privacy → More security settings → Install from device storage → CA certificate</span></li>
<li>Tap <b>Install anyway</b>, unlock if asked, and pick <code>pennylope-ca.crt</code> from Downloads.</li>
<li>Pick <b>CA certificate</b>. Don't pick "VPN &amp; app user certificate" or "Wi-Fi certificate", because Chrome ignores those.</li>
</ol>

<h2>3 · Come back here</h2>
<p>The box at the top turns green when it works. If it stays yellow after installing, close Chrome completely (swipe it away from recent apps), then open this page again.</p>

<h2>4 · Pair and install</h2>
<p>Scan the <b>second QR code</b> on your PC. When the app opens, tap Chrome's <b>⋮ menu → Install app</b> (or <i>Add to Home screen → Install</i>).</p>
<p class="muted">Already opened the app before and saw a security warning? That's fine. It goes away once the certificate is installed.</p>
</section>

<section data-for="ios">
<div id="not-safari" class="box warn" hidden>Open this page in <b>Safari</b>. Only Safari can install the certificate.</div>
<h2>1 · Download the certificate</h2>
<a class="btn" href="/ca.crt">Download pennylope-ca.crt</a>
<p>Tap <b>Allow</b>. The iPhone says <i>Profile Downloaded</i>; tap <b>Close</b>.</p>

<h2>2 · Install it</h2>
<ol>
<li>Open <b>Settings → General → VPN &amp; Device Management</b>.<br><span class="muted">It may also show as <i>Profile Downloaded</i> at the top of Settings.</span></li>
<li>Tap <b>Pennylope local CA</b>, then <b>Install</b>. Enter your passcode and tap <b>Install</b> again.</li>
</ol>

<h2>3 · Turn on full trust</h2>
<p>Open <b>Settings → General → About → Certificate Trust Settings</b> and switch on <b>Pennylope local CA</b>, then tap <b>Continue</b>.</p>
<div class="box warn">Don't skip this one. Without it the iPhone keeps the certificate but still doesn't trust it.</div>

<h2>4 · Come back here</h2>
<p>The box at the top turns green when it works. If it stays yellow, check step 3, then reload this page.</p>

<h2>5 · Pair and add to your Home Screen</h2>
<ol>
<li>Scan the <b>second QR code</b> on your PC and open it in <b>Safari</b>. Pennylope opens and pairs.</li>
<li>Tap <b>Share</b> (the square with an arrow) → <b>Add to Home Screen</b> → <b>Add</b>.</li>
<li>Open Pennylope from your Home Screen. If it says <b>Not paired</b>: the Home Screen app doesn't share Safari's storage, so pair it once more.
In Safari, open Pennylope's <b>Settings → Pairing</b> and tap <b>Copy pairing link</b>. Then in the Home Screen app, open <b>Settings → Pairing</b>, paste the link and tap <b>Pair</b>.</li>
</ol>
</section>
<script>
// show the steps for this phone; the tabs switch
const ua = navigator.userAgent;
const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function show(os) {
  for (const s of document.querySelectorAll('section[data-for]')) s.hidden = s.dataset.for !== os;
  for (const b of document.querySelectorAll('.tabs button')) b.setAttribute('aria-selected', String(b.dataset.os === os));
}
for (const b of document.querySelectorAll('.tabs button')) b.onclick = () => show(b.dataset.os);
show(ios ? 'ios' : 'android');
// other iPhone browsers say CriOS / FxiOS / EdgiOS
document.getElementById('not-safari').hidden = !ios || !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
const box = document.getElementById('status');
const target = {{.HTTPS}};
async function check() {
  try {
    await fetch(target + '/icons/icon.svg?check=' + Date.now(), { mode: 'no-cors', cache: 'no-store' });
    box.className = 'box ok';
    box.innerHTML = '✅ <b>This phone trusts your PC.</b> Scan the second QR code on the PC to pair and install the app.';
  } catch {
    box.className = 'box';
    box.textContent = '⏳ Not trusted yet. Follow the steps below. This box updates by itself.';
    setTimeout(check, 3000);
  }
}
check();
</script>
</body></html>`))

func (s *Server) serveSetup(w http.ResponseWriter, r *http.Request) {
	host := r.Host
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	if net.ParseIP(host) == nil {
		host = "127.0.0.1"
	}
	if ip := net.ParseIP(host); ip.To4() == nil {
		host = "[" + host + "]"
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	setupPage.Execute(w, map[string]string{"HTTPS": "https://" + host + portOf(s.cfg.HTTPSAddr)})
}
