import path from 'node:path';
export const MAX_SOURCES=100;
export function clock(seconds){const n=Math.max(0,Math.floor(seconds));return [Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(x=>String(x).padStart(2,'0')).join(':');}
export function parseClock(text){if(!/^\d{2}:\d{2}:\d{2}$/.test(text))throw Error('Thời gian cần HH:MM:SS');const [h,m,s]=text.split(':').map(Number);if(m>59||s>59)throw Error('Phút và giây phải từ 00 đến 59');return h*3600+m*60+s;}
export function normalizeGameplay(value){
 if(!value||!Array.isArray(value.sources)||value.sources.length<1||value.sources.length>MAX_SOURCES)throw Error('Chọn từ 1 đến 100 video gameplay');
 const ids=new Set(),sources=value.sources.map(v=>{
  if(!v||typeof v.id!=='string'||!/^[\w-]{1,80}$/.test(v.id)||ids.has(v.id))throw Error('Mã video trùng hoặc không hợp lệ');ids.add(v.id);
  if(typeof v.path!=='string'||!path.isAbsolute(v.path)||!Number.isFinite(v.duration)||v.duration<1)throw Error('Video nguồn hoặc thời lượng không hợp lệ');
  if(!Array.isArray(v.ranges)||v.ranges.length<1||v.ranges.length>2)throw Error('Mỗi video cần một hoặc hai đoạn giữ lại');
  let last=-1;const ranges=v.ranges.map(r=>{if(!Number.isFinite(r.start)||!Number.isFinite(r.end)||r.start<0||r.end-r.start<1||r.end>v.duration+.001||r.start<last)throw Error('Đoạn cắt cần dài ít nhất 1 giây, không chồng lấn và nằm trong video nguồn');last=r.end;return {start:r.start,end:r.end};});
  return {id:v.id,path:path.resolve(v.path),name:path.basename(v.path),duration:v.duration,merge:v.merge!==false,ranges};
 });return {version:1,sources,transitionSeconds:.25};
}
export function gameplayQueue(value){const p=normalizeGameplay(value);return [...p.sources.filter(s=>s.merge),...p.sources.filter(s=>!s.merge)].flatMap(s=>s.ranges.map(r=>({sourceId:s.id,path:s.path,start:r.start,end:r.end})));}
export function gameplaySummary(value,audioSeconds){const segments=gameplayQueue(value),seconds=segments.reduce((n,r)=>n+r.end-r.start,0);return {seconds,segments,missingSeconds:Math.max(0,(audioSeconds||0)-seconds),excessSeconds:Math.max(0,seconds-(audioSeconds||0)),fitSeconds:Math.max(1,seconds-Math.min(15,Math.max(1,seconds*.02)))};}
export function fitTarget(value,requested){const maximum=gameplaySummary(value).fitSeconds,n=requested??maximum;if(!Number.isFinite(n)||n<=0||n>maximum+.01)throw Error('Thời lượng truyện đã chuyển phải nhỏ hơn nguồn gameplay');return n;}
