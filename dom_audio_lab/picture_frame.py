"""Picture-frame preview: cover the real inner opening, keep exterior matte."""
from pathlib import Path
import json,math
import numpy as np
from PIL import Image,ImageDraw,ImageFilter,ImageFont,ImageOps

def _connected_clear(clear,seed):
    """4-connected white component. Visit whole runs instead of individual pixels."""
    w,h=clear.size
    data=bytearray(clear.tobytes())
    todo=[seed[1]*w+seed[0]]
    while todo:
        i=todo.pop()
        if data[i]!=255:continue
        row=i-i%w
        left=i
        while left>row and data[left-1]==255:left-=1
        end=i+1
        while end<row+w and data[end]==255:end+=1
        data[left:end]=b'\x80'*(end-left)
        for shift in (-w,w):
            start,stop=left+shift,end+shift
            if start<0 or stop>len(data):continue
            while start<stop:
                j=data.find(b'\xff',start,stop)
                if j<0:break
                todo.append(j)
                start=j+1
                while start<stop and data[start]==255:start+=1
    return np.frombuffer(data,dtype=np.uint8).reshape(h,w)==128

def inner_opening(frame):
    """Distinguish the enclosed gameplay hole from exterior PNG transparency."""
    alpha=np.asarray(frame.getchannel('A'))
    clear=Image.fromarray((alpha<128).astype('uint8')*255)
    # Close one-pixel gaps in an AI alpha edge, without changing the artwork.
    clear=clear.filter(ImageFilter.MinFilter(3))
    seed=(frame.width//2,frame.height//2)
    if clear.getpixel(seed)!=255:raise ValueError('Tâm khung không thuộc cửa sổ gameplay')
    component=_connected_clear(clear,seed)
    if component[0].any() or component[-1].any() or component[:,0].any() or component[:,-1].any():
        raise ValueError('Viền bị hở: cửa sổ gameplay thông ra ngoài khung; cần sửa ảnh gốc')
    mask=Image.fromarray(component.astype('uint8')*255)
    # Underlap the inner anti-aliased stroke; never draw across the outer rim.
    mask=mask.filter(ImageFilter.MaxFilter(5))
    bbox=mask.getbbox()
    if not bbox or (bbox[2]-bbox[0])*(bbox[3]-bbox[1])<frame.width*frame.height*.35:
        raise ValueError('Cửa sổ khung quá nhỏ hoặc nhận diện sai')
    return mask,bbox

def measured_labels(frame,channel):
    from locked_frame import TITLE,LABELS,FONT
    from layout_audit import quiet_mask,largest_bed,SEARCH
    from engine import draw_text
    boxes=[];quiet=[]
    for i,reference in enumerate([TITLE,*LABELS]):
        m=quiet_mask(frame,reference);b=largest_bed(m,SEARCH[i],70 if i==0 else 48,280 if i==0 else 110)
        if b is None:raise ValueError('Không nhận diện được ô chữ '+str(i))
        boxes.append(b);quiet.append(m)
    font_size=30;measure=ImageDraw.Draw(Image.new('RGB',(1,1)))
    texts=[channel,'THÍCH','CHIA SẺ','THEO DÕI']
    while font_size>=24:
        font=ImageFont.truetype(FONT,font_size)
        if all(measure.textlength(t,font=font)<=b[2]-b[0]-20 for t,b in zip(texts[1:],boxes[1:])):break
        font_size-=1
    if font_size<24:raise ValueError('Các ô nút không đủ chỗ cho chữ ở cỡ tối thiểu')
    overlay=frame.copy();report=[]
    for i,(text,b,m) in enumerate(zip(texts,boxes,quiet)):
        size=60 if i==0 else font_size
        glyph=Image.new('RGBA',frame.size);draw_text(glyph,text,b,size,fill='white',font_path=FONT)
        gb=glyph.getchannel('A').getbbox();center=[(gb[0]+gb[2])/2,(gb[1]+gb[3])/2]
        delta=[round(center[0]-(b[0]+b[2])/2,2),round(center[1]-(b[1]+b[3])/2,2)]
        margins=[gb[0]-b[0],gb[1]-b[1],b[2]-gb[2],b[3]-gb[3]]
        ink=np.asarray(glyph.getchannel('A'))>64;overlap=float(np.mean(~m[ink]))
        passed=max(abs(x) for x in delta)<=1 and min(margins)>=8 and overlap<=.005
        report.append(dict(text=text,box=b,font_size=size,glyph_bounds=gb,center_error_px=delta,min_margin_px=min(margins),decor_overlap_ratio=overlap,passed=passed))
        if not passed:raise ValueError('Căn chữ chưa đạt: '+json.dumps(report[-1],ensure_ascii=False))
    return boxes,font_size,report

def compose(pack,gameplay,caption,out,channel='Đom Audio'):
    from locked_frame import load_frame,SUB,FONT
    from engine import draw_text
    frame,layout=load_frame(Path(pack));mask,bbox=inner_opening(frame)
    boxes,size,labels=measured_labels(frame,channel)
    bg=Image.new('RGBA',frame.size,layout.get('background_color','#082D38'))
    x,y,x1,y1=bbox
    # Cover only the opening's bounding box, then clip to its actual inner contour.
    image=ImageOps.fit(gameplay.convert('RGB'),(x1-x,y1-y),method=Image.Resampling.LANCZOS,centering=(.5,.5)).convert('RGBA')
    game_layer=Image.new('RGBA',frame.size);game_layer.alpha_composite(image,(x,y));game_layer.putalpha(mask)
    bg.alpha_composite(game_layer);bg.alpha_composite(frame)
    ink=layout.get('text_color','#FFF0CD')
    for i,(text,box) in enumerate(zip([channel,'THÍCH','CHIA SẺ','THEO DÕI'],boxes)):
        draw_text(bg,text,box,60 if i==0 else size,fill=ink,font_path=FONT)
    # Preserve the accepted subtitle bed and text position.
    rows=caption.split('\n') if caption else [];line_height=54;cy=(SUB[1]+SUB[3])/2
    for i,row in enumerate(rows):
        mid=cy+(i-(len(rows)-1)/2)*line_height
        draw_text(bg,row,(SUB[0],round(mid-27),SUB[2],round(mid+27)),48,fill=ink,font_path=FONT)
    out=Path(out);out.parent.mkdir(parents=True,exist_ok=True);bg.convert('RGB').save(out)
    report=dict(mode='cover-and-inner-contour-mask',opening_bbox=bbox,gameplay_outside_opening=False,source_artwork_preserved=True,subtitle_box_unchanged=list(SUB),text_registration=labels,labels_passed=all(x['passed'] for x in labels),preview_only=True)
    out.with_suffix('.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
    mask.save(out.with_name(out.stem+'-opening-mask.png'))
    return report
