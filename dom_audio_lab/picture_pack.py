"""App-owned normalization and QA of a newly generated complete frame."""
from pathlib import Path
import json,hashlib
import numpy as np
from PIL import Image

def backing_check(frame):
 a=np.asarray(frame.getchannel('A'));out=[]
 for i,y in enumerate([306,426,546]):
  region=a[y:y+108,1450:1900]>240
  edges=[]
  for row in region:
   xs=np.flatnonzero(row)
   if len(xs):edges.append(int(xs[0]+1450))
  ratio=max(np.unique(edges,return_counts=True)[1])/len(edges) if edges else 1
  out.append({'button':i+1,'straight_left_edge_ratio':round(float(ratio),3),'passed':bool(ratio<.35)})
 return out

def curve_check(mask):
 a=np.asarray(mask)>0;metrics={}
 for edge in ['top','bottom','left']:
  if edge=='top':v=[np.flatnonzero(a[:,x])[0] for x in range(1000,1750) if a[:,x].any()]
  elif edge=='bottom':v=[np.flatnonzero(a[:,x])[-1] for x in range(260,1660) if a[:,x].any()]
  else:v=[np.flatnonzero(a[y])[0] for y in range(350,760) if a[y].any()]
  metrics[edge]=round(float(np.percentile(v,90)-np.percentile(v,10)),2) if v else 0
 return {'passed':sum(v>=6 for v in metrics.values())>=2,'inner_edge_variation_px':metrics,'method':'90–10 percentile span; at least two edges must vary by 6px; supports approved curved reference, not universal aesthetic judgment'}

def audit(pack,channel='Đom Audio',*,with_frame=False):
 from locked_frame import load_frame
 from picture_frame import inner_opening,measured_labels
 p=Path(pack);frame,layout=load_frame(p);mask,box=inner_opening(frame)
 slots,size,labels=measured_labels(frame,channel);backing=backing_check(frame);curves=curve_check(mask)
 result={'passed':all(x['passed'] for x in labels+backing),'method':'automatic measured quiet-bed registration, enclosed opening, CTA rectangular-backing and curve heuristics; visual review required','text':labels,'cta_backing':backing,'curves':curves,'style_review_suggested':not curves['passed'],'opening_bbox':box,'source_sha256':hashlib.sha256((p/'frame.png').read_bytes()).hexdigest()}
 (p/'picture-audit.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf8')
 if not result['passed']:raise ValueError('Khung chưa đạt vùng chữ hoặc có dấu hiệu nền chữ nhật thừa ở nút: '+json.dumps(result,ensure_ascii=False))
 if with_frame:return result,frame,layout,mask,box,slots,size
 return result

def prepare(pack,attempt,channel):
 p=Path(pack);source=p/f'frame-ai-{attempt}.png'
 with Image.open(source) as im:im=im.convert('RGBA');original=im.size
 # Reuse the app's existing calibrated corner-logo cleaner, automatically.
 # Keep both the actual AI download and each normalization checkpoint.
 from watermark import clean_file
 checkpoint=p/f'normalization-source-{attempt}';checkpoint.mkdir(exist_ok=True)
 im.save(checkpoint/'frame.png');wm=clean_file(checkpoint/'frame.png')
 (checkpoint/'watermark_report.json').write_text(json.dumps({'results':[wm]}),encoding='utf8')
 with Image.open(checkpoint/'frame.png') as cleaned:im=cleaned.convert('RGBA')
 a=np.asarray(im).copy();rgb=a[:,:,:3].astype('int16')
 # Only the explicitly reserved chroma key is normalized. Never redraw art.
 key=(rgb[:,:,0]>200)&(rgb[:,:,1]<95)&(rgb[:,:,2]>200)
 a[:,:,3][key]=0
 if float(key.mean())<.20 and np.mean(a[:,:,3]<24)<.20:raise ValueError('AI chưa xuất alpha thật hoặc nền kỹ thuật #FF00FF đúng chuẩn')
 frame=Image.fromarray(a);frame.save(p/'frame.png')
 normal=frame.resize((1920,1080));pixels=np.asarray(normal.convert('RGB'))[900:1000,500:1400].reshape(-1,3);bg=np.median(pixels,axis=0).astype(int);background='#'+''.join(f'{x:02X}' for x in bg)
 layout={'version':'dom-audio-locked-2','canvas':[1920,1080],'background_color':background,'text_color':'#FFF0CD','registration':'automatic-pixel-bed','source_attempt':attempt}
 (p/'locked-layout.json').write_text(json.dumps(layout),encoding='utf8')
 theme={'schema_version':'1.0','name':channel,'palette':{'background':background,'accent':'#D8BD7B','text':'#FFF0CD'},'effects':[{'type':'particles','intensity':0,'period_sec':6}],'intro':{'duration_sec':4,'transition':'fade'},'outro':{'duration_sec':4,'transition':'fade'}}
 (p/'theme.json').write_text(json.dumps(theme,ensure_ascii=False),encoding='utf8')
 (p/f'normalization-{attempt}.json').write_text(json.dumps({'raw_sha256':hashlib.sha256(source.read_bytes()).hexdigest(),'size':original,'keyed_pixel_ratio':float(key.mean()),'watermark':wm,'artwork_redrawn':False,'manual_edits':False}),encoding='utf8')
 return audit(p,channel)
