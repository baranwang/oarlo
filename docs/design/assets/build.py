"""Build the SVG assets the apps use, from the design sources in this folder.
Run: python3 build.py   (writes logo/, menubar/, kubai/, brand/ next to this file)
Colors are Tailwind v4 values (sRGB), same as the Figma Palette."""
import json, os, re
H = os.path.dirname(os.path.abspath(__file__))
TW = {'white':'#FFFFFF','black':'#000000','zinc-50':'#FAFAFA','zinc-200':'#E4E4E7','zinc-300':'#D4D4D8','zinc-700':'#3F3F46','zinc-900':'#18181B',
      'cyan-50':'#ECFEFF','cyan-100':'#CEFAFE','cyan-200':'#A2F4FD','cyan-500':'#00B8DB','cyan-600':'#0092B8','cyan-700':'#007595','cyan-900':'#104E64','cyan-950':'#053345'}
P = json.load(open(f'{H}/logo-parts.json')); D = P['parts']; FAV = P['favicon']
def w(path, s):
    os.makedirs(os.path.dirname(path), exist_ok=True); open(path, 'w').write(s)
def grad(i, a, b, y0, y1): return f'<linearGradient id="{i}" gradientUnits="userSpaceOnUse" x1="0" y1="{y0}" x2="0" y2="{y1}"><stop offset="0" stop-color="{TW[a]}"/><stop offset="1" stop-color="{TW[b]}"/></linearGradient>'
def finish(shadow, op, s=1.0):  # one soft drop shadow + one soft top inner highlight (same as the logo work)
    return (f'<filter id="sh" x="-20%" y="-30%" width="140%" height="170%" color-interpolation-filters="sRGB"><feDropShadow dx="0" dy="{2.2*s:.2f}" stdDeviation="{2.2*s:.2f}" flood-color="{TW[shadow]}" flood-opacity="{op}"/></filter>'
            f'<filter id="hi" x="-20%" y="-20%" width="140%" height="140%" color-interpolation-filters="sRGB"><feColorMatrix in="SourceAlpha" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 127 0" result="a"/>'
            f'<feOffset in="a" dy="{1.2*s:.2f}"/><feGaussianBlur stdDeviation="{0.5*s:.2f}"/><feComposite in2="a" operator="arithmetic" k2="-1" k3="1"/>'
            '<feColorMatrix type="matrix" values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0.45 0"/><feBlend in2="SourceGraphic" mode="screen"/></filter>')
def svg(vb, body, defs=''):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{" ".join(f"{v:g}" for v in vb)}">{"<defs>"+defs+"</defs>" if defs else ""}{body}</svg>'
def path(d, fill): return f'<path fill-rule="evenodd" fill="{fill}" d="{d}"/>'
LVB = P['viewBox']; SVB = [127.3, 17.0, 76.6, 76.6]
def logo(keys, vb, style):
    if style in ('mono', 'reverse'):
        c = '#000000' if style == 'mono' else '#FFFFFF'
        return svg(vb, ''.join(path(D[k], c) for k in keys))
    oar = ('zinc-50', 'zinc-300') if style == 'dark' else ('zinc-700', 'zinc-900')
    defs = finish('black', 0.35) if style == 'dark' else finish('cyan-900', 0.22)
    defs += grad('k', *oar, 38, 86) + grad('o', 'cyan-600', 'cyan-700', 38, 86) + grad('l', 'cyan-500', 'cyan-600', 24, 86)
    fill = {'oar': 'url(#k)', 'o': 'url(#o)', 'l': 'url(#l)'}
    return svg(vb, '<g filter="url(#sh)"><g filter="url(#hi)">' + ''.join(path(D[k], fill[k]) for k in keys) + '</g></g>', defs)
for st in ('color', 'dark', 'mono', 'reverse'):
    w(f'{H}/logo/lockup-{st}.svg', logo(['oar', 'o', 'l'], LVB, st))
    if st != 'dark': w(f'{H}/logo/symbol-{st}.svg', logo(['o', 'l'], SVB, st))
w(f'{H}/logo/favicon.svg', svg([0, 0, 16, 16], path(FAV['o'], TW['cyan-700']) + path(FAV['l'], TW['cyan-600'])))
# static app icon (fallback only; the real icon is ../icon/Oarlo.icon)
TF = 'translate(-1005.3 11.4) scale(9.1604)'
defs = grad('t', 'cyan-500', 'cyan-700', 0, 1024) + finish('cyan-950', 0.4) + grad('o', 'cyan-100', 'cyan-200', 38, 86) + grad('l', 'white', 'cyan-50', 24, 86)
w(f'{H}/logo/appicon-static.svg', svg([0, 0, 1024, 1024], f'<rect width="1024" height="1024" rx="229.07" fill="url(#t)"/><g transform="{TF}"><g filter="url(#sh)"><g filter="url(#hi)">{path(D["o"], "url(#o)")}{path(D["l"], "url(#l)")}</g></g></g>', defs))
# menu bar template images: black + alpha only, 16 pt
outer = FAV['o'][:FAV['o'].index('Z') + 1]
mb = {'waiting': path(FAV['l'], '#000') + path(FAV['o'], '#000'),
      'online': path(FAV['l'], '#000') + path(outer, '#000'),
      'off': f'<g opacity="0.5">{path(FAV["l"], "#000")}{path(FAV["o"], "#000")}</g>',
      'problem': path(FAV['l'], '#000') + f'<g mask="url(#cut)">{path(FAV["o"], "#000")}</g><circle cx="13.9" cy="13.9" r="2.3" fill="#000"/>'}
for k, body in mb.items():
    defs = '<mask id="cut" maskUnits="userSpaceOnUse" x="0" y="0" width="16" height="16"><rect width="16" height="16" fill="#fff"/><circle cx="13.2" cy="13.2" r="3.7" fill="#000"/></mask>' if k == 'problem' else ''
    w(f'{H}/menubar/{k}Template.svg', svg([0, 0, 16, 16], body, defs))
# Kubai icons: paper (inner white) is white in light, zinc-900 (surface-raised) in dark
K = {**json.load(open(f'{H}/.kubai-a.json')), **json.load(open(f'{H}/.kubai-b.json'))}
for n, s in K.items():
    w(f'{H}/kubai/light/{n}.svg', s.replace('#FEFEFE', '#FFFFFF'))
    w(f'{H}/kubai/dark/{n}.svg', s.replace('#FEFEFE', TW['zinc-900']))
# brand icons (Kubai style); single-colour brands get a light-on-dark version
B = json.load(open(f'{H}/.brands.json'))
FLIP = {'#71717A': '#FAFAFA', '#3F3F46': '#D4D4D8', '#27272A': '#E4E4E7', '#52525B': '#FAFAFA', '#18181B': '#D4D4D8', '#09090B': '#E4E4E7'}
for n, s in B.items():
    w(f'{H}/brand/{n}.svg', s)
    if n in ('tailscale', 'chatgpt', 'apple'):
        w(f'{H}/brand/{n}-dark.svg', re.sub('|'.join(FLIP), lambda m: FLIP[m.group(0)], s))
print('ok', len(K), 'kubai,', len(B), 'brands')
