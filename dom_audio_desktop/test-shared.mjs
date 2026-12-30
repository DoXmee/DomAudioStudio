import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {Studio} from './service.mjs';
test('shared Chrome: ChatGPT only closes its own tab; Gemini and voice remain',async()=>{
 const data=await fs.mkdtemp(path.join(os.tmpdir(),'dom-shared-'));
 const s=new Studio({data});
 try{
 const [ctx,second]=await Promise.all([s.g.context(),s.g.context()]);assert.equal(ctx,second);
 await ctx.route('https://chatgpt.com/**',r=>r.fulfill({contentType:'text/html',body:'<title>ChatGPT</title><button data-testid="profile-button">Me</button><div id="prompt-textarea">Ask</div>'}));
 const gem=s.g.page=await ctx.newPage(),voice=s.voiceClient.page=await ctx.newPage();
 const chat=await s.c.open();assert.equal(chat.context(),ctx);assert.equal(await s.c.open(),chat);
 assert.equal((await s.c.inspect()).state,'ready');await s.c.close();assert.ok(chat.isClosed());assert.ok(!gem.isClosed()&&!voice.isClosed());
 await gem.close();const tab=await s.c.open();assert.equal(tab.context(),ctx);assert.equal((await s.c.login()).state,'manual_login');assert.ok(!voice.isClosed());await s.c.close();
 }finally{await s.g.ctx?.close();await fs.rm(data,{recursive:true,force:true,maxRetries:3});}
});
