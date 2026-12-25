// The arithmetic behind the podcast transcript (js/transcript.js): MP3 frames, which stretch to listen to next, and
// which line is being spoken. No page and no network here: tested by tests/test-speech.mjs.
var KBPS={3:[0,32,40,48,56,64,80,96,112,128,160,192,224,256,320],2:[0,8,16,24,32,40,48,56,64,80,96,112,128,144,160]};
var RATE={3:[44100,48000,32000],2:[22050,24000,16000],0:[11025,12000,8000]};
// An MP3 (Layer III) frame header at byte i → {len, rate, kbps, dur}, or null
function frameAt(b,i){
  if(i+4>b.length||b[i]!==0xff||(b[i+1]&0xe0)!==0xe0)return null;
  var v=(b[i+1]>>3)&3,layer=(b[i+1]>>1)&3,k=b[i+2]>>4,r=(b[i+2]>>2)&3,pad=(b[i+2]>>1)&1;
  if(v===1||layer!==1||!k||k===15||r===3)return null;
  var kbps=KBPS[v===3?3:2][k],rate=RATE[v][r],n=v===3?1152:576;
  return{len:Math.floor(n/8*kbps*1000/rate)+pad,rate:rate,kbps:kbps,dur:n/rate};
}
// The first true frame from byte i on: two more frames must follow it, since 0xFF also occurs inside the sound
function syncFrom(b,i){
  for(;i<b.length-4;i++){
    var f=frameAt(b,i);if(!f)continue;
    var g=frameAt(b,i+f.len),h=g&&frameAt(b,i+f.len+g.len);
    if(h&&g.rate===f.rate&&h.rate===f.rate)return i;
  }
  return -1;
}
// Bytes taken by the ID3 tag at the head of the file (the cover art can be hundreds of kB)
function id3Size(b){return b.length>9&&b[0]===0x49&&b[1]===0x44&&b[2]===0x33?10+((b[6]&127)<<21|(b[7]&127)<<14|(b[8]&127)<<7|(b[9]&127)):0}
// done = [[from,to],…] already written down. → where to listen next: at the voice, or ahead of it up to `ahead` seconds; -1 = nothing to do
function nextAt(done,t,dur,ahead){
  var p=t,hit=true;
  while(hit){hit=false;for(var i=0;i<done.length;i++)if(done[i][0]<=p+.5&&done[i][1]>p+.5){p=done[i][1];hit=true}}
  return p-t>=ahead||(dur&&p>=dur-1)?-1:p;
}
// The recogniser's lines for one stretch → {segs, end}. A line cut by the end of the stretch is left out and heard again.
function readChunks(chunks,at,len,last){
  var L=(chunks||[]).map(function(c){var a=c.timestamp||[];return{a:a[0]==null?0:a[0],b:a[1]==null?len:Math.min(a[1],len),cut:a[1]==null||a[1]>len-.4,t:String(c.text||"").replace(/\s+/g," ").trim()}}).filter(function(c){return c.t&&c.a<len});
  var end=len,z=L[L.length-1];
  if(!last&&L.length>1&&z.cut&&z.a>5){L.pop();end=z.a}
  // The same words again and again are what the recogniser writes over music or silence
  L=L.filter(function(c,i){return i<2||c.t!==L[i-1].t||c.t!==L[i-2].t});
  return{segs:L.map(function(c){return{a:at+c.a,b:at+Math.max(c.b,c.a+.3),t:c.t}}),end:at+end};
}
// New lines into the sorted list; a stretch heard twice after a jump is kept once
function addSegs(all,L){
  var out=all.slice();
  L.forEach(function(s){var m=(s.a+s.b)/2;if(!out.some(function(o){return m>=o.a&&m<=o.b}))out.push(s)});
  return out.sort(function(x,y){return x.a-y.a});
}
// The line spoken at t: the last one begun, unless it ended more than 4 seconds ago
function segAt(all,t,late){
  var lo=0,hi=all.length-1,k=-1;
  while(lo<=hi){var m=(lo+hi)>>1;if(all[m].a<=t+.15){k=m;lo=m+1}else hi=m-1}
  return k>-1&&(late||t-all[k].b<4)?k:-1;
}
// Sound heard live, in tenths of a second: q = [{r: loudness, brk: the voice jumped before it}]. → how many to write down
// now, 0 = wait for more. It cuts where the speaker breathes, so that words stay whole.
function cutAt(q){
  var n=q.length,i,k=-1,sum=0;
  for(i=1;i<n;i++)if(q[i].brk)return i;
  if(n<50)return 0;
  if(n>280)n=280;
  for(i=0;i<n;i++)sum+=q[i].r;
  for(i=Math.max(35,n-50);i<n;i++)if(k<0||q[i].r<=q[k].r)k=i;
  return q[k].r<sum/n*.25||n>=130?k+1:0;
}
// Lines timed inside a live stretch → the times of the episode or video, from the position noted with each tenth
function toPos(segs,q){
  var at=function(t){var i=Math.min(q.length-1,Math.max(0,Math.floor(t*10)));return q[i].p};
  return segs.map(function(s){var a=at(s.a),b=at(s.b);return{a:a,b:Math.max(b,a+.3),t:s.t}});
}

export { addSegs, cutAt, frameAt, id3Size, nextAt, readChunks, segAt, syncFrom, toPos };
