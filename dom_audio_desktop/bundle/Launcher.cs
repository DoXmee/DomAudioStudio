// Self-contained Windows bootstrap/update host. No PowerShell or execution-policy changes.
using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Diagnostics;
using System.Threading;
using System.Collections;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using System.Drawing;

class Launcher : Form {
 const string ManifestBase64="__MANIFEST_BASE64__";
 static readonly JavaScriptSerializer Json=new JavaScriptSerializer{MaxJsonLength=64000000,RecursionLimit=200};
 static Dictionary<string,object> Config;
 static string Home,Programs,Target,Logs,BundleRoot,SystemRoot,Downloads;
 static bool Test,NoLaunch,FailAfterSwap,Finished;static string TestZip;
 Label title=new Label(),message=new Label();ProgressBar progress=new ProgressBar();
 static Launcher Window;
 [STAThread] static int Main(string[] args){
  AppContext.SetSwitch("Switch.System.IO.UseLegacyPathHandling",false);AppContext.SetSwitch("Switch.System.IO.BlockLongPaths",false);
  Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
  try{
   Config=Json.Deserialize<Dictionary<string,object>>(Encoding.UTF8.GetString(Convert.FromBase64String(ManifestBase64)));
   BundleRoot=Path.GetDirectoryName(Application.ExecutablePath);SystemRoot=Path.Combine(BundleRoot,"He_thong");
   int index=Array.IndexOf(args,"--test-home");Test=index>=0;
   if(Test){if(index+1>=args.Length)throw new Exception("Missing test home");Home=Path.GetFullPath(args[index+1]);if(!Path.GetFileName(Home).StartsWith("bundle-qa-",StringComparison.Ordinal)||!File.Exists(Path.Combine(Home,".dom-audio-qa")))throw new Exception("Test home must have an explicit QA marker");}
   else Home=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
   Programs=Path.Combine(Home,"Programs");Target=Path.Combine(Programs,"DomAudioStudio");Logs=Path.Combine(Home,"DomAudioStudioLauncher","logs");Directory.CreateDirectory(Logs);ResolveInstallLocation();Downloads=Test?Path.Combine(Home,"Downloads"):GetDownloads();
   Directory.CreateDirectory(Logs);NoLaunch=Test&&args.Contains("--no-launch");FailAfterSwap=Test&&args.Contains("--fail-after-swap");
   int zipArg=Array.IndexOf(args,"--validate-test-zip");if(Test&&zipArg>=0&&zipArg+1<args.Length)TestZip=args[zipArg+1];
   Application.Run(Window=new Launcher());return ExitCode;
  }catch(Exception e){if(Test&&Logs!=null){Directory.CreateDirectory(Logs);File.WriteAllText(Path.Combine(Logs,"last-result.json"),Json.Serialize(new{ok=false,error=e.Message,target=Target,testMode=Test}));}else MessageBox.Show(e.Message,"Đom Audio — không khởi động được",MessageBoxButtons.OK,MessageBoxIcon.Error);return 1;}
 }
 static void ResolveInstallLocation(){
  string file=Path.Combine(Home,"DomAudioStudioLauncher","installation.json");if(!File.Exists(file))return;
  var value=Json.Deserialize<Dictionary<string,object>>(File.ReadAllText(file,Encoding.UTF8));object format,dest;
  if(!value.TryGetValue("format",out format)||(string)format!="dom-audio-location-1"||!value.TryGetValue("target",out dest)||!(dest is string)||!Path.IsPathRooted((string)dest))throw new Exception("Cấu hình vị trí app không hợp lệ. Chưa thay đổi dữ liệu.");
  string custom=Path.GetFullPath((string)dest),parent=Path.GetDirectoryName(custom);
  if(string.IsNullOrEmpty(parent)||SamePath(custom,Path.GetPathRoot(custom))||Test&&!Within(Home,custom))throw new Exception("Vị trí app nằm ngoài thư mục được phép.");
  if(!Directory.Exists(custom)||!File.Exists(Path.Combine(custom,"DomAudioStudio.exe"))||!File.Exists(Path.Combine(parent,".dom-audio-owned")))throw new Exception("Không tìm thấy app tại "+custom+". Kiểm tra ổ đĩa đã kết nối; không tạo app mới trên ổ C.");
  for(string part=custom;!string.IsNullOrEmpty(part);part=Path.GetDirectoryName(part))NoLink(part);
  Target=custom;Programs=parent;
 }
 static int ExitCode=0;
 Launcher(){Text="Đom Audio · Khởi động và cập nhật";ClientSize=new Size(660,220);StartPosition=FormStartPosition.CenterScreen;BackColor=Color.FromArgb(22,18,31);ForeColor=Color.FromArgb(242,228,207);Font=new Font("Segoe UI",10);FormBorderStyle=FormBorderStyle.FixedDialog;MaximizeBox=false;
  title.Text="ĐOM AUDIO STUDIO";title.Font=new Font(Font.FontFamily,17,FontStyle.Bold);title.SetBounds(26,22,600,34);
  message.SetBounds(28,76,600,65);message.Text="Đang kiểm tra gói ứng dụng…";
  progress.SetBounds(28,165,602,16);progress.Style=ProgressBarStyle.Marquee;Controls.AddRange(new Control[]{title,message,progress});
  Shown+=(s,e)=>{var worker=new Thread(Run){IsBackground=true};worker.SetApartmentState(ApartmentState.STA);worker.Start();};FormClosing+=(s,e)=>{if(!Finished){e.Cancel=true;MessageBox.Show("Đang xử lý an toàn dữ liệu. Vui lòng chờ hoàn tất.",Text);}};
 }
 static void Status(string text){File.AppendAllText(Path.Combine(Logs,"update.log"),DateTimeOffset.Now.ToString("o")+" "+text+Environment.NewLine,Encoding.UTF8);Window.BeginInvoke((Action)(()=>Window.message.Text=text));}
 static string Hash(string file){using(var s=File.OpenRead(file))using(var h=SHA256.Create())return BitConverter.ToString(h.ComputeHash(s)).Replace("-","").ToLowerInvariant();}
 static string TextValue(string key){return (string)Config[key];}
 static bool SamePath(string a,string b){return string.Equals(Path.GetFullPath(a).TrimEnd('\\'),Path.GetFullPath(b).TrimEnd('\\'),StringComparison.OrdinalIgnoreCase);}
 static bool Within(string root,string child){return Path.GetFullPath(child).StartsWith(Path.GetFullPath(root).TrimEnd('\\')+"\\",StringComparison.OrdinalIgnoreCase);}
 static void NoLink(string p){if((File.GetAttributes(p)&FileAttributes.ReparsePoint)!=0)throw new Exception("Không xử lý thư mục liên kết: "+p);}
 static void CheckArchive(string name,string hash){string p=Path.Combine(SystemRoot,name);if(!File.Exists(p))throw new Exception("Thiếu "+name+". Hãy giải nén TOÀN BỘ ZIP rồi chạy lại, không mở EXE bên trong ZIP.");if(!string.Equals(Hash(p),hash,StringComparison.OrdinalIgnoreCase))throw new Exception("Gói "+name+" bị hỏng hoặc đã thay đổi. Chưa cập nhật app/dữ liệu. Hãy tải lại ZIP.");}
 static Dictionary<string,object> Critical {get{return (Dictionary<string,object>)Config["critical"];}}
 static bool Matches(string root){try{foreach(var pair in Critical){string p=Path.Combine(root,pair.Key.Replace('/',Path.DirectorySeparatorChar));if(!File.Exists(p)||!string.Equals(Hash(p),(string)pair.Value,StringComparison.OrdinalIgnoreCase))return false;}return true;}catch{return false;}}
 static long Number(string key){return Convert.ToInt64(Config[key]);}
 static void Extract(string zip,string dest,long maxBytes){
  Directory.CreateDirectory(dest);var names=new HashSet<string>(StringComparer.OrdinalIgnoreCase);long total=0;int count=0;
  using(var z=ZipFile.OpenRead(zip))foreach(var entry in z.Entries){
   if(++count>60000)throw new Exception("Gói có quá nhiều tệp");string n=entry.FullName.Replace('/',Path.DirectorySeparatorChar);
   if(n.IndexOf(':')>=0||Path.IsPathRooted(n)||!names.Add(n))throw new Exception("Tên tệp ZIP không an toàn: "+n);
   int mode=(entry.ExternalAttributes>>16)&0xF000;if(mode==0xA000)throw new Exception("Gói không được chứa liên kết");
   string p=Path.GetFullPath(Path.Combine(dest,n));if(!Within(dest,p))throw new Exception("Tệp ZIP nằm ngoài thư mục đích");
   total=checked(total+entry.Length);if(total>maxBytes)throw new Exception("Gói giải nén vượt dung lượng khai báo");
   if(string.IsNullOrEmpty(entry.Name)){Directory.CreateDirectory(p);continue;}
   Directory.CreateDirectory(Path.GetDirectoryName(p));using(var source=entry.Open())using(var target=new FileStream(p,FileMode.CreateNew,FileAccess.Write,FileShare.None)){source.CopyTo(target);target.Flush(true);if(target.Length!=entry.Length)throw new Exception("Giải nén thiếu dữ liệu: "+n);}
  }
 }
 static object Expand(object v,string data){
  string s=v as string;if(s!=null){foreach(var pair in new[]{new[]{"@@DOM_DATA@@",data},new[]{"@@DOM_APP@@",Target},new[]{"@@DOM_DOWNLOADS@@",Downloads}})if(s.StartsWith(pair[0],StringComparison.Ordinal))return pair[1]+s.Substring(pair[0].Length);return s;}
  var map=v as Dictionary<string,object>;if(map!=null)return map.ToDictionary(x=>x.Key,x=>Expand(x.Value,data));
  var list=v as IEnumerable;if(list!=null)return list.Cast<object>().Select(x=>Expand(x,data)).ToArray();return v;
 }
 static void Seed(string dest){
  Extract(Path.Combine(SystemRoot,"du_lieu_ban_dau.zip"),dest,Number("seedBytes")+16*1024*1024);
  var snapshot=Json.Deserialize<Dictionary<string,object>>(File.ReadAllText(Path.Combine(dest,"_snapshot.json"),Encoding.UTF8));
  foreach(var item in (IEnumerable)snapshot["files"]){var row=(Dictionary<string,object>)item;string p=Path.GetFullPath(Path.Combine(dest,((string)row["path"]).Replace('/',Path.DirectorySeparatorChar)));if(!Within(dest,p)||!File.Exists(p)||!string.Equals(Hash(p),(string)row["sha256"],StringComparison.OrdinalIgnoreCase))throw new Exception("Dữ liệu mẫu không khớp: "+row["path"]);}
  // Expand against FINAL paths, never temporary staging paths.
  foreach(string p in Directory.GetFiles(dest,"*.json",SearchOption.AllDirectories)){if(Path.GetFileName(p)=="_snapshot.json")continue;object v=Json.DeserializeObject(File.ReadAllText(p,Encoding.UTF8));File.WriteAllText(p,Json.Serialize(Expand(v,Path.Combine(Target,"data"))),new UTF8Encoding(false));}
  string prefs=Path.Combine(dest,"preferences.json");if(File.Exists(prefs)){var v=Json.Deserialize<Dictionary<string,object>>(File.ReadAllText(prefs,Encoding.UTF8));object dir;if(v.TryGetValue("exportDirectory",out dir)&&!Directory.Exists((string)dir)){Directory.CreateDirectory(Downloads);v["exportDirectory"]=Downloads;File.WriteAllText(prefs,Json.Serialize(v),new UTF8Encoding(false));}}
  File.WriteAllText(Path.Combine(dest,"storage-migration.json"),Json.Serialize(new{version=1,from=Path.Combine(Target,"data"),to=Path.Combine(Target,"data"),source="Credential-free initial bundle snapshot"}),new UTF8Encoding(false));
 }
 static Process[] OwnedProcesses(){var list=new List<Process>();foreach(var name in new[]{"DomAudioStudio","DomRenderer","ffplay","IPhoneFiles"})foreach(var p in Process.GetProcessesByName(name)){try{if(Within(Target,p.MainModule.FileName))list.Add(p);else p.Dispose();}catch{p.Dispose();}}return list.ToArray();}
 static void CloseApp(){
  Status("Đang yêu cầu app lưu tiến độ và đóng an toàn…");foreach(var p in OwnedProcesses()){try{if(p.MainWindowHandle!=IntPtr.Zero)p.CloseMainWindow();}finally{p.Dispose();}}
  var end=DateTime.UtcNow.AddMinutes(3);while(DateTime.UtcNow<end){var ps=OwnedProcesses();if(ps.Length==0)return;foreach(var p in ps)p.Dispose();Thread.Sleep(300);}
  throw new Exception("App chưa đóng xong. Hãy tạm dừng tác vụ, dừng quay và đóng app rồi chạy lại. Bộ cập nhật không buộc tắt tiến trình hoặc xóa dữ liệu.");
 }
 static void SnapshotMetadata(string source,string dest){
  if(!Directory.Exists(source))return;Directory.CreateDirectory(dest);
  foreach(var rootName in new[]{"jobs","library","iphone","retained-designs","retained-jobs"}){string root=Path.Combine(source,rootName);if(!Directory.Exists(root))continue;foreach(var p in Directory.GetFiles(root,"*.json",SearchOption.AllDirectories)){NoLink(p);string relative=p.Substring(source.Length+1),target=Path.Combine(dest,relative);Directory.CreateDirectory(Path.GetDirectoryName(target));File.Copy(p,target,false);}}
  foreach(var name in new[]{"preferences.json","storage-migration.json"}){string p=Path.Combine(source,name);if(File.Exists(p))File.Copy(p,Path.Combine(dest,name),false);}
 }
 static void SafeRemoveOwned(string folder,string marker){if(!Within(Programs,folder)||SamePath(Target,folder)||!File.Exists(Path.Combine(folder,marker)))throw new Exception("Từ chối dọn thư mục không thuộc bộ cập nhật");foreach(var p in Directory.GetFileSystemEntries(folder,"*",SearchOption.AllDirectories))NoLink(p);Directory.Delete(folder,true);}
 static void RecoverInterrupted(){
  if(!Directory.Exists(Programs))return;
  foreach(string tx in Directory.GetDirectories(Programs,"DomAudioStudio.update-*")){
   NoLink(tx);if(!File.Exists(Path.Combine(tx,".dom-audio-transaction")))continue;string held=Path.Combine(tx,"data"),old=Path.Combine(tx,"old"),live=Path.Combine(Target,"data");
   if(File.Exists(Path.Combine(tx,"inplace.json"))){CloseApp();if(File.Exists(Path.Combine(tx,"committed"))&&Matches(Target))FinishInPlace(tx);else{Status("Đang phục hồi chương trình sau cập nhật gián đoạn…");RollbackInPlace(tx);}if(!Directory.Exists(Path.Combine(tx,"old")))SafeRemoveOwned(tx,".dom-audio-transaction");continue;}
   if(Directory.Exists(held)){
    if(Directory.Exists(live))throw new Exception("Có hai thư mục dữ liệu sau lần cập nhật gián đoạn. Không chép đè. Dữ liệu dự phòng còn tại "+held);
    Status("Đang phục hồi dữ liệu của lần cập nhật bị gián đoạn…");
    if(Directory.Exists(old)){if(Directory.Exists(Target))Directory.Move(Target,Path.Combine(tx,"interrupted-new"));Directory.Move(old,Target);}
    Directory.CreateDirectory(Target);Directory.Move(held,live);
   }else if(!Directory.Exists(Target)&&Directory.Exists(old))Directory.Move(old,Target);
   if(!Directory.Exists(held)&&!Directory.Exists(old))SafeRemoveOwned(tx,".dom-audio-transaction");
  }
 }
 static bool Exists(string p){return File.Exists(p)||Directory.Exists(p);}
 static void MoveEntry(string source,string dest){if(Directory.Exists(source))Directory.Move(source,dest);else File.Move(source,dest);}
 static string[] EntryNames(string folder){return Directory.GetFileSystemEntries(folder).Where(p=>!string.Equals(Path.GetFileName(p),"data",StringComparison.OrdinalIgnoreCase)).Select(Path.GetFileName).OrderBy(p=>p,StringComparer.OrdinalIgnoreCase).ToArray();}
 static void WriteJournal(string tx,string[] oldNames,string[] newNames){var bytes=Encoding.UTF8.GetBytes(Json.Serialize(new{oldNames=oldNames,newNames=newNames}));using(var f=new FileStream(Path.Combine(tx,"inplace.json"),FileMode.CreateNew,FileAccess.Write,FileShare.None)){f.Write(bytes,0,bytes.Length);f.Flush(true);}}
 static string[] JournalNames(Dictionary<string,object> journal,string key){var names=((IEnumerable)journal[key]).Cast<object>().Select(x=>(string)x).ToArray();foreach(string n in names)if(n!=Path.GetFileName(n)||n=="."||n==".."||string.Equals(n,"data",StringComparison.OrdinalIgnoreCase)||n.IndexOf(':')>=0)throw new Exception("Nhật ký cập nhật không hợp lệ");return names;}
 static void RollbackInPlace(string tx){
  var journal=Json.Deserialize<Dictionary<string,object>>(File.ReadAllText(Path.Combine(tx,"inplace.json"),Encoding.UTF8));string stage=Path.Combine(tx,"new"),old=Path.Combine(tx,"old"),failed=Path.Combine(tx,"failed-new");Directory.CreateDirectory(failed);Directory.CreateDirectory(Target);
  foreach(string n in JournalNames(journal,"newNames"))if(!Exists(Path.Combine(stage,n))&&!Exists(Path.Combine(failed,n))&&Exists(Path.Combine(Target,n)))MoveEntry(Path.Combine(Target,n),Path.Combine(failed,n));
  foreach(string n in JournalNames(journal,"oldNames"))if(Exists(Path.Combine(old,n)))MoveEntry(Path.Combine(old,n),Path.Combine(Target,n));
  if(Directory.Exists(old)&&Directory.GetFileSystemEntries(old).Length==0)Directory.Delete(old);
 }
 static void FinishInPlace(string tx){
  string old=Path.Combine(tx,"old"),metadata=Path.Combine(tx,"state-before-update"),backup=Path.Combine(Programs,"DomAudioStudio.Previous");
  if(Directory.Exists(old)&&Directory.GetFileSystemEntries(old).Length>0){if(Directory.Exists(backup))SafeRemoveOwned(backup,".dom-audio-backup");Directory.Move(old,backup);File.WriteAllText(Path.Combine(backup,".dom-audio-backup"),TextValue("buildId"));if(Directory.Exists(metadata))Directory.Move(metadata,Path.Combine(backup,"state-before-update"));}
  else if(Directory.Exists(old))Directory.Delete(old);
 }
 static string Install(){
  bool hasData=Directory.Exists(Path.Combine(Target,"data"));
  if(Matches(Target)&&hasData){Status("App đang đúng bản này. Giữ nguyên toàn bộ dữ liệu đã có.");return "already_current";}
  CheckArchive("chuong_trinh.zip",TextValue("appZipSha256"));if(!hasData)CheckArchive("du_lieu_ban_dau.zip",TextValue("seedZipSha256"));
  Directory.CreateDirectory(Programs);string tx=Path.Combine(Programs,"DomAudioStudio.update-"+Guid.NewGuid().ToString("N"));Directory.CreateDirectory(tx);File.WriteAllText(Path.Combine(tx,".dom-audio-transaction"),TextValue("buildId"));
  string stage=Path.Combine(tx,"new"),old=Path.Combine(tx,"old"),metadata=Path.Combine(tx,"state-before-update");bool journalWritten=false,committed=false;string outcome="installed";
  try{
   long need=Number("appBytes")+(!hasData?Number("seedBytes"):0)+512L*1024*1024;var drive=new DriveInfo(Path.GetPathRoot(Target));if(drive.AvailableFreeSpace<need)throw new Exception("Ổ đĩa cần trống khoảng "+Math.Ceiling(need/1073741824.0)+" GB để chuẩn bị an toàn. Chưa đổi bản cũ.");
   Status("Đang chuẩn bị chương trình và môi trường đi kèm…");Extract(Path.Combine(SystemRoot,"chuong_trinh.zip"),stage,Number("appBytes")+1024*1024);
   if(!Matches(stage))throw new Exception("Kiểm tra môi trường mới không đạt. Bản cũ được giữ nguyên.");
   if(!hasData){Status("Đang nhập bộ thiết kế, truyện và dữ liệu đã đóng gói…");Seed(Path.Combine(stage,"data"));}else outcome="updated_preserving_data";
   if(Directory.Exists(Target)){NoLink(Target);CloseApp();}
   // Determine presence once more after graceful shutdown, so freshly saved recording is included.
   string liveData=Path.Combine(Target,"data");if(Directory.Exists(liveData)){
    NoLink(liveData);if(Directory.Exists(Path.Combine(stage,"data")))Directory.Delete(Path.Combine(stage,"data"),true);
    SnapshotMetadata(liveData,metadata);
   }
   // Keep an existing NSIS uninstaller usable after a ZIP-based update.
   string uninstaller=Path.Combine(Target,"Uninstall Dom Audio Studio.exe");if(File.Exists(uninstaller))File.Copy(uninstaller,Path.Combine(stage,Path.GetFileName(uninstaller)),false);
   Directory.CreateDirectory(Target);Directory.CreateDirectory(old);string[] oldNames=EntryNames(Target),newNames=EntryNames(stage);foreach(string n in oldNames)NoLink(Path.Combine(Target,n));WriteJournal(tx,oldNames,newNames);journalWritten=true;
   foreach(string n in oldNames)MoveEntry(Path.Combine(Target,n),Path.Combine(old,n));
   int moved=0;foreach(string n in newNames){MoveEntry(Path.Combine(stage,n),Path.Combine(Target,n));if(Test&&Environment.GetCommandLineArgs().Contains("--simulate-interruption")&&++moved==1)Environment.Exit(9);}
   if(Directory.Exists(Path.Combine(stage,"data"))&&!Directory.Exists(liveData))Directory.Move(Path.Combine(stage,"data"),liveData);
   if(!Matches(Target))throw new Exception("Chương trình sau cập nhật không khớp gói");
   if(FailAfterSwap)throw new Exception("QA simulated failure after swap");
   SyncShortcuts();
   File.WriteAllText(Path.Combine(tx,"committed"),TextValue("buildId"));committed=true;
   try{FinishInPlace(tx);}catch(Exception e){Status("Đã cập nhật; bản trước còn được giữ tại "+old+". "+e.Message);}
   return outcome;
  }catch{
   // Existing data/ never moves, even when a viewer holds a directory handle.
   if(journalWritten&&!committed)RollbackInPlace(tx);
   throw;
  }finally{
   // A recovery tree with user data or an old program is deliberately left intact.
   if(Directory.Exists(tx)&&!Directory.Exists(old))try{SafeRemoveOwned(tx,".dom-audio-transaction");}catch{}
  }
 }
 [ComImport,Guid("00021401-0000-0000-C000-000000000046")] class ShellLinkObject {}
 [ComImport,Guid("000214F9-0000-0000-C000-000000000046"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IShellLinkW {
  void GetPath([Out,MarshalAs(UnmanagedType.LPWStr)] StringBuilder path,int count,IntPtr data,uint flags);
  void GetIDList(out IntPtr id);void SetIDList(IntPtr id);
  void GetDescription([Out,MarshalAs(UnmanagedType.LPWStr)] StringBuilder text,int count);void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string text);
  void GetWorkingDirectory([Out,MarshalAs(UnmanagedType.LPWStr)] StringBuilder text,int count);void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string text);
  void GetArguments([Out,MarshalAs(UnmanagedType.LPWStr)] StringBuilder text,int count);void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string text);
  void GetHotkey(out short key);void SetHotkey(short key);void GetShowCmd(out int cmd);void SetShowCmd(int cmd);
  void GetIconLocation([Out,MarshalAs(UnmanagedType.LPWStr)] StringBuilder text,int count,out int index);void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string text,int index);
  void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string text,uint reserved);void Resolve(IntPtr hwnd,uint flags);void SetPath([MarshalAs(UnmanagedType.LPWStr)] string path);
 }
 static void Link(string file){Directory.CreateDirectory(Path.GetDirectoryName(file));var link=(IShellLinkW)new ShellLinkObject();try{link.SetPath(Path.Combine(Target,"DomAudioStudio.exe"));link.SetWorkingDirectory(Target);link.SetIconLocation(Path.Combine(Target,"DomAudioStudio.exe"),0);link.SetDescription("Đom Audio Studio");((System.Runtime.InteropServices.ComTypes.IPersistFile)link).Save(file,true);}finally{Marshal.FinalReleaseComObject(link);}}
 static string LinkTarget(string file){var link=(IShellLinkW)new ShellLinkObject();try{((System.Runtime.InteropServices.ComTypes.IPersistFile)link).Load(file,0);var path=new StringBuilder(32768);link.GetPath(path,path.Capacity,IntPtr.Zero,0);return path.ToString();}finally{Marshal.FinalReleaseComObject(link);}}
 static void SyncShortcuts(){
  string desktop=Test?Path.Combine(Home,"Desktop"):Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),menu=Test?Path.Combine(Home,"StartMenu"):Environment.GetFolderPath(Environment.SpecialFolder.Programs);
  Link(Path.Combine(desktop,"Dom Audio Studio.lnk"));Link(Path.Combine(menu,"Dom Audio Studio.lnk"));
  // Repair other per-user shortcuts whose existing target is this app executable.
  foreach(var folder in new[]{desktop,menu})foreach(var file in Directory.GetFiles(folder,"*.lnk",SearchOption.AllDirectories))try{string old=LinkTarget(file);if(string.IsNullOrEmpty(old)||!string.Equals(Path.GetFileName(old),"DomAudioStudio.exe",StringComparison.OrdinalIgnoreCase))continue;Link(file);if(!SamePath(LinkTarget(file),Path.Combine(Target,"DomAudioStudio.exe")))throw new Exception("Shortcut không trỏ đúng app: "+file);}catch(Exception e){Status("Không sửa được shortcut "+file+": "+e.Message);}
  if(Test){var rows=new Dictionary<string,string>();foreach(var folder in new[]{desktop,menu})foreach(var file in Directory.GetFiles(folder,"*.lnk",SearchOption.AllDirectories))rows[file]=LinkTarget(file);File.WriteAllText(Path.Combine(Logs,"shortcuts.json"),Json.Serialize(rows),new UTF8Encoding(false));}
 }
 static string ChromePath(){foreach(var root in new[]{Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)}){string p=Path.Combine(root,"Google","Chrome","Application","chrome.exe");if(File.Exists(p))return p;}return null;}
 static void PrepareChrome(){
  if(Test||ChromePath()!=null)return;
  Status("Kiểm tra trình duyệt Google Chrome…");
  var yes=(DialogResult)Window.Invoke((Func<DialogResult>)(()=>MessageBox.Show(Window,"Các tác vụ AI cần Chrome. Cài Google Chrome bằng Windows Package Manager qua Internet? Chọn Không để dựng video bằng audio và SRT có sẵn.","Chuẩn bị Chrome",MessageBoxButtons.YesNo,MessageBoxIcon.Question)));
  if(yes!=DialogResult.Yes)return;
  var winget=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Microsoft","WindowsApps","winget.exe");
  if(File.Exists(winget)){
   try{using(var child=Process.Start(new ProcessStartInfo(winget,"install --exact --id Google.Chrome --source winget"){UseShellExecute=true})){child.WaitForExit();}}catch(System.ComponentModel.Win32Exception){}
  }
  if(ChromePath()==null)Process.Start(new ProcessStartInfo("https://www.google.com/chrome/"){UseShellExecute=true});
 }
 static string GetDownloads(){IntPtr p;Guid id=new Guid("374DE290-123F-4565-9164-39C4925E467B");if(SHGetKnownFolderPath(ref id,0,IntPtr.Zero,out p)==0){try{return Marshal.PtrToStringUni(p);}finally{Marshal.FreeCoTaskMem(p);}}return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),"Downloads");}
 [DllImport("shell32.dll")] static extern int SHGetKnownFolderPath(ref Guid id,uint flags,IntPtr token,out IntPtr path);
 void Run(){string outcome=null;try{
   using(var mutex=new Mutex(false,"Local\\DomAudioStudio.Bundle."+Target.ToLowerInvariant().GetHashCode())){
    if(!mutex.WaitOne(0))throw new Exception("Một bộ cập nhật Đom Audio khác đang chạy.");
    try{if(TestZip!=null){Extract(TestZip,Path.Combine(Logs,"validated-archive"),16*1024*1024);outcome="test_archive_validated";}else{RecoverInterrupted();outcome=Install();SyncShortcuts();PrepareChrome();}File.WriteAllText(Path.Combine(Logs,"last-result.json"),Json.Serialize(new{ok=true,outcome=outcome,build=TextValue("buildId"),target=Target,testMode=Test,at=DateTimeOffset.Now.ToString("o")}),new UTF8Encoding(false));
     if(!NoLaunch){bool alreadyOpen=false;foreach(var p in OwnedProcesses()){try{if(p.ProcessName=="DomAudioStudio"&&p.MainWindowHandle!=IntPtr.Zero)alreadyOpen=true;}finally{p.Dispose();}}if(alreadyOpen)Status("Hoàn tất. Đom Audio Studio đang mở sẵn.");else{Status("Hoàn tất. Đang mở Đom Audio Studio…");Process.Start(new ProcessStartInfo(Path.Combine(Target,"DomAudioStudio.exe")){WorkingDirectory=Target,UseShellExecute=true});}}
    }finally{mutex.ReleaseMutex();}
   }
  }catch(Exception e){ExitCode=1;try{File.AppendAllText(Path.Combine(Logs,"update.log"),e.ToString()+Environment.NewLine);File.WriteAllText(Path.Combine(Logs,"last-result.json"),Json.Serialize(new{ok=false,error=e.Message,target=Target,testMode=Test,at=DateTimeOffset.Now.ToString("o")}));}catch{}Status("Chưa hoàn tất: "+e.Message);if(!Test)Invoke((Action)(()=>MessageBox.Show(this,e.Message+"\n\nChi tiết: "+Logs,Text,MessageBoxButtons.OK,MessageBoxIcon.Error)));}
  finally{Finished=true;BeginInvoke((Action)(()=>Close()));}
 }
}
