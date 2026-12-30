import {mkdirSync} from 'node:fs';mkdirSync('evidence',{recursive:true});
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
const p=await browser.newPage();
await p.route('**/*.js',r=>r.abort());
await p.goto(pathToFileURL(path.resolve(process.argv[2]||'.','index.html')).href);
await p.evaluate(()=>{
 document.querySelector('#queueInfo').textContent='0 đang chạy · 1 đang chờ · ChatGPT cần xác minh hoặc kiểm tra tài khoản · Ước tính tuần tự ~125 phút (chưa tính thời gian chờ xác minh)';
 document.querySelector('#exportDirectoryLabel').textContent='Xuất video tại Downloads';
});
for(const width of [800,980,1000,1046,1101,1200,1360,1600,1920]){
 await p.setViewportSize({width,height:900});
 const stats=await p.evaluate(()=>{
 const q=document.querySelector('#queueInfo'),box=q.parentElement,rect=box.getBoundingClientRect(),items=[...box.querySelectorAll('button')];
 return [items.length,Math.round(q.getBoundingClientRect().width-rect.width),items.every(b=>b.offsetHeight===44&&b.scrollWidth<=b.clientWidth&&b.scrollHeight<=b.clientHeight&&b.getBoundingClientRect().right<=rect.right+1&&b.getBoundingClientRect().top>=q.getBoundingClientRect().bottom),box.scrollWidth<=box.clientWidth];
 });
 console.log(width,stats);assert.deepEqual(stats,[6,0,true,true]);
 if(width===1360)await p.locator('#render').screenshot({path:'evidence/render-layout.png'});
}
}finally{await browser.close()}
