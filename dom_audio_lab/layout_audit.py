"""Image-based QA of fixed text slots and a contained gameplay viewport.

Quiet-bed detection is a conservative pixel heuristic, not semantic proof that
an AI followed the drawing prompt. Failed or uncertain slots require review.
"""
from pathlib import Path
import json,math
import numpy as np
from PIL import Image,ImageDraw,ImageFilter

SIZE=(1920,1080)
SEARCH=[(340,18,948,190),(1656,294,1896,438),(1656,414,1896,558),(1656,534,1896,678)]

def quiet_mask(frame,reference):
    rgb=np.asarray(frame.convert('RGB')).astype(np.int16)
    a=np.asarray(frame.getchannel('A'))
    lum=(rgb[:,:,0]*.2126+rgb[:,:,1]*.7152+rgb[:,:,2]*.0722)
    x0,y0,x1,y1=reference;part=rgb[y0:y1,x0:x1];la=lum[y0:y1,x0:x1]
    solid=a[y0:y1,x0:x1]>245
    values=part[solid & (la<=np.percentile(la,60))]
    if len(values)<100:raise ValueError('Không đủ pixel nền để xác định vùng chữ')
    median=np.median(values,axis=0);base=float(np.dot(median,[.2126,.7152,.0722]))
    light=Image.fromarray(lum.clip(0,255).astype('uint8'))
    local=np.asarray(light.filter(ImageFilter.MaxFilter(3))).astype('int16')-np.asarray(light.filter(ImageFilter.MinFilter(3))).astype('int16')
    return (a>245)&(lum<min(100,base+32))&(np.max(np.abs(rgb-median),axis=2)<65)&(local<18)

def largest_bed(mask,roi,min_height,min_width):
    """Largest axis-aligned quiet rectangle, inside the component's search ROI."""
    x0,y0,x1,y1=roi;m=mask[y0:y1,x0:x1];heights=np.zeros(m.shape[1],dtype=int);best=None;score=0
    for y,row in enumerate(m):
        heights=np.where(row,heights+1,0);stack=[]
        for x in range(len(heights)+1):
            height=int(heights[x]) if x<len(heights) else 0;start=x
            while stack and stack[-1][1]>height:
                left,h=stack.pop();w=x-left;start=left
                if h>=min_height and w>=min_width and h*w>score:
                    score=h*w;best=[x0+left,y0+y-h+1,x0+x,y0+y+1]
            if not stack or stack[-1][1]<height:stack.append((start,height))
    return best

def fit_gameplay(frame,aspect=16/9,margin=8):
    """Largest contained rectangle in the real transparent opening, with inset.

    The ROI excludes exterior transparency. An integral mask rejects any window
    crossing the mascot, ribbon, buttons, subtitle bed or their inset margin.
    """
    region=(60,120,1860,828);x0,y0,x1,y1=region
    clear=Image.fromarray((np.asarray(frame.getchannel('A'))<24).astype('uint8')*255)
    clear=clear.filter(ImageFilter.MinFilter(margin*2+1))
    bad=(np.asarray(clear)[y0:y1,x0:x1]<255).astype(np.uint32)
    integral=np.pad(bad.cumsum(0,dtype=np.uint32).cumsum(1,dtype=np.uint32),((1,0),(1,0)))
    def positions(h):
        w=round(h*aspect/2)*2
        if w>bad.shape[1] or h>bad.shape[0]:return None
        sums=integral[h:,w:]+integral[:-h,:-w]-integral[h:,:-w]-integral[:-h,w:]
        ys,xs=np.nonzero(sums==0)
        if not len(xs):return None
        goalx=(bad.shape[1]-w)/2;goaly=(bad.shape[0]-h)/2
        i=np.argmin((xs-goalx)**2+(ys-goaly)**2)
        return [int(xs[i]+x0),int(ys[i]+y0),int(xs[i]+x0+w),int(ys[i]+y0+h)]
    lo,hi,best=1,bad.shape[0]//2,None
    while lo<=hi:
        mid=(lo+hi)//2;box=positions(mid*2)
        if box is None:hi=mid-1
        else:best=box;lo=mid+1
    if best is None:raise ValueError('Không có cửa sổ gameplay đủ an toàn')
    if best[2]-best[0]<640:raise ValueError('Vùng gameplay sạch quá nhỏ')
    return best

def gameplay_filter(viewport,background,fps=60):
    x,y,x1,y1=viewport;w=x1-x;h=y1-y
    if len(background)!=7 or background[0]!='#' or any(c not in '0123456789abcdefABCDEF' for c in background[1:]):raise ValueError('Màu nền không hợp lệ')
    return f'[0:v]setpts=PTS-STARTPTS,scale={w}:{h}:force_original_aspect_ratio=decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:color=0x{background[1:]},setsar=1,fps={fps}:start_time=0,format=yuv420p[small];color=c=0x{background[1:]}:s=1920x1080:r={fps}[canvas];[canvas][small]overlay={x}:{y}:shortest=1[g]'

def audit_pack(pack,channel='Đom Audio',out=None):
    from locked_frame import load_frame,TITLE,SUB,LABELS,FONT
    from engine import draw_text
    frame,layout=load_frame(Path(pack));items=[];annotated=frame.copy()
    # A solid background makes inspection annotations legible outside alpha.
    bg=Image.new('RGBA',SIZE,layout.get('background_color','#082D38'));bg.alpha_composite(annotated);annotated=bg;d=ImageDraw.Draw(annotated)
    def center(b):return [(b[0]+b[2])/2,(b[1]+b[3])/2]
    for i,(name,text,box,size) in enumerate(zip(['channel','like','share','follow'],[channel,'THÍCH','CHIA SẺ','THEO DÕI'],[TITLE,*LABELS],[60,30,30,30])):
        quiet=quiet_mask(frame,box);bed=largest_bed(quiet,SEARCH[i],70 if i==0 else 48,280 if i==0 else 110)
        glyph=Image.new('RGBA',SIZE);draw_text(glyph,text,box,size,fill='white',font_path=FONT)
        bounds=glyph.getchannel('A').getbbox();gc=center(bounds);dx=dy=None;reasons=[]
        if bed is None:reasons.append('Không xác định được bệ chữ đủ rộng; cần duyệt ảnh')
        else:
            bc=center(bed);dx=round(gc[0]-bc[0],2);dy=round(gc[1]-bc[1],2)
            if abs(dx)>6 or abs(dy)>6:reasons.append('Tâm nét chữ lệch tâm vùng trống phát hiện >6px')
            clearance=[bounds[0]-bed[0],bounds[1]-bed[1],bed[2]-bounds[2],bed[3]-bounds[3]]
            if min(clearance)<8:reasons.append('Nét chữ thiếu lề an toàn 8px với vùng trống')
            d.rectangle(bed,outline='#31E89A',width=3);cx,cy=bc;d.line((cx-8,cy,cx+8,cy),fill='#31E89A',width=2);d.line((cx,cy-8,cx,cy+8),fill='#31E89A',width=2)
        glyph_mask=np.asarray(glyph.getchannel('A'))>64
        overlap=float(np.mean(~quiet[glyph_mask])) if glyph_mask.any() else 1
        if overlap>.005:reasons.append('Nét chữ chạm vùng ảnh có họa tiết hoặc mép bệ')
        status='fail' if reasons else 'pass'
        items.append(dict(component=name,status=status,declared_box=list(box),detected_quiet_bed=bed,glyph_bounds=bounds,delta_center_px=[dx,dy],nonquiet_glyph_ratio=round(overlap,5),reasons=reasons))
        d.rectangle(box,outline='#66B7FF',width=2);d.rectangle(bounds,outline='#FF6666' if reasons else '#FFFFFF',width=2)
    viewport=fit_gameplay(frame);d.rectangle(viewport,outline='#FFD35A',width=4)
    # Sub is deliberately unchanged; its rectangle remains the existing contract.
    report=dict(version='layout-audit-1',passed=all(x['status']=='pass' for x in items),method='pixel quiet-bed estimation + actual rendered glyph mask; perceptual review still required',components=items,subtitle_box_unchanged=list(SUB),gameplay=dict(mode='contain',viewport=viewport,canvas=list(SIZE),background=layout.get('background_color','#082D38'),outside_viewport_has_gameplay=False),legend=dict(blue='declared text slot',green='detected quiet bed and center',red='failing glyph bounds',yellow='contained gameplay rectangle'))
    if out:
        out=Path(out);out.mkdir(parents=True,exist_ok=True);(out/'layout-audit.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8');annotated.convert('RGB').save(out/'layout-audit.png')
    return report
