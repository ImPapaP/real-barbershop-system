#!/usr/bin/env python3
"""Cache-busting for the live preview (GitHub Pages caches files for 10 minutes).

Adds ?v=<content hash> to every script and stylesheet in public/assets, through an import map
in each page, so a browser fetches a file again only when it has changed.
Run from the repo root (or with the public folder as the first argument). The Pages workflow runs it on every publish.
"""
import hashlib, json, pathlib, re, sys

pub = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else 'public')
A = pub / 'assets'
# top-level files plus the modules in assets/dash/ (dashboard) and assets/site/ (customer website)
assets = sorted([p for p in A.iterdir() if p.suffix in ('.js', '.css')] + list((A / 'dash').glob('*.js')) + list((A / 'site').glob('*.js')))
ver = {p.relative_to(A).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()[:10] for p in assets}

# Guard: an unclosed { in the stylesheet silently breaks every style after it, so stop the publish instead
css = (pub / 'assets' / 'styles.css').read_text(); depth = 0
for i, ch in enumerate(css):
    depth += (ch == '{') - (ch == '}')
    if depth < 0: sys.exit(f'styles.css: extra }} near line {css[:i].count(chr(10)) + 1}')
if depth: sys.exit(f'styles.css: {depth} unclosed {{ — check the last edit')
build = hashlib.sha256(''.join(f'{n}{v}' for n, v in sorted(ver.items())).encode()).hexdigest()[:10]
DASH = 'r3al-hq-7m2k'  # the dashboard's unlisted folder (change it here and rename the folder to move it)
pages = [pub / 'index.html', pub / 'booking.html', pub / 'terms.html', pub / 'privacy.html', pub / 'evaluate.html', pub / 'receipt.html', pub / 'account.html', pub / 'clock.html', pub / DASH / 'index.html', pub / DASH / 'login.html', pub / DASH / 'reset.html']
# Build id covers the pages' own markup too (minus the stamp itself)
strip = lambda h: re.sub(r'<meta name="build"[^>]*>\n?|<script id="fresh">.*?</script>\n?|<script id="theme">.*?</script>\n?', '', re.sub(r'\?v=\w+', '', h), flags=re.S)
build = hashlib.sha256((build + ''.join(strip(p.read_text()) for p in pages)).encode()).hexdigest()[:10]
# GitHub Pages lets browsers keep a page for 10 minutes. This tiny check fetches the page fresh once;
# if a newer build is live it refreshes the browser's copy and reloads (at most once per build).
FRESH = ('<script id="fresh">(function(){var b=document.querySelector(\'meta[name=build]\').content;'
         'try{if(sessionStorage.getItem("fresh-tried")===b)return}catch(e){}'
         'fetch(location.href,{cache:"reload"}).then(function(r){return r.text()}).then(function(t){'
         'var m=/<meta name="build" content="(\\w+)"/.exec(t);if(m&&m[1]!==b){try{sessionStorage.setItem("fresh-tried",b)}catch(e){}location.reload()}'
         '}).catch(function(){})})()</script>')
# Light / dark: apply the visitor's saved choice before the page draws (no white flash in dark mode)
THEME = ('<script id="theme">document.documentElement.dataset.themed=1;try{var t=localStorage.getItem("rb-theme");if(t==="dark"||t==="light")document.documentElement.setAttribute("data-theme",t)}catch(e){}</script>')
for page in pages:
    html = page.read_text()
    pre = '../assets/' if page.parent.name == DASH else 'assets/'
    key = pre if pre.startswith('.') else './' + pre  # import map keys must look like URLs
    # the public pages don't mention the dashboard's own files, so its address isn't in their source
    admin_only = {'admin.js', 'xlsx.js', 'signin.js'} if page.parent.name != DASH else set()
    imap = {'imports': {f'{key}{n}': f'{key}{n}?v={v}' for n, v in ver.items() if n.endswith('.js') and n not in admin_only and not (admin_only and n.startswith('dash/'))}}
    block = f'<script type="importmap" id="asset-versions">{json.dumps(imap, separators=(",", ":"))}</script>\n'
    html = re.sub(r'<script type="importmap" id="asset-versions">.*?</script>\n', '', html, flags=re.S)
    # stylesheet and entry script get the version directly
    html = re.sub(rf'href="{re.escape(pre)}styles\.css(\?v=\w+)?"', f'href="{pre}styles.css?v={ver["styles.css"]}"', html)
    html = re.sub(rf'<script src="{re.escape(pre)}intro\.js(\?v=\w+)?"></script>', f'<script src="{pre}intro.js?v={ver["intro.js"]}"></script>', html)  # the loading screen
    m = re.search(rf'<script type="module" src="{re.escape(pre)}(\w[\w-]*\.js)(\?v=\w+)?"></script>', html)
    if m:
        entry = m.group(1)
        html = html.replace(m.group(0), f'{block}<script type="module" src="{pre}{entry}?v={ver[entry]}"></script>')
    html = re.sub(r'<meta name="build"[^>]*>\n?|<script id="fresh">.*?</script>\n?|<script id="theme">.*?</script>\n?', '', html, flags=re.S)
    theme = f'{THEME}\n' if page.parent.name == DASH else ''  # light/dark switch: dashboard and its sign-in page only
    html = html.replace('<meta charset="utf-8">', f'<meta charset="utf-8">\n<meta name="build" content="{build}">\n{theme}{FRESH}', 1)
    page.write_text(html)
    print('stamped', page)
