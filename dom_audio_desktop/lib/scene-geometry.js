/* Edge handles stretch one dimension; corners optionally preserve aspect ratio. */
(()=>{
 const handles=b=>[['nw',b.x,b.y],['n',b.x+b.w/2,b.y],['ne',b.x+b.w,b.y],['e',b.x+b.w,b.y+b.h/2],['se',b.x+b.w,b.y+b.h],['s',b.x+b.w/2,b.y+b.h],['sw',b.x,b.y+b.h],['w',b.x,b.y+b.h/2]];
 function resize(box,handle,dx,dy,locked){
  const b={...box},right=box.x+box.w,bottom=box.y+box.h;
  if(handle.includes('w')){b.w=Math.max(.02,box.w-dx);b.x=right-b.w;}
  if(handle.includes('e'))b.w=Math.max(.02,box.w+dx);
  if(handle.includes('n')){b.h=Math.max(.02,box.h-dy);b.y=bottom-b.h;}
  if(handle.includes('s'))b.h=Math.max(.02,box.h+dy);
  if(locked&&handle.length===2){
   const ratio=box.w/box.h;
   if(Math.abs((b.w-box.w)/box.w)>=Math.abs((b.h-box.h)/box.h))b.h=b.w/ratio;else b.w=b.h*ratio;
   if(handle.includes('w'))b.x=right-b.w;if(handle.includes('n'))b.y=bottom-b.h;
  }
  return b;
 }
 globalThis.DomSceneGeometry={handles,resize};
 if(typeof module!=='undefined')module.exports=globalThis.DomSceneGeometry;
})();
