from pathlib import Path
import numpy as np
import soundfile as sf

OUT = Path(__file__).parent
sr = 48000
duration = 12
t = np.arange(sr*duration, dtype=np.float64)/sr
mix = np.zeros((len(t),2),dtype=np.float64)

def note(freq,start,length,amp=.1,pan=0.5,soft=False):
    a=int(start*sr); b=min(len(t),int((start+length)*sr))
    if b<=a: return
    u=np.arange(b-a)/sr
    if soft:
        env=np.minimum(1,u/.18)*np.minimum(1,(length-u)/.32)
        tone=np.sin(2*np.pi*freq*u)+.22*np.sin(2*np.pi*2*freq*u)
    else:
        env=(1-np.exp(-u*85))*np.exp(-u*3.2)*np.minimum(1,(length-u)/.12)
        tone=np.sin(2*np.pi*freq*u)+.33*np.sin(2*np.pi*2*freq*u)+.1*np.sin(2*np.pi*3*freq*u)
    v=amp*env*tone
    mix[a:b,0]+=v*np.sqrt(1-pan)
    mix[a:b,1]+=v*np.sqrt(pan)

# Original short brand motif: four bright notes over a soft chord.
for freq,start,pan in [(392,.14,.2),(493.88,.45,.72),(587.33,.78,.28),(783.99,1.14,.75)]:
    note(freq,start,.72,.14,pan)
for freq in (196,246.94,293.66): note(freq,0,1.9,.035,.5,True)
note(1174.66,1.5,.42,.055,.5)

# Quiet instrumental under narration: alternating warm chords and sparse notes.
chords = [(174.61,220,261.63),(146.83,196,246.94),(130.81,164.81,196),(146.83,196,246.94)]
for k,chord in enumerate(chords):
    start=2+k*2
    for j,freq in enumerate(chord): note(freq,start,2.05,.009,.22+j*.28,True)
    note(chord[2]*2,start+.38,1.05,.011,.68)
    note(chord[1]*2,start+1.13,.75,.008,.32)

# Outro reprise quietly resolves the intro motif.
for freq,start,pan in [(587.33,10.12,.3),(493.88,10.52,.7),(392,10.94,.4)]:
    note(freq,start,.8,.09,pan)
for freq in (196,246.94,293.66): note(freq,10,1.95,.025,.5,True)

# Gentle fades prevent clicks at boundaries.
for begin,end in [(0,.08),(1.85,2.03),(9.85,10.05),(11.75,12)]:
    a=int(begin*sr);b=min(len(t),int(end*sr))
    if begin in (0,10):
        mix[a:b]*=np.linspace(0,1,b-a)[:,None]
    else:
        mix[a:b]*=np.linspace(1,0,b-a)[:,None]
mix=np.clip(mix,-.9,.9)
sf.write(OUT/'original_music_v5.wav',mix,sr,subtype='PCM_16')
