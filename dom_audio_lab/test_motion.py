import unittest,tempfile,json,copy,zipfile,subprocess
from pathlib import Path
import numpy as np
from PIL import Image,ImageDraw
from motion import validate,Motion,value,PROTECTED,import_zip

def sample():
    return {'schema_version':'motion-1.0','name':'New arbitrary effect name','duration_sec':2,'loop':True,'nodes':[{'id':'heart','kind':'heart','x':.2,'y':.3,'width':.08,'height':.08,'color':'#FF77BB','tracks':{'x':[{'t':0,'value':.2},{'t':1,'value':.5},{'t':2,'value':.2}]}}]}

class MotionTests(unittest.TestCase):
    def setUp(self):self.temp=tempfile.TemporaryDirectory();self.folder=Path(self.temp.name)
    def tearDown(self):self.temp.cleanup()
    def build(self,v=None):
        (self.folder/'effects.json').write_text(json.dumps(v or sample()),encoding='utf8');return Motion(self.folder)
    def test_new_name_movement_and_loop(self):
        m=self.build();a=np.array(m.layer(0));b=np.array(m.layer(1));self.assertGreater(np.abs(a.astype(int)-b).sum(),10000);np.testing.assert_array_equal(a,np.array(m.layer(2)));m.close()
    def test_protected_geometry_all_frames(self):
        v=sample();v['nodes'][0].update(width=1.5,height=1.5,x=.5,y=.5)
        m=self.build(v)
        for t in [0,.3,.8,1.5,1.99]:
            a=np.array(m.layer(t))[:,:,3]
            for x1,y1,x2,y2 in PROTECTED:self.assertEqual(int(a[y1:y2+1,x1:x2+1].max()),0)
        m.close()
    def test_timing_and_easing(self):
        n={'tracks':{'x':[{'t':0,'value':0},{'t':1,'value':1,'ease':'in'}]}}
        self.assertEqual(value(n,'x',.5),.25)
        for ease in ['linear','smooth','in','out','step']:
            n['tracks']['x'][1]['ease']=ease;self.assertEqual(value(n,'x',0),0);self.assertEqual(value(n,'x',1),1)
    def test_nonloop_and_negative(self):
        v=sample();v['loop']=False;m=self.build(v)
        for t in [-1,2,3]:self.assertIsNone(m.layer(t).getbbox())
    def test_reject_malformed_not_silent(self):
        bad=[]
        for key,val in [('kind','shader'),('glow',10),('x',float('nan')),('opacity',2),('width',False)]:
            v=sample();v['nodes'][0][key]=val;bad.append(v)
        v=sample();v['nodes'][0]['tracks']['x'][1]['t']=0;bad.append(v)
        v=sample();v['nodes']*=100;bad.append(v)
        v=sample();v['nodes'][0]['tracks']['speed']=[];bad.append(v)
        for v in bad:
            with self.assertRaises(ValueError):validate(v,self.folder)
    def test_every_shape_and_image(self):
        (self.folder/'assets').mkdir();Image.new('RGBA',(64,64),(20,200,50,110)).save(self.folder/'assets/sprite.png')
        v=sample();v['nodes']=[]
        for i,kind in enumerate(['circle','rect','star','heart','polygon','line','text','image']):
            n={'id':kind,'kind':kind,'x':.5,'y':.3,'width':.1,'height':.1,'rotation':22,'blur':1,'opacity':.7,'color':'#FFCC7788'}
            if kind in ['polygon','line']:n['points']=[[0,0],[1,.5],[.2,1]]
            if kind=='text':n['text']='Đom Audio'
            if kind=='image':n['asset']='assets/sprite.png'
            v['nodes']=[n];m=self.build(v);self.assertIsNotNone(m.layer(.3).getbbox(),kind);m.close()
    def test_zip_traversal_and_atomic_invalid(self):
        self.build().close();before=(self.folder/'effects.json').read_bytes()
        archive=self.folder/'bad.zip'
        with zipfile.ZipFile(archive,'w') as z:z.writestr('effects.json',json.dumps(sample()));z.writestr('../escape.txt','bad')
        with self.assertRaises(ValueError):import_zip(archive,self.folder)
        self.assertEqual(before,(self.folder/'effects.json').read_bytes())
    def test_video_alpha_adapter_and_import(self):
        assets=self.folder/'assets';assets.mkdir();frames=self.folder/'frames';frames.mkdir()
        for i in range(12):
            im=Image.new('RGBA',(96,96));ImageDraw.Draw(im).ellipse((i*3,20,i*3+32,52),fill=(255,100,160,180));im.save(frames/f'{i:03}.png')
        subprocess.run(['ffmpeg','-v','error','-y','-framerate','12','-i',str(frames/'%03d.png'),'-c:v','qtrle','-pix_fmt','argb',str(assets/'alpha.mov')],check=True)
        v=sample();v['nodes']=[{'id':'alpha','kind':'video','asset':'assets/alpha.mov','x':.5,'y':.3,'width':.2,'height':.2}]
        m=self.build(v);a=np.array(m.layer(0));b=np.array(m.layer(.5));self.assertGreater(np.abs(a.astype(int)-b).sum(),10000);self.assertLess(a[100,100,3],255);self.assertGreater(a[:,:,3].max(),0);m.close()
        archive=self.folder/'valid.zip'
        with zipfile.ZipFile(archive,'w') as z:z.write(self.folder/'effects.json','effects.json');z.write(assets/'alpha.mov','assets/alpha.mov')
        out=self.folder/'imported';report=import_zip(archive,out);self.assertEqual(report['nodes'],1);self.assertTrue((out/'effects.json').exists())
    def test_reject_opaque_video(self):
        assets=self.folder/'assets';assets.mkdir();clip=assets/'opaque.mov'
        subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','color=red:s=64x64:d=1','-c:v','libx264',str(clip)],check=True)
        v=sample();v['nodes']=[{'id':'clip','kind':'video','asset':'assets/opaque.mov'}]
        with self.assertRaisesRegex(ValueError,'alpha'):validate(v,self.folder)

if __name__=='__main__':unittest.main(verbosity=2)
