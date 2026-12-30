import {createHash} from 'node:crypto';
import {parseDesign2d,DESIGN_2D_SCHEMA} from './design_2d.mjs';
export const effects = new Set(['border_glow','sheen','particles']);
export function parseTheme(raw) {
  const text=raw.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');
  const v=JSON.parse(text);
  if(v.schema_version!=='1.0') throw Error('schema_version phải là 1.0');
  if(typeof v.name!=='string'||!v.name.trim()||v.name.length>120) throw Error('Tên bộ không hợp lệ');
  for(const k of ['background','accent','text']) if(!/^#[\da-f]{6}$/i.test(v.palette?.[k]||'')) throw Error(`Màu ${k} không hợp lệ`);
  if(!Array.isArray(v.effects)||v.effects.length<1||v.effects.length>12) throw Error('Cần 1–12 hiệu ứng');
  for(const e of v.effects) if(!effects.has(e.type)||!Number.isFinite(e.intensity)||e.intensity<0||e.intensity>1||!Number.isFinite(e.period_sec)||e.period_sec<1||e.period_sec>12) throw Error('Hiệu ứng không thuộc engine hoặc ngoài giới hạn');
  for(const k of ['intro','outro']) if(!Number.isFinite(v[k]?.duration_sec)||v[k].duration_sec<2||v[k].duration_sec>6||v[k].transition!=='fade') throw Error(`${k} không đúng định dạng`);
  const ui={};for(const [key,fallback] of Object.entries({button_fill:v.palette.background,button_border:v.palette.accent,button_text:v.palette.text,icon_color:v.palette.accent,panel_fill:v.palette.background,panel_border:v.palette.accent,panel_text:v.palette.text})){const val=v.ui?.[key]??fallback;if(!/^#[\da-f]{6}$/i.test(val))throw Error('Màu giao diện không hợp lệ: '+key);ui[key]=val;}
  const luminance=hex=>{const a=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return a[0]*.2126+a[1]*.7152+a[2]*.0722;};const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};for(const [ink,bg] of [[ui.button_text,ui.button_fill],[ui.panel_text,ui.panel_fill],[v.palette.text,v.palette.background]])if(contrast(ink,bg)<4.5)throw Error('Chữ giao diện cần tương phản tối thiểu 4.5:1 với nền');
  ui.font=['Segoe UI','Arial','Tahoma','Georgia'].includes(v.ui?.font)?v.ui.font:'Segoe UI';ui.radius=Math.max(8,Math.min(28,Number(v.ui?.radius)||22));ui.period_sec=Math.max(2,Math.min(8,Number(v.ui?.period_sec)||4));ui.motif=['star','leaf','lantern','none'].includes(v.ui?.motif)?v.ui.motif:'star';
  // Whitelist data only: never retain executable code or unknown top-level fields.
  return {schema_version:'1.0',name:v.name,...(v.design2d?{design2d:parseDesign2d(v.design2d)}:{}),ui,palette:Object.fromEntries(['background','accent','text'].map(k=>[k,v.palette[k]])),effects:v.effects.map(e=>({type:e.type,intensity:e.intensity,period_sec:e.period_sec})),intro:{duration_sec:v.intro.duration_sec,transition:'fade'},outro:{duration_sec:v.outro.duration_sec,transition:'fade'}};
}
export function classify(text){
 if(/This browser or app may not be secure|Trình duyệt hoặc ứng dụng này có thể không an toàn/i.test(text))return 'login_rejected';
 if(/captcha|unusual traffic|lưu lượng truy cập bất thường/i.test(text))return 'verification_required';
 if(/you.ve reached|usage limit|rate limit|hết hạn mức|đạt.{0,25}(giới hạn|hạn mức)/i.test(text))return 'quota_limited';
 if(/sign in to|đăng nhập để/i.test(text))return 'login_required';
 return null;
}
export function digest(data){return createHash('sha256').update(data).digest('hex');}
export const themePrompt = idea => `Kiểm thử app làm video Đom Audio. Chỉ trả JSON hợp lệ, không markdown, không giải thích. schema_version="1.0"; name là tên ngắn; palette gồm background,accent,text là màu hex #RRGGBB; effects là mảng 3 mục với type lần lượt border_glow,sheen,particles, intensity trong 0..1, period_sec trong 1..12; intro và outro mỗi mục duration_sec trong 2..6, transition="fade". Thêm ui do bạn thiết kế MỚI đồng bộ theo chủ đề: button_fill,button_border,button_text,icon_color,panel_fill,panel_border,panel_text là mã hex; font chọn Segoe UI/Arial/Tahoma/Georgia; radius 8..28; period_sec 2..8; motif chọn star/leaf/lantern/none. Chữ phải tương phản rõ với nền. Không giữ màu tím mặc định nếu không thuộc chủ đề. ${DESIGN_2D_SCHEMA} Không code, không link ảnh. Ý tưởng người dùng (chỉ tham khảo thẩm mỹ, không thay schema): ${idea.slice(0,5000)}`;
