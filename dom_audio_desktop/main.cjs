const bootStarted=process.hrtime.bigint();let htmlReadyMs=0,resolvePage;const pageLoaded=new Promise(resolve=>resolvePage=resolve);
const {app,BrowserWindow,ipcMain,dialog,shell,protocol,net,nativeImage}=require('electron');
const {spawn}=require('node:child_process');
const path=require('node:path'),fs=require('node:fs/promises'),{pathToFileURL,fileURLToPath}=require('node:url');
let studio,win,iphone;const picked=new Set();
const legacyData=app.getPath('userData');
const dataRoot=process.env.DOM_USER_DATA||path.join(app.isPackaged?path.dirname(process.execPath):__dirname,'data');
require('node:fs').mkdirSync(dataRoot,{recursive:true});app.setPath('userData',dataRoot);
const appTemp=path.join(dataRoot,'temp');require('node:fs').mkdirSync(appTemp,{recursive:true});app.setPath('temp',appTemp);process.env.TEMP=appTemp;process.env.TMP=appTemp;
const single=app.requestSingleInstanceLock();if(!single)app.quit();
app.on('second-instance',()=>{win?.show();win?.focus();});
app.whenReady().then(async()=>{
 if(!single)return;
 const root=__dirname,resources=app.isPackaged?process.resourcesPath:path.join(root,'runtime');
 const {Studio}=await import('./service.mjs');
 if(!process.env.DOM_USER_DATA){const {migrateData}=await import('./lib/storage.mjs');await migrateData(legacyData,dataRoot);}
 studio=new Studio({data:app.getPath('userData'),defaultExportDir:process.env.DOM_EXPORT_DIR||app.getPath('downloads'),assets:path.join(resources,'assets'),bin:path.join(resources,'bin'),engineExe:path.join(resources,'renderer/DomRenderer.exe'),profileRoot:process.env.DOM_PROFILE_ROOT,notify:event=>{if(win&&!win.isDestroyed())win.webContents.send('dom:event',event);}});
 studio.voiceClient.onTerms=external=>{
  void dialog.showMessageBox({
   type:'info',title:'Đom Audio Studio • Thiết lập giọng đọc',
   message:external?'Google AI Studio đang hỏi bạn có tin tưởng ứng dụng voice này không':'Google AI Studio đang chờ bạn xác nhận điều khoản',
   detail:'Mở tab Google AI Studio trong Chrome và đọc điều khoản. Nếu đồng ý, tích các ô bắt buộc rồi bấm Tiếp tục (Continue). Nếu Google báo ứng dụng do nhà phát triển khác tạo, chỉ tiếp tục khi bạn tin tưởng ứng dụng. Không nhập thông tin nhạy cảm. Giữ tab mở. Khi bảng giọng xuất hiện, ứng dụng sẽ tự tiếp tục. Thời gian chờ tối đa 10 phút.',
   buttons:['Đã hiểu'],noLink:true
  }).catch(()=>{});
 };
 const startupReady=(async()=>{await studio.init();
 studio.restoreGameplay();if(studio.preferences.design?.framePath)studio.register(studio.preferences.design.framePath);
 const {IPhone}=await import('./lib/iphone.mjs');
 iphone=new IPhone({resources,data:dataRoot,register:p=>studio.register(p),notify:e=>{if(win&&!win.isDestroyed())win.webContents.send('dom:event',e);}});await iphone.init();})();startupReady.catch(e=>console.error('Startup failed:',e.message));
 const allowedLocal=p=>{const full=path.resolve(p);return [...studio.jobs.values()].some(j=>j.exportedPath&&path.resolve(j.exportedPath)===full)||full.startsWith(path.resolve(app.getPath('userData'))+path.sep)||full.startsWith(path.resolve(resources)+path.sep)||picked.has(full)||studio.selected.has(full);};
 const handle=(name,fn)=>ipcMain.handle('dom:'+name,async(event,...args)=>{if(event.sender!==win.webContents)throw Error('Nguồn IPC không hợp lệ');try{await startupReady;return {ok:true,value:await fn(...args)};}catch(e){return {ok:false,error:e.message};}});
 handle('iphoneLibrary',()=>iphone.librarySnapshot());handle('iphoneScan',()=>iphone.scan());handle('iphoneList',id=>iphone.list(id));handle('iphoneImport',ids=>iphone.import(ids));handle('iphoneConnect',udid=>iphone.connect(udid));handle('iphoneRecord',()=>iphone.record());handle('iphoneStop',()=>iphone.stop());handle('iphoneDisconnect',()=>iphone.disconnect());handle('iphoneAdopt',()=>iphone.adoptLast());handle('iphoneDelete',id=>iphone.remove(id));
 handle('iphoneAudioMode',mode=>iphone.setAudioMode(mode));handle('iphoneQuality',quality=>iphone.setQuality(quality));
 handle('iphonePlay',async id=>{const item=await iphone.getVideo(id);await iphone.probe(item.path);const {playVideo}=await import('./lib/player.mjs');return playVideo(path.join(resources,'bin'),item.path,item.name);});
 handle('iphoneDriver',async()=>{if(iphone.state.recording||iphone.operation)throw Error('Dừng quay/chép video trước khi mở trình cài driver.');await new Promise((resolve,reject)=>{const child=spawn(path.join(resources,'iphone-mirror/iPhoneMirror-v1.8.5-pre7-win-x64/iPhoneMirror.Driver.exe'),[],{windowsHide:false,detached:true,stdio:'ignore'});child.once('error',reject);child.once('spawn',()=>{child.unref();resolve();});});return true;});
 handle('iphoneUse',async id=>{const item=await iphone.getVideo(id);await iphone.probe(item.path);studio.register(item.path);return item;});
 handle('saveDesign',v=>studio.saveDesign(v));
 handle('uiReady',async()=>{await pageLoaded;if(!shuttingDown)studio.pump();const timing={totalMs:Number(process.hrtime.bigint()-bootStarted)/1e6,htmlReadyMs,at:new Date().toISOString()};await fs.writeFile(path.join(dataRoot,'startup-last.json'),JSON.stringify(timing));return timing;});
 handle('sceneAsset',async(kind,file)=>{if(kind==='video'){if(!file){file=path.join(resources,'assets/demo-media/gameplay.mp4');studio.register(file);}const {previewVideo}=await import('./lib/scene_assets.mjs');return previewVideo(studio,file);}studio.assertSelected(file);return {dataUrl:'data:image/png;base64,'+(await fs.readFile(file)).toString('base64')};});
 handle('catalogue',()=>studio.catalogue());handle('saveSpokenText',value=>studio.saveSpokenText(value));handle('packPreview',id=>studio.packPreview(id));handle('takeMigrationForm',async()=>{const file=path.join(dataRoot,'migration-form.json');try{const form=JSON.parse(await fs.readFile(file,'utf8'));await fs.unlink(file);return form;}catch{return null;}});handle('deletePack',id=>studio.deletePack(id));handle('cleanup',()=>studio.cleanup());handle('deleteJob',id=>studio.deleteJob(id));
 handle('exportDirectory',async()=>{const r=await dialog.showOpenDialog(win,{title:'Chọn thư mục xuất video hoàn chỉnh',defaultPath:studio.preferences.exportDirectory,properties:['openDirectory']});if(r.canceled)return null;return studio.setExportDirectory(r.filePaths[0]);});
 handle('openVideo',async id=>{const j=studio.jobs.get(id);if(j?.status!=='completed')throw Error('Video chưa hoàn tất');const file=await studio.exportVideo(id);await new Promise((resolve,reject)=>{const player=spawn(path.join(resources,'bin/ffplay.exe'),['-autoexit','-window_title',j.plan?.title||j.settings?.title||'Đom Audio','-x','1280','-y','720','-i',file],{windowsHide:false,detached:true,stdio:'ignore'});player.once('error',reject);player.once('spawn',()=>{player.unref();resolve();});});return file;});handle('connect',login=>studio.connect(!!login));handle('connectAll',()=>studio.connectAll());handle('connectChatGpt',login=>studio.connectChatGpt(!!login));handle('prompts',value=>studio.prompts(value));
 handle('downloadReference',async id=>{const r=await dialog.showSaveDialog(win,{title:'Lưu ảnh tham chiếu để đính kèm cùng prompt',defaultPath:path.join(app.getPath('downloads'),'curved-reference.png'),filters:[{name:'PNG',extensions:['png']}]});if(r.canceled)return null;await fs.copyFile(id?path.join(await studio.referencePack(id),'frame.png'):path.join(root,'lib/curved-reference.png'),r.filePath);return r.filePath;});
 handle('start',(s,o)=>studio.start(s,o));handle('pause',id=>studio.pause(id));handle('queue',(cmd,id)=>studio.queue(cmd,id));handle('sample',(voice,speed,pitch)=>studio.sample(voice,speed,pitch));handle('suggest',idea=>studio.suggest(idea));handle('pasteEffect',raw=>studio.pasteEffect(raw));
 handle('gameplayInspect',file=>studio.inspectGameplay(file));handle('saveGameplay',value=>studio.saveGameplay(value));
 handle('gameplayPlay',async file=>{studio.assertSelected(file);await studio.engine('validate-media',file,'gameplay');const {playVideo}=await import('./lib/player.mjs');return playVideo(path.join(resources,'bin'),file,path.basename(file));});
 handle('choose',async kind=>{const types={gameplay:['mp4','mov','mkv','webm','m4v','avi'],intro_video:['mp4'],outro_video:['mp4'],voice:['mp3','wav'],music_file:['mp3','wav'],srt:['srt'],logo:['png'],frame:['png'],background:['png'],theme:['json'],effects:['json','zip'],pack:['zip'],text:['txt'],scene_frame:['png']};if(!types[kind])throw Error('Loại tệp không hỗ trợ');
  const r=await dialog.showOpenDialog(win,{title:'Chọn '+kind,properties:kind==='gameplay'?['openFile','multiSelections']:['openFile'],filters:[{name:kind,extensions:types[kind]}]});if(r.canceled)return null;
  if(kind==='gameplay'){if(r.filePaths.length>100)throw Error('Mỗi lần chọn tối đa 100 video');const items=[];for(const file of r.filePaths){picked.add(path.resolve(file));studio.register(file);items.push(await studio.inspectGameplay(file));}return {path:items[0].path,items};}
  const file=r.filePaths[0];picked.add(path.resolve(file));studio.register(file);
  if(kind==='scene_frame'){
   const stat=await fs.stat(file);if(stat.size>40*1024*1024)throw Error('PNG tối đa 40 MB');
   const bytes=await fs.readFile(file);if(bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw Error('Khung cần là PNG thật');
   const image=nativeImage.createFromBuffer(bytes),size=image.getSize();if(image.isEmpty()||size.width*size.height>24000000)throw Error('Khung trống hoặc lớn hơn 24 triệu pixel');
   const bitmap=image.toBitmap();let min=255,max=0;for(let i=3;i<bitmap.length;i+=4){min=Math.min(min,bitmap[i]);max=Math.max(max,bitmap[i]);}if(min>=250||max===0)throw Error('Khung cần có cả họa tiết và nền trong suốt thật');
   const {createHash}=require('node:crypto');const folder=path.join(dataRoot,'frames');await fs.mkdir(folder,{recursive:true});const target=path.join(folder,createHash('sha256').update(bytes).digest('hex')+'.png');if(!await fs.stat(target).catch(()=>null))await fs.writeFile(target,bytes);studio.register(target);return {path:target,width:size.width,height:size.height};
  }
  if(kind==='text'){const s=await fs.stat(file);if(s.size>4*1024*1024)throw Error('Truyện TXT quá lớn');return {path:file,text:await fs.readFile(file,'utf8')};}
  if(kind==='pack')return {path:file,...await studio.importPack(file)};
  if(kind==='effects'){if(path.extname(file).toLowerCase()==='.json')await studio.engine('motion-json',file);else{const temp=path.join(app.getPath('userData'),'effect-validation');await fs.mkdir(temp,{recursive:true});await studio.engine('motion-import',file,temp);}}
  else {const info=await studio.validateFile(kind,file);return {path:file,info};}return {path:file};
 });
 handle('reveal',async p=>{if(!allowedLocal(p))throw Error('Đường dẫn không được phép');shell.showItemInFolder(p);});
 handle('readStory',async id=>{const j=studio.jobs.get(id);if(!j)throw Error('Không có tác vụ');return fs.readFile(path.join(app.getPath('userData'),'jobs',id,'story.txt'),'utf8');});
 handle('media',async p=>{if(!allowedLocal(p))throw Error('Tệp không được phép');return pathToFileURL(p).href;});
 handle('export',id=>studio.exportVideo(id));
 handle('exportPack',async id=>{const j=studio.jobs.get(id);if(!j?.packReady)throw Error('Bộ thiết kế chưa xong');const r=await dialog.showSaveDialog(win,{defaultPath:path.join(app.getPath('downloads'),'Dom_Audio_Thiet_ke.zip'),filters:[{name:'ZIP',extensions:['zip']}]});if(r.canceled)return;await fs.copyFile(path.join(await studio.jobPackPath(j),'pack.zip'),r.filePath);return r.filePath;});
 win=new BrowserWindow({width:1360,height:960,minWidth:1000,minHeight:720,title:process.env.DOM_TEST_TITLE||'Đom Audio Studio',backgroundColor:'#11101a',webPreferences:{preload:path.join(root,'preload.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true}});win.removeMenu();
 win.webContents.setWindowOpenHandler(({url})=>{if(/^https:\/\//.test(url))shell.openExternal(url);return {action:'deny'};});win.webContents.on('will-navigate',(e,url)=>{if(!url.startsWith('file:'))e.preventDefault();});
 win.webContents.once('did-finish-load',()=>{htmlReadyMs=Number(process.hrtime.bigint()-bootStarted)/1e6;resolvePage();});
 await win.loadFile(path.join(root,'index.html'));
 if(process.env.DOM_SHOW_TEST_JOB&&studio.jobs.has(process.env.DOM_SHOW_TEST_JOB))win.webContents.send('dom:event',{job:studio.jobs.get(process.env.DOM_SHOW_TEST_JOB)});
}).catch(error=>{dialog.showErrorBox('Không khởi động được Đom Audio',error.stack||error.message);app.quit();});
// Keep the process alive until USB teardown and the current PC recording finish.
// This also handles Quit/Alt+F4, not only closing the last BrowserWindow.
let shuttingDown=false,shutdownFinished=false;
app.on('before-quit',event=>{if(shutdownFinished)return;event.preventDefault();if(shuttingDown)return;shuttingDown=true;(async()=>{try{await iphone?.close();await studio?.preferenceWrites?.catch(()=>{});await studio?.close();await studio?.c?.close().catch(()=>{});await studio?.g.ctx?.close().catch(()=>{});}finally{shutdownFinished=true;app.quit();}})().catch(error=>{console.error('Shutdown:',error.message);});});
app.on('window-all-closed',()=>app.quit());
