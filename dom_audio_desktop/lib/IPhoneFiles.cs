// Local WPD reader. Never writes to the phone. MediaDevices 1.10.0 (MIT).
using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Collections.Generic;
using System.Web.Script.Serialization;
using MediaDevices;
class IPhoneFiles {
 static JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength=16000000 };
 static void Emit(object value) { Console.WriteLine(json.Serialize(value)); Console.Out.Flush(); }
 static object Info(MediaDevice d) { return new { id=d.DeviceId, name=d.FriendlyName, model=d.Model, firmware=d.FirmwareVersion, serial=d.SerialNumber }; }
 static bool Video(string p) {return new[]{".mov",".mp4",".m4v",".avi"}.Contains(Path.GetExtension(p).ToLowerInvariant());}
 [STAThread] static int Main(string[] args) {
  Console.OutputEncoding=new UTF8Encoding(false);
  try {
   string mode=args.Length>0?args[0]:"scan";
   var devices=MediaDevice.GetDevices().Where(d=>d.Manufacturer.IndexOf("Apple",StringComparison.OrdinalIgnoreCase)>=0 || d.FriendlyName.IndexOf("iPhone",StringComparison.OrdinalIgnoreCase)>=0).ToArray();
   if(mode=="scan") {
    var result=new List<object>();foreach(var d in devices)using(d){try{d.Connect();result.Add(Info(d));}catch(Exception e){result.Add(new{id=d.DeviceId,name=d.FriendlyName,error=e.Message});}}
    Emit(new{type="devices",devices=result});return 0;
   }
   using(var d=devices.FirstOrDefault(x=>x.DeviceId==args[1])) {
    if(d==null)throw new Exception("Không thấy iPhone đã chọn. Cắm lại cáp và mở khóa điện thoại.");
    d.Connect();
    if(mode=="list") {
     var queue=new Queue<MediaDirectoryInfo>();queue.Enqueue(d.GetRootDirectory());int visited=0,count=0;
     while(queue.Count>0){var dir=queue.Dequeue();if(++visited>5000)throw new Exception("Quá nhiều thư mục. Hãy nhập từng đợt.");
      foreach(var f in dir.EnumerateFiles())if(Video(f.FullName)){Emit(new{type="video",path=f.FullName,name=f.Name,size=f.Length});if(++count>=10000)throw new Exception("Danh sách vượt 10000 video.");}
      foreach(var sub in dir.EnumerateDirectories())queue.Enqueue(sub);
     }Emit(new{type="done",count=count});return 0;
    }
    if(mode=="copy") {
     string source=args[2],target=args[3];if(!Video(source))throw new Exception("Chỉ nhận tệp video.");
     var info=d.GetFileInfo(source);long expected=(long)info.Length;
     using(var stream=new FileStream(target,FileMode.CreateNew,FileAccess.Write,FileShare.Read)){d.DownloadFile(source,stream);stream.Flush(true);if(expected>0&&stream.Length!=expected)throw new Exception("Chép chưa đủ dữ liệu, giữ bản gốc trên iPhone.");}
     Emit(new{type="copied",size=new FileInfo(target).Length});return 0;
    }
    throw new Exception("Thao tác không hợp lệ.");
   }
  }catch(Exception e){Emit(new{type="error",error=e.Message});return 1;}
 }
}
