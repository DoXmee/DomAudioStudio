const box=(x,y,w,h)=>({x,y,w,h});
export function defaultComposition(){return {version:1,background:'#17152B',video:box(0,0,1,1),frame:box(0,0,1,1),subtitle:{...box(.1,.82,.8,.14),size:48,color:'#FFF0CD'},channel:{...box(.18,.035,.42,.1),enabled:false,size:52,color:'#FFF0CD'}};}
export function normalizeComposition(value){
 const d=defaultComposition(),v=value||d;if(v.version!==1)throw Error('Bố cục không đúng phiên bản');
 const color=c=>{if(!/^#[\da-f]{6}$/i.test(c))throw Error('Màu cần mã HEX #RRGGBB');return c.toUpperCase();};
 const rect=(r,name)=>{if(!r||!['x','y','w','h'].every(k=>Number.isFinite(r[k])))throw Error('Vị trí '+name+' không hợp lệ');if(r.x< -2||r.y< -2||r.x>2||r.y>2||r.w<.02||r.h<.02||r.w>4||r.h>4||r.x+r.w<=0||r.y+r.h<=0||r.x>=1||r.y>=1)throw Error(name+' phải còn nằm trong vùng video');return Object.fromEntries(['x','y','w','h'].map(k=>[k,r[k]]));};
 const text=(r,name)=>{const b=rect(r,name);if(b.x<0||b.y<0||b.x+b.w>1.0001||b.y+b.h>1.0001)throw Error(name+' không được vượt ra ngoài video');if(!Number.isFinite(r.size)||r.size<16||r.size>120)throw Error('Cỡ chữ từ 16 đến 120');return {...b,size:r.size,color:color(r.color)};};
 return {version:1,background:color(v.background),video:rect(v.video,'Video'),frame:rect(v.frame,'Khung'),subtitle:text(v.subtitle,'Phụ đề'),channel:{...text(v.channel,'Tên kênh'),enabled:!!v.channel.enabled}};
}
