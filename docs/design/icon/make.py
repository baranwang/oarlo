"""Build Oarlo.icon (Icon Composer) from the logo's plain-path parts.
Run: python3 make.py <out.icon> <parts.json>
Preview: ictool <out.icon> --export-image --output-file x.png --platform iOS --rendition Default --width 512 --height 512 --scale 1
"""
import json,os,sys,shutil
P=json.load(open(sys.argv[2]))  # parts.json exported by the logo work (brand/final/export_parts.py)
out=sys.argv[1];shutil.rmtree(out,ignore_errors=True);os.makedirs(out+'/Assets')
TF='translate(-1005.3 11.4) scale(9.1604)'
for k in ('l','o'):
    open(f'{out}/Assets/{k}.svg','w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024"><g transform="{TF}"><path fill-rule="evenodd" fill="#000000" d="{P["parts"][k]}"/></g></svg>')
def c(h,a=1):h=h.lstrip('#');r,g,b=(int(h[i:i+2],16)/255 for i in (0,2,4));return f"srgb:{r:.5f},{g:.5f},{b:.5f},{a:.5f}"
# Tailwind v4 (sRGB fallbacks, same as Figma Palette)
CY={'50':'#ECFEFF','100':'#CEFAFE','200':'#A2F4FD','300':'#53EAFD','400':'#00D3F2','500':'#00B8DB','600':'#0092B8','700':'#007595'}
fill=lambda light,dark:[{"value":{"automatic-gradient":light}},{"appearance":"dark","value":{"automatic-gradient":dark}}]
layer=lambda name,light,dark:{"name":name,"image-name":f"{name}.svg","glass":True,"fill-specializations":fill(light,dark),"position":{"scale":1,"translation-in-points":[0,0]}}
# The front pane (the oar) more solid with a firmer shadow, the back one (the ring) glassier.
group=lambda name,lay,shadow,translucency:{"name":name,"layers":[lay],"shadow":shadow,"translucency":{"enabled":True,"value":translucency},"specular":True}
icon={"fill-specializations":[{"value":{"automatic-gradient":c(CY['600'])}},{"appearance":"dark","value":{"automatic-gradient":c('#18181B')}}],
 # One group per letter, front to back: each is its own pane of glass, with its own shadow and
 # highlight, so the oar stands in front of the ring rather than both lying in one surface.
 "groups":[group('l',layer('l',c('#FFFFFF'),c(CY['300'])),{"kind":"neutral","opacity":0.6},0.1),
           group('o',layer('o',c(CY['100']),c(CY['500'])),{"kind":"layer-color","opacity":0.3},0.5)],
 "supported-platforms":{"squares":"shared"}}
json.dump(icon,open(out+'/icon.json','w'),indent=2);print('ok')
