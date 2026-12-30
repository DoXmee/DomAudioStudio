"""Shared social overlay. All coordinates are local; animate the finished group only."""
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import math
from functools import lru_cache

SCALE = 3
WIDTH, HEIGHT, GAP = 264, 68, 16
BODY_BOX = (50, 1, 262, 67)
LABEL_BOX = (62, 12, 250, 56)
NAMES = ('THÍCH', 'CHIA SẺ', 'THEO DÕI')
FONT = r'C:\Windows\Fonts\segoeuib.ttf'

@lru_cache(maxsize=64)
def label_layer(text,font_path=FONT):
    font = ImageFont.truetype(font_path, 18*SCALE)
    scratch = Image.new('L', (700, 160))
    ImageDraw.Draw(scratch).text((10, 0), text, font=font, fill=255)
    glyph = scratch.crop(scratch.getbbox())
    x0,y0,x1,y1 = [v*SCALE for v in LABEL_BOX]
    x = round((x0+x1-glyph.width)/2)
    y = round((y0+y1-glyph.height)/2)
    assert x >= x0 and y >= y0 and x+glyph.width <= x1 and y+glyph.height <= y1
    layer = Image.new('L', (WIDTH*SCALE,HEIGHT*SCALE))
    layer.paste(glyph,(x,y))
    # Validate actual rasterized ink, including Vietnamese accents.
    b=layer.getbbox()
    assert abs((b[0]+b[2])-(x0+x1)) <= 1
    assert abs((b[1]+b[3])-(y0+y1)) <= 1
    return layer

LABELS = [label_layer(n) for n in NAMES]

def render(t,theme=None):
    from PIL import ImageColor
    p=(theme or {}).get("palette",{});u=(theme or {}).get("ui",{});bg=u.get("button_fill",p.get("background","#2f153f"));border=u.get("button_border",p.get("accent","#f2c491"));text=u.get("button_text",p.get("text","#fff1dc"));icon=u.get("icon_color",border)
    try:from branding import FONTS,font_for_text
    except ImportError:
        font_for_text=lambda preferred,text:FONT
        FONTS={"Segoe UI":FONT,"Arial":r"C:\Windows\Fonts\arialbd.ttf","Tahoma":r"C:\Windows\Fonts\tahomabd.ttf","Georgia":r"C:\Windows\Fonts\georgiab.ttf"}
    font_path=font_for_text(FONTS.get(u.get("font","Segoe UI"),FONT)," ".join(NAMES));labels=[label_layer(n,font_path) for n in NAMES]
    s=SCALE
    layer=Image.new('RGBA',(WIDTH*s,(3*HEIGHT+2*GAP)*s))
    d=ImageDraw.Draw(layer)
    def rect(box,**kw): d.rounded_rectangle(tuple(round(v*s) for v in box),radius=round(float(u.get("radius",22))*s),**kw)
    for i,mask in enumerate(labels):
        y=i*(HEIGHT+GAP)
        duration=float(u.get("period_sec",3.3));pulse=duration/3
        phase=(t-i*pulse)%duration
        active=phase<pulse
        power=math.sin(math.pi*phase/pulse)**2 if active else 0
        # Luminous border halo behind the unchanged button geometry.
        halo=Image.new('RGBA',layer.size)
        hd=ImageDraw.Draw(halo)
        if active:
            hd.rounded_rectangle((50*s,(y+1)*s,262*s,(y+67)*s),radius=22*s,
                                 outline=(*ImageColor.getrgb(border),int(180*power)),width=5*s)
            layer.alpha_composite(halo.filter(ImageFilter.GaussianBlur(4*s)))
        rect((50,y+1,262,y+67), fill=bg,outline=border,width=2*s)
        rect((54,y+5,258,y+63),outline=border,width=s)
        if active:
            # Clip the moving sheen to the button interior, behind the text.
            clip=Image.new('L',layer.size)
            ImageDraw.Draw(clip).rounded_rectangle((55*s,(y+6)*s,257*s,(y+62)*s),radius=18*s,fill=255)
            sheen=Image.new('RGBA',layer.size)
            sd=ImageDraw.Draw(sheen)
            sweep=45+240*phase/pulse
            sd.polygon([((sweep-40)*s,(y+5)*s),((sweep-14)*s,(y+5)*s),
                        ((sweep+15)*s,(y+63)*s),((sweep-11)*s,(y+63)*s)],fill=(*ImageColor.getrgb(icon),45))
            from PIL import ImageChops
            sheen.putalpha(ImageChops.multiply(sheen.getchannel('A'),clip))
            layer.alpha_composite(sheen)
            d.rounded_rectangle((51*s,(y+2)*s,261*s,(y+66)*s),radius=21*s,
                                outline=(*ImageColor.getrgb(border),round(160+95*power)),width=2*s)
        d.line((40*s,(y+34)*s,52*s,(y+34)*s),fill=border,width=2*s)
        d.ellipse((0,(y+12)*s,44*s,(y+56)*s),fill=bg,outline=border,width=2*s)
        cx,cy=22*s,(y+34)*s
        gold=icon
        if i==0:
            pts=[]
            for j in range(120):
                a=2*math.pi*j/120
                pts.append((cx+14*s*math.sin(a)**3,cy-s*(13*math.cos(a)-5*math.cos(2*a)-2*math.cos(3*a)-math.cos(4*a))))
            d.polygon(pts,fill=gold)
        elif i==1:
            d.line((cx-13*s,cy+9*s,cx-3*s,cy-5*s,cx+12*s,cy-5*s),fill=gold,width=4*s)
            d.polygon([(cx+3*s,cy-14*s),(cx+16*s,cy-5*s),(cx+3*s,cy+4*s)],fill=gold)
        else:
            d.ellipse((cx-6*s,cy-14*s,cx+6*s,cy-2*s),fill=gold)
            d.rounded_rectangle((cx-13*s,cy+2*s,cx+13*s,cy+14*s),radius=6*s,fill=gold)
        if active:
            # Expanding ring and orbiting sparkles stay outside the label area.
            radius=(15+6*phase/pulse)*s
            d.ellipse((cx-radius,cy-radius,cx+radius,cy+radius),
                      outline=(*ImageColor.getrgb(icon),int(180*(1-phase/pulse))),width=s)
            for j in range(4):
                a=t*3+j*math.pi/2
                px=cx+19*s*math.cos(a);py=cy+19*s*math.sin(a)
                rr=(1.2+power)*s
                d.line((px-rr,py,px+rr,py),fill=icon,width=s)
                d.line((px,py-rr,px,py+rr),fill=icon,width=s)
        motif=u.get('motif','star');mx,my=254*s,(y+12)*s
        if motif=='leaf':d.ellipse((mx-3*s,my-5*s,mx+3*s,my+5*s),fill=icon);d.line((mx,my-3*s,mx,my+3*s),fill=bg,width=s)
        elif motif=='lantern':d.ellipse((mx-4*s,my-5*s,mx+4*s,my+4*s),outline=icon,width=s);d.line((mx,my+4*s,mx,my+8*s),fill=icon,width=s)
        elif motif=='star':d.line((mx-3*s,my,mx+3*s,my),fill=icon,width=s);d.line((mx,my-3*s,mx,my+3*s),fill=icon,width=s)
        color=Image.new('RGBA',mask.size,text)
        layer.paste(color,(0,y*s),mask)
        # Motion stays in the border; labels and their boxes never move independently.
        px=(65+(t*95+i*35)%180)*s
        d.ellipse((px-3*s,(y+HEIGHT-5)*s,px+3*s,(y+HEIGHT-1)*s),fill=border)
    return layer.resize((WIDTH,3*HEIGHT+2*GAP),Image.Resampling.LANCZOS)

def composite(im,t):
    overlay=render(t)
    im.alpha_composite(overlay,(960,227))
