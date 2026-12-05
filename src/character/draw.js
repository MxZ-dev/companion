// Ported from the Pip character sheet. Pure string renderers, no DOM access.
// @ts-nocheck
const DEF={name:'Pip',body:'orb',orb:'#f4f4f4',oacc:'none',face:'simple',hands:false,glow:false,hair:'bob',hairC:'#5b3a29',hood:'#a8e6cf',skin:'#ffe0cc',eyes:'round',cheeks:false,acc:'leaf',size:100};
const STATES=[
 {id:'idle',label:'Idle',when:'Floating by, nothing to do',say:n=>`Hi, I'm ${n}! I'll hang out by the edge till you need me.`,fx:'appear'},
 {id:'thinking',label:'Thinking',when:'Looking at your screen or snip',say:()=>'Hmm, let me look at that for a sec...',fx:'think'},
 {id:'talking',label:'Talking',when:'Giving an opinion',say:()=>"Honestly? This song is a whole mood. Ten out of ten, would bob again.",fx:'talk'},
 {id:'excited',label:'Excited',when:'Timer done, task finished',say:()=>'Timer done! You stayed focused for the whole 25 minutes!',fx:'party'},
 {id:'happy',label:'Happy',when:'You said something nice',say:()=>"Aww, you're sweet. Thank you!",fx:'love'},
 {id:'sleepy',label:'Sleepy',when:'Idle for 10 minutes',say:()=>'zz... press Alt + B to wake me...',fx:'sleep'},
 {id:'listening',label:'Listening',when:'After you press Alt + B',say:()=>"I'm listening. Ask me anything!",fx:'listen'},
 {id:'peeking',label:'Peeking',when:'Docked at the screen edge',say:()=>'Psst. Click me to open your tab.',fx:'dock'},
 {id:'teaching',label:'Teaching',when:'Explaining a topic or quizzing you',say:()=>"Lesson time! Let's find out why the sky is blue.",fx:'teach'}
];
/* arm poses: [upper, forearm] rotation in degrees for left and right arm; 0 = hanging down */
const POSE={idle:[[14,-8],[-14,8]],thinking:[[14,-8],[20,150]],talking:[[14,-8],[-45,-70]],excited:[[155,15],[-155,-15]],happy:[[-10,-100],[10,100]],sleepy:[[6,0],[-6,0]],listening:[[14,-8],[-140,-12]],peeking:[[150,-25],[-14,8]],teaching:[[110,10],[-14,8]]};
const HAIRS=[['bob','Bob'],['long','Long'],['buns','Buns'],['spiky','Spiky']];
const HAIRC=['#5b3a29','#2b2433','#f2c879','#ff9fc0','#b9a0f0','#8fd9c0'];
const HOODC=['#a8e6cf','#ffc8a8','#cdb8f2','#fde59a','#a9d8f5','#ffb8cf'];
const SKINS=['#ffe0cc','#f5c9a6','#d9a07a','#a8704f','#7a4e35'];
const EYES=[['round','Round'],['sparkly','Sparkly'],['dreamy','Dreamy'],['happy','Happy']];
const ACCS=[['none','None'],['leaf','Leaf clip'],['cat','Cat ears'],['bow','Bow'],['beanie','Beanie'],['headphones','Headphones'],['crown','Crown'],['glasses','Glasses']];
const PRESETS=[
 ['Mono',{body:'orb',orb:'#f4f4f4',oacc:'none',face:'simple',hands:false,glow:false,cheeks:false,eyes:'round'}],
 ['Ink',{body:'orb',orb:'#1c1c1e',oacc:'none',face:'simple',hands:false,glow:false,cheeks:false,eyes:'round'}],
 ['Orbi',{body:'orb',orb:'#8a6cf0',oacc:'antenna',face:'screen',hands:true,glow:true,cheeks:true,eyes:'round'}],
 ['Mochi',{body:'orb',orb:'#ff8fb0',oacc:'cat',face:'simple',hands:true,glow:true,cheeks:true,eyes:'sparkly'}],
 ['Pip',{body:'figure',hair:'bob',hairC:'#5b3a29',hood:'#a8e6cf',acc:'leaf',eyes:'round'}],
 ['Peach',{body:'figure',hair:'buns',hairC:'#ff9fc0',hood:'#ffc8a8',acc:'bow',eyes:'sparkly'}],
 ['Kit',{body:'figure',hair:'spiky',hairC:'#f2c879',hood:'#a9d8f5',acc:'cat',eyes:'round'}]
];
const FACES=[['simple','Simple'],['screen','Screen']];
const BODIES=[['orb','Orb'],['figure','Figure']];
const ORBC=['#f4f4f4','#1c1c1e','#8a6cf0','#3fbfa4','#ff8f6b','#4a9ee8','#ff5c8a','#2b2350'];
const OACCS=[['none','None'],['antenna','Antenna'],['halo','Halo'],['ring','Ring'],['cat','Cat ears'],['bow','Bow'],['headphones','Headphones'],['crown','Crown'],['glasses','Glasses'],['leaf','Leaf']];
/* floating hand positions [left, right] per mood, in drawing units */
const HANDS={idle:[[10,176],[190,176]],thinking:[[10,176],[150,184]],talking:[[10,176],[204,128]],excited:[[14,30],[186,30]],happy:[[84,206],[116,206]],sleepy:[[24,204],[176,204]],listening:[[10,176],[192,104]],peeking:[[-6,92],[190,176]],teaching:[[-2,116],[190,176]]};
const hx=h=>{h=h.replace('#','');return [0,2,4].map(i=>parseInt(h.slice(i,i+2),16))};
const mix=(a,b,t)=>'#'+hx(a).map((v,i)=>Math.round(v+(hx(b)[i]-v)*t).toString(16).padStart(2,'0')).join('');
const INK='#3b2f45';
const eyesSvg=(style,st,u)=>{
  const P=[80,120],Y=104;
  const arc=up=>P.map(x=>`<path d="M${x-11} ${up?Y+5:Y-2} Q${x} ${up?Y-8:Y+8} ${x+11} ${up?Y+5:Y-2}" fill="none" stroke="${INK}" stroke-width="4.5" stroke-linecap="round"/>`).join('');
  if(st==='sleepy')return arc(false);
  if((st==='excited'||st==='happy')&&style!=='sparkly')return arc(true);
  if(style==='happy')return arc(true);
  const off=st==='thinking'?'translate(3 -4)':st==='listening'?'translate(4 0)':'';
  return P.map(x=>{
    let e;
    if(style==='sparkly')e=`<ellipse cx="${x}" cy="${Y}" rx="10.5" ry="13" fill="url(#${u}e)"/><circle cx="${x-4}" cy="${Y-5}" r="4.5" fill="#fff"/><circle cx="${x+4}" cy="${Y+6}" r="2.2" fill="#fff"/><path d="M${x+5} ${Y-8} l1.3 3 3 1.3 -3 1.3 -1.3 3 -1.3 -3 -3 -1.3 3 -1.3z" fill="#fff"/>`;
    else if(style==='dreamy')e=`<ellipse cx="${x}" cy="${Y+3}" rx="9.5" ry="8.5" fill="url(#${u}e)"/><circle cx="${x-3}" cy="${Y}" r="3" fill="#fff"/><path d="M${x-12} ${Y-3} Q${x} ${Y-9} ${x+12} ${Y-3}" fill="none" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>`;
    else e=`<ellipse cx="${x}" cy="${Y}" rx="8.5" ry="11.5" fill="url(#${u}e)"/><circle cx="${x-3}" cy="${Y-5}" r="3.5" fill="#fff"/><circle cx="${x+3}" cy="${Y+5}" r="1.5" fill="#fff"/>`;
    return `<g class="eye" transform="${off}">${e}</g>`;
  }).join('');
};
const mouthSvg=st=>{
  const s=d=>`<path d="${d}" fill="none" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/>`;
  switch(st){
    case 'talking':return `<ellipse class="mt" cx="100" cy="125" rx="5.5" ry="5" fill="#7a3a52"/>`;
    case 'excited':return `<path d="M90 120 Q100 136 110 120 Z" fill="#7a3a52"/><path d="M95 128 Q100 125 105 128 Q100 133 95 128Z" fill="#ff8fa3"/>`;
    case 'happy':return s('M91 121 Q100 130 109 121');
    case 'sleepy':return `<ellipse cx="100" cy="125" rx="3" ry="3.5" fill="#7a3a52"/>`;
    case 'thinking':return s('M93 125 Q97 121 101 125 T109 124');
    case 'listening':return `<ellipse cx="100" cy="124" rx="3.5" ry="4.5" fill="#7a3a52"/>`;
    default:return s('M93 121 Q100 128 107 121');
  }
};
const backHair=(h,c,d)=>{
  const o=`stroke="${d}" stroke-width="3" stroke-linejoin="round"`;
  if(h==='long')return `<path d="M38 100 C38 6 162 6 162 100 L172 200 Q100 214 28 200Z" fill="${c}" ${o}/>`;
  if(h==='buns')return `<circle cx="50" cy="38" r="22" fill="${c}" ${o}/><circle cx="150" cy="38" r="22" fill="${c}" ${o}/><path d="M36 100 C36 6 164 6 164 100 C166 124 160 140 150 146 L50 146 C40 140 34 124 36 100Z" fill="${c}" ${o}/>`;
  if(h==='spiky')return `<path d="M54 54 L44 20 L72 38 L80 6 L98 30 L112 2 L122 32 L144 12 L144 42 L166 36 L154 62 L160 100 L40 100Z" fill="${c}" ${o}/>`;
  return `<path d="M36 100 C36 6 164 6 164 100 C166 124 160 140 150 146 L50 146 C40 140 34 124 36 100Z" fill="${c}" ${o}/>`;
};
const bangs=(h,c,d,l)=>{
  const o=`fill="${c}" stroke="${d}" stroke-width="3" stroke-linejoin="round"`;
  const shine=`<path d="M68 40 Q92 28 118 34" fill="none" stroke="${l}" stroke-width="5" stroke-linecap="round" opacity=".8"/>`;
  if(h==='spiky')return `<path d="M44 88 C38 10 162 10 156 88 L148 68 L138 82 L128 60 L116 78 L104 56 L94 78 L82 60 L72 82 L62 66 L52 84Z" ${o}/>`+shine;
  return `<path d="M44 88 C40 10 160 10 156 88 C150 76 138 64 122 60 C122 72 116 78 108 80 C106 70 98 62 86 60 C84 72 76 80 62 82 C56 84 50 86 44 88Z" ${o}/>`+shine;
};
const accBack=(a,c,d)=>a==='cat'?`<path d="M52 56 L44 6 L88 34Z" fill="${c}" stroke="${d}" stroke-width="3" stroke-linejoin="round"/><path d="M56 46 L52 20 L76 36Z" fill="#ffb3c6"/><path d="M148 56 L156 6 L112 34Z" fill="${c}" stroke="${d}" stroke-width="3" stroke-linejoin="round"/><path d="M144 46 L148 20 L124 36Z" fill="#ffb3c6"/>`:'';
const accFront=a=>({
  leaf:`<path d="M140 50 Q156 30 172 38 Q162 56 140 50Z" fill="#7cc67c" stroke="#4f9a5a" stroke-width="2.5"/><path d="M140 50 Q134 30 146 20 Q154 36 140 50Z" fill="#94d694" stroke="#4f9a5a" stroke-width="2.5"/>`,
  bow:`<path d="M148 42 Q126 22 122 44 Q126 60 148 42Z" fill="#ff7a95" stroke="#d94f72" stroke-width="2.5"/><path d="M148 42 Q170 22 174 44 Q170 60 148 42Z" fill="#ff7a95" stroke="#d94f72" stroke-width="2.5"/><circle cx="148" cy="42" r="6.5" fill="#e85a7a"/>`,
  beanie:`<path d="M38 78 C38 0 162 0 162 78Z" fill="#ff8fa3" stroke="#d94f72" stroke-width="3"/><path d="M62 30 L62 74 M81 18 L81 74 M100 14 L100 74 M119 18 L119 74 M138 30 L138 74" stroke="#ff7a95" stroke-width="4"/><rect x="32" y="68" width="136" height="20" rx="10" fill="#e85a7a"/><circle cx="100" cy="8" r="12" fill="#fff4f6" stroke="#f3c5d0" stroke-width="2.5"/>`,
  headphones:`<path d="M34 104 C34 -6 166 -6 166 104" fill="none" stroke="#5b4b6b" stroke-width="8" stroke-linecap="round"/><rect x="20" y="86" width="24" height="40" rx="10" fill="#ff8fa3" stroke="#d94f72" stroke-width="2.5"/><rect x="156" y="86" width="24" height="40" rx="10" fill="#ff8fa3" stroke="#d94f72" stroke-width="2.5"/>`,
  crown:`<path d="M76 34 L82 8 L93 24 L100 0 L107 24 L118 8 L124 34 Z" fill="#ffd166" stroke="#e0a93a" stroke-width="3" stroke-linejoin="round"/><circle cx="100" cy="24" r="3.5" fill="#ff7a95"/>`,
  glasses:`<circle cx="80" cy="104" r="16" fill="#ffffff2e" stroke="${INK}" stroke-width="3"/><circle cx="120" cy="104" r="16" fill="#ffffff2e" stroke="${INK}" stroke-width="3"/><path d="M96 101 Q100 97 104 101" fill="none" stroke="${INK}" stroke-width="3"/>`
}[a]||'');

let uid=0;
const lum=h=>{const [r,g,b]=hx(h);return (.299*r+.587*g+.114*b)/255};
const orbSvg=(c,st)=>{
  const u='o'+(++uid),deep=c.orb,light=mix(deep,'#ffffff',.8),shade=mix(deep,'#000000',.14),rim=mix(deep,'#000000',.3),gl=mix(deep,'#ffffff',.55),mid=mix(deep,'#ffffff',.4);
  const screen=c.face==='screen',ec=screen||lum(deep)<.45?'#fff':'#1c1c1e',hl=ec==='#fff'?deep:'#fff';
  let acc=c.oacc;const teach=st==='teaching';if(teach&&acc==='glasses')acc='none';
  const [HL,HR]=HANDS[st];
  const hand=([x,y],cls,extra)=>c.hands?`<g transform="translate(${x} ${y})"><g class="hf"><g class="${cls}">${extra||''}<circle r="13" fill="url(#${u}b)" stroke="${rim}" stroke-width="2"/><ellipse cx="-4" cy="-5" rx="4.5" ry="2.6" fill="#fff" opacity=".7"/></g></g></g>`:'';
  const E=screen?122:116,P=screen?[80,120]:[83,117];
  const halo=(x,rx,ry)=>screen?`<ellipse cx="${x}" cy="${E}" rx="${rx}" ry="${ry}" fill="${gl}" opacity=".35"/>`:'';
  const arc=up=>P.map(x=>{const d=`M${x-9} ${up?E+4:E-3} Q${x} ${up?E-7:E+6} ${x+9} ${up?E+4:E-3}`;return (screen?`<path d="${d}" fill="none" stroke="${gl}" stroke-width="11" stroke-linecap="round" opacity=".35"/>`:'')+`<path d="${d}" fill="none" stroke="${ec}" stroke-width="4" stroke-linecap="round"/>`}).join('');
  let eyes;
  if(st==='sleepy')eyes=arc(false);
  else if(((st==='excited'||st==='happy')&&c.eyes!=='sparkly')||c.eyes==='happy')eyes=arc(true);
  else{const off=st==='thinking'?'translate(3 -4)':st==='listening'?'translate(5 0)':'';
    eyes=P.map(x=>{let e;
      if(c.eyes==='sparkly')e=halo(x,15,17)+`<ellipse cx="${x}" cy="${E}" rx="9" ry="11.5" fill="${ec}"/><circle cx="${x-3}" cy="${E-4}" r="3.2" fill="${hl}"/><circle cx="${x+3}" cy="${E+4}" r="1.6" fill="${hl}"/>`;
      else if(c.eyes==='dreamy')e=halo(x,13,11)+`<path d="M${x-8} ${E-2} Q${x} ${E-4} ${x+8} ${E-2} Q${x+8} ${E+8} ${x} ${E+8} Q${x-8} ${E+8} ${x-8} ${E-2}Z" fill="${ec}"/>`;
      else e=halo(x,13,16)+`<ellipse cx="${x}" cy="${E}" rx="${screen?8:6.5}" ry="${screen?11:9.5}" fill="${ec}"/>`+(screen?'':`<circle cx="${x-2}" cy="${E-3.5}" r="2" fill="${hl}"/>`);
      return `<g class="eye" transform="${off}">${e}</g>`}).join('')}
  const ms=d=>`<path d="${d}" fill="none" stroke="${ec}" stroke-width="3.2" stroke-linecap="round"/>`;
  const mouth=`<g transform="translate(0 ${screen?0:-10})">`+({talking:`<ellipse class="mt" cx="100" cy="146" rx="4.5" ry="4" fill="${ec}"/>`,excited:`<path d="M92 141 Q100 152 108 141Z" fill="${ec}"/>`,happy:ms('M92 142 Q100 149 108 142'),sleepy:`<ellipse cx="100" cy="146" rx="2.3" ry="2.8" fill="${ec}"/>`,thinking:ms('M94 146 Q97.5 142 101 146 T108 145'),listening:`<ellipse cx="100" cy="145" rx="2.8" ry="3.6" fill="${ec}"/>`}[st]||ms('M95 143 Q100 147 105 143'))+'</g>';
  const ca=st==='happy'?.95:.6;
  const cheeks=!c.cheeks?'':screen?`<rect x="54" y="136" width="14" height="6" rx="3" fill="#ff8fb0" opacity="${ca}"/><rect x="132" y="136" width="14" height="6" rx="3" fill="#ff8fb0" opacity="${ca}"/>`:`<ellipse cx="66" cy="130" rx="9" ry="5" fill="#ff8fa8" opacity="${ca}"/><ellipse cx="134" cy="130" rx="9" ry="5" fill="#ff8fa8" opacity="${ca}"/>`;
  const ringBack=acc==='ring'?`<g transform="rotate(-12 100 172)"><ellipse cx="100" cy="172" rx="110" ry="20" fill="none" stroke="${rim}" stroke-width="5" opacity=".35"/></g>`:'';
  const ringFront=acc==='ring'?`<g transform="rotate(-12 100 172)"><path d="M-10 172 A110 20 0 0 0 210 172" fill="none" stroke="${rim}" stroke-width="5"/><circle cx="16" cy="185" r="6" fill="${rim}"/></g>`:'';
  const catBack=acc==='cat'?`<path d="M40 80 L34 22 L82 50Z" fill="${mid}" stroke="${rim}" stroke-width="3" stroke-linejoin="round"/><path d="M45 70 L42 36 L70 52Z" fill="#ffb3c6"/><path d="M160 80 L166 22 L118 50Z" fill="${mid}" stroke="${rim}" stroke-width="3" stroke-linejoin="round"/><path d="M155 70 L158 36 L130 52Z" fill="#ffb3c6"/>`:'';
  const gc=screen?'#ffb3c6':ec;
  const glasses=`<g fill="none" stroke="${gc}" stroke-width="2.6"><circle cx="${P[0]}" cy="${E}" r="15"/><circle cx="${P[1]}" cy="${E}" r="15"/><path d="M${P[0]+15} ${E-2} Q100 ${E-6} ${P[1]-15} ${E-2}"/></g>`;
  const front={
    antenna:`<path d="M100 44 L100 16" stroke="${rim}" stroke-width="3.5" stroke-linecap="round"/><circle cx="100" cy="12" r="6.5" fill="${rim}"/>`,
    halo:`<ellipse cx="100" cy="24" rx="40" ry="9" fill="none" stroke="#ffd166" stroke-width="5"/>`,
    bow:`<g transform="translate(2 20)">${accFront('bow')}</g>`,
    crown:`<g transform="translate(0 12)">${accFront('crown')}</g>`,
    leaf:`<g transform="translate(6 8)">${accFront('leaf')}</g>`,
    headphones:`<path d="M26 124 C26 20 174 20 174 124" fill="none" stroke="#3b3b40" stroke-width="7" stroke-linecap="round"/><rect x="10" y="100" width="26" height="46" rx="11" fill="#3b3b40"/><rect x="164" y="100" width="26" height="46" rx="11" fill="#3b3b40"/>`,
  }[acc]||'';
  const specs=(acc==='glasses'||teach)?glasses:'';
  const board=teach?`<g transform="translate(-50 34) rotate(-6)"><rect width="66" height="48" rx="5" fill="#2f2f33" stroke="#9a9aa0" stroke-width="4"/><text x="33" y="30" text-anchor="middle" font-family="Fredoka,sans-serif" font-size="14" fill="#fff">sky = ?</text></g>`:'';
  const pointer=`<path d="M-4 -6 L-30 -44" stroke="#8a8a90" stroke-width="3.5" stroke-linecap="round"/>`;
  return `<svg class="st-${st}" viewBox="-40 -20 280 300" aria-hidden="true">
<defs>
<radialGradient id="${u}b" cx="36%" cy="30%" r="78%"><stop offset="0" stop-color="${light}"/><stop offset=".55" stop-color="${deep}"/><stop offset="1" stop-color="${shade}"/></radialGradient>
<radialGradient id="${u}g"><stop offset="0" stop-color="${gl}" stop-opacity=".6"/><stop offset="1" stop-color="${gl}" stop-opacity="0"/></radialGradient>
<linearGradient id="${u}v" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2c2448"/><stop offset="1" stop-color="#120e1c"/></linearGradient>
</defs>
<ellipse cx="100" cy="262" rx="44" ry="7" fill="${INK}" opacity=".12"/>
<g class="bod">
${c.glow?`<circle cx="100" cy="120" r="116" fill="url(#${u}g)"/>`:''}
${st==='listening'?`<circle class="glow" cx="100" cy="120" r="100" fill="#fff" opacity=".45"/>`:''}
${board}${ringBack}${catBack}
<circle cx="100" cy="120" r="78" fill="url(#${u}b)" stroke="${rim}" stroke-width="2"/>
${screen?`<rect x="44" y="90" width="112" height="72" rx="36" fill="url(#${u}v)" stroke="${rim}" stroke-width="2"/><path d="M64 99 Q100 90 136 99" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".18"/>`:''}
${cheeks}${screen?eyes+mouth+specs:`<g transform="translate(100 124) scale(1.3) translate(-100 -124)">${eyes}${mouth}${specs}</g>`}
<ellipse cx="68" cy="72" rx="18" ry="9" fill="#fff" opacity="${lum(deep)>.85?.9:.55}" transform="rotate(-32 68 72)"/>
${front}${ringFront}
${hand(HL,st==='peeking'?'hw':'',teach?pointer:'')}${hand(HR,st==='talking'?'hg':'')}
${st==='thinking'?`<circle class="dot" cx="172" cy="40" r="4.5" fill="${rim}"/><circle class="dot" cx="188" cy="22" r="6.5" fill="${rim}" style="animation-delay:.25s"/><circle class="dot" cx="208" cy="0" r="9" fill="${rim}" style="animation-delay:.5s"/>`:''}
${st==='sleepy'?`<text class="zz" x="160" y="44" font-family="Fredoka,sans-serif" font-size="18" fill="${INK}">z</text><text class="zz" x="174" y="26" font-family="Fredoka,sans-serif" font-size="24" fill="${INK}" style="animation-delay:1s">z</text><text class="zz" x="192" y="6" font-family="Fredoka,sans-serif" font-size="30" fill="${INK}" style="animation-delay:2s">Z</text>`:''}
</g></svg>`;
};
const figSvg=(c,st)=>c.body==='orb'?orbSvg(c,st):personSvg(c,st);
const personSvg=(c,st)=>{
  const u='f'+(++uid);
  const hood=c.hood,hoodL=mix(hood,'#ffffff',.5),hoodD=mix(hood,'#4a3a5a',.32);
  const skin=c.skin,skinD=mix(skin,'#8a4a40',.25),skinL=mix(skin,'#ffffff',.45);
  const hair=c.hairC,hairD=mix(hair,'#1a1020',.35),hairL=mix(hair,'#ffffff',.4);
  const [PL,PR]=POSE[st];
  const arm=(x,[a1,a2],cls,extra)=>`<g transform="translate(${x} 150) rotate(${a1})"><path d="M0 0 L0 24" stroke="${hoodD}" stroke-width="19" stroke-linecap="round"/><path d="M0 0 L0 24" stroke="${hood}" stroke-width="14" stroke-linecap="round"/><g transform="translate(0 24) rotate(${a2})"><g class="${cls}">${extra||''}<path d="M0 0 L0 20" stroke="${hoodD}" stroke-width="17" stroke-linecap="round"/><path d="M0 0 L0 20" stroke="${hood}" stroke-width="12" stroke-linecap="round"/><rect x="-8" y="17" width="16" height="6" rx="3" fill="${hoodD}"/><circle cx="0" cy="30" r="8.5" fill="${skin}" stroke="${skinD}" stroke-width="2.5"/></g></g></g>`;
  const pointer=`<path d="M0 30 L0 82" stroke="#b07a4a" stroke-width="4" stroke-linecap="round"/><circle cx="0" cy="84" r="4" fill="#ff6f91"/>`;
  let acc=c.acc;
  const teach=st==='teaching';
  if(teach&&acc==='glasses')acc='none';
  const cheekA=st==='happy'?.9:.55;
  const board=teach?`<g transform="translate(-36 96) rotate(-6)"><rect width="66" height="48" rx="5" fill="#2f5d50" stroke="#c8955c" stroke-width="5"/><text x="33" y="30" text-anchor="middle" font-family="Fredoka,sans-serif" font-size="14" fill="#fff">sky = ?</text></g>`:'';
  return `<svg class="st-${st}" viewBox="-40 -20 280 300" aria-hidden="true">
<defs>
<linearGradient id="${u}h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${hoodL}"/><stop offset="1" stop-color="${hood}"/></linearGradient>
<radialGradient id="${u}s" cx="45%" cy="38%" r="70%"><stop offset="0" stop-color="${skinL}"/><stop offset="1" stop-color="${skin}"/></radialGradient>
<linearGradient id="${u}e" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${INK}"/><stop offset="1" stop-color="#7a5a9a"/></linearGradient>
</defs>
<ellipse cx="100" cy="266" rx="46" ry="7" fill="${INK}" opacity=".14"/>
<g class="bod">
${st==='listening'?`<ellipse class="glow" cx="100" cy="130" rx="118" ry="134" fill="#fff" opacity=".5"/>`:''}
${board}
<g class="hd">${backHair(c.hair,hair,hairD)}${accBack(acc,hair,hairD)}</g>
<rect x="74" y="206" width="20" height="30" rx="8" fill="#5b4b6b"/><rect x="106" y="206" width="20" height="30" rx="8" fill="#5b4b6b"/>
<path d="M68 244 Q68 230 84 230 Q98 230 98 244 Z" fill="#fff" stroke="#d9cbe0" stroke-width="2.5"/><path d="M102 244 Q102 230 116 230 Q132 230 132 244 Z" fill="#fff" stroke="#d9cbe0" stroke-width="2.5"/>
<path d="M66 142 Q100 132 134 142 Q150 152 152 198 Q152 214 136 216 L64 216 Q48 214 48 198 Q50 152 66 142Z" fill="url(#${u}h)" stroke="${hoodD}" stroke-width="3"/>
<path d="M76 186 h48 q5 0 5 5 v15 h-58 v-15 q0 -5 5 -5z" fill="${hoodD}" opacity=".35"/>
<path d="M64 140 Q100 162 136 140 Q128 154 100 156 Q72 154 64 140Z" fill="${hoodD}" opacity=".55"/>
<path d="M92 150 L90 174 M108 150 L110 174" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="90" cy="176" r="3" fill="#fff"/><circle cx="110" cy="176" r="3" fill="#fff"/>
<g class="hd">
<ellipse cx="100" cy="92" rx="56" ry="51" fill="url(#${u}s)" stroke="${skinD}" stroke-width="3"/>
${c.cheeks?`<ellipse cx="70" cy="119" rx="10" ry="6" fill="#ff8fa8" opacity="${cheekA}"/><ellipse cx="130" cy="119" rx="10" ry="6" fill="#ff8fa8" opacity="${cheekA}"/>`:''}
${eyesSvg(c.eyes,st,u)}${mouthSvg(st)}
${bangs(c.hair,hair,hairD,hairL)}
${accFront(acc)}${teach?accFront('glasses'):''}
</g>
${arm(64,PL,st==='peeking'?'wv':'',teach?pointer:'')}
${arm(136,PR,st==='talking'?'gst':'')}
${st==='thinking'?`<circle class="dot" cx="166" cy="34" r="5" fill="#fff"/><circle class="dot" cx="182" cy="16" r="7" fill="#fff" style="animation-delay:.25s"/><circle class="dot" cx="204" cy="-6" r="10" fill="#fff" style="animation-delay:.5s"/>`:''}
${st==='sleepy'?`<text class="zz" x="156" y="40" font-family="Fredoka,sans-serif" font-size="18" fill="${INK}">z</text><text class="zz" x="170" y="22" font-family="Fredoka,sans-serif" font-size="24" fill="${INK}" style="animation-delay:1s">z</text><text class="zz" x="188" y="2" font-family="Fredoka,sans-serif" font-size="30" fill="${INK}" style="animation-delay:2s">Z</text>`:''}
</g></svg>`;
};
export {DEF,STATES,POSE,PRESETS,ORBC,OACCS,FACES,BODIES,HAIRS,HAIRC,HOODC,SKINS,EYES,ACCS,figSvg,orbSvg,personSvg,mix};
