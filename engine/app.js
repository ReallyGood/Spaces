'use strict';
const ENGINE_BASE = document.currentScript ? new URL('./', document.currentScript.src).href : './engine/';
/* =====================================================================
   SCHEMA v1 — flat, relational-friendly rows (1:1 with Postgres tables; json fields → jsonb).
   Every row: id, schemaVersion, createdAt, updatedAt.
     spaces      (id, name, subtitle, type, activeStructureId, sortOrder)
     structures  (id, spaceId, name, units, origin, bounds, geometry{walls,openings,rooms,outdoor,annotations}, sources[])
     scenarios   (id, spaceId, structureId, parentId, kind: current|proposal, name, notes, forkedAt)
     products    (id, name, category, kind, defaultLayer, footprint{shape,w,d}, height, symbol, color, images[], sourceUrl, notes, source{},
                  model? (JSON part-tree), mesh? {asset|url, fit, rot, source, license} — 3D look: mesh → model → symbol)
                 -- a product is the shared "model": editing it updates every instance
     items       (id, productId, label, homeSpaceId, notes, source{})   -- one physical object (an instance)
     placements  (id, scenarioId, itemId, layer: builtin|furniture, x, y, rotation, mirror, overrides{})
   ===================================================================== */
const SCHEMA_VERSION = 1;
const TABLES = ['spaces','structures','scenarios','products','items','placements'];
const LAYERS = [
  {id:'structure', name:'מבנה',        desc:'קירות, פתחים, דלתות',        lockable:false},
  {id:'builtin',   name:'צמודי קיר',    desc:'מטבח, ארונות קיר, סניטריה',   lockable:true},
  {id:'furniture', name:'ריהוט ואבזור', desc:'כל מה שאפשר להזיז',           lockable:true},
  {id:'decor',     name:'הלבשה',        desc:'כריות, צמחים, שטיחים, וילונות, תמונות, מנורות', lockable:true},
  {id:'notes',     name:'שמות חדרים',   desc:'תוויות ומידות',               lockable:false},
];
/* ---------- finish library: procedural textures, no image hosting ----------
   A finish is {tex, color?}. `tex` picks a library entry; `color` optionally replaces its base color.
   Each entry draws one square canvas that covers `span` cm of real surface; 3D repeats it in world units. */
const TEXLIB = [
  {id:'oak-natural', name:'פרקט אלון טבעי', group:'floor', kind:'plank', base:'#b98a5a', plank:[140,19], span:280},
  {id:'oak-light', name:'פרקט אלון בהיר', group:'floor', kind:'plank', base:'#cfae86', plank:[140,19], span:280},
  {id:'oak-smoked', name:'פרקט אלון מעושן', group:'floor', kind:'plank', base:'#7d5a3e', plank:[140,19], span:280},
  {id:'walnut', name:'פרקט אגוז', group:'floor', kind:'plank', base:'#5e412d', plank:[120,15], span:240},
  {id:'oak-herringbone', name:'פרקט אלון – אדרה', group:'floor', kind:'herring', base:'#bf9466', plank:[60,10], span:120},
  {id:'oak-veneer', name:'פורניר אלון (רהיטים)', group:'floor', kind:'veneer', base:'#c08f55', span:120},
  {id:'elm-reclaimed', name:'בוקיצה ממוחזרת (רהיטים)', group:'floor', kind:'elm', base:'#b48650', span:160},
  {id:'corduroy', name:'קורדרוי (ריפוד)', group:'fabric', kind:'cord', base:'#8cb1ae', span:0.9},
  {id:'voile-cream', name:'וואל שמנת עדין (וילון)', group:'fabric', kind:'voile', base:'#f1ece1', span:10},
  {id:'linen-sheer', name:'פשתן שקוף למחצה (וילון)', group:'fabric', kind:'linen', base:'#d6cdbc', span:24},
  {id:'fabric-weave', name:'אריג ריפוד (מלאנז׳)', group:'fabric', kind:'weave', base:'#c3bcb2', span:3},
  {id:'porcelain-60-light', name:'פורצלן 60×60 אפור בהיר', group:'tile', kind:'tile', base:'#d4d0c7', size:[60,60], span:240, clouds:1},
  {id:'porcelain-80-beige', name:'פורצלן 80×80 בז׳', group:'tile', kind:'tile', base:'#d9cfc0', size:[80,80], span:320},
  {id:'porcelain-120-concrete', name:'פורצלן 120×60 בטון', group:'tile', kind:'tile', base:'#a8a59f', size:[120,60], span:240, noise:.09},
  {id:'porcelain-60-graphite', name:'פורצלן 60×60 גרפיט', group:'tile', kind:'tile', base:'#4c4e51', size:[60,60], span:240, noise:.06},
  {id:'ceramic-30-white', name:'קרמיקה 30×60 לבנה', group:'tile', kind:'tile', base:'#eeeeea', size:[30,60], span:120},
  {id:'wood-look-tile', name:'קרמיקה דמוי עץ', group:'tile', kind:'plank', base:'#9b7352', plank:[120,20], span:240, joint:.35},
  {id:'marble-calacatta', name:'שיש קלקטה לבן', group:'stone', kind:'marble', base:'#efede8', vein:'#8f8a83', size:[120,60], span:240},
  {id:'marble-nero', name:'שיש נרו מרקינה (שחור)', group:'stone', kind:'marble', base:'#1e1f22', vein:'#d9d6cf', size:[120,60], span:240},
  {id:'marble-nero-gold', name:'שיש שחור עורקים זהובים', group:'stone', kind:'marble', base:'#1f2023', vein:'#c8a271', size:[60,120], span:240},
  {id:'marble-grey', name:'שיש אפור', group:'stone', kind:'marble', base:'#8c8e91', vein:'#e4e3df', size:[120,60], span:240},
  {id:'terrazzo', name:'טרצו', group:'stone', kind:'terrazzo', base:'#e6e1d9', size:[60,60], span:120},
  {id:'microcement', name:'מיקרוטופינג', group:'stone', kind:'cement', base:'#b7b1a7', span:200},
  {id:'deck', name:'דק עץ', group:'outdoor', kind:'plank', base:'#a28f78', plank:[200,14], span:200, joint:.6},
  {id:'grass', name:'דשא סינתטי', group:'outdoor', kind:'grass', base:'#4f8a35', span:100},
  {id:'paint', name:'צבע', group:'paint', kind:'paint', base:'#f0ece1', span:100},
  {id:'ceramic-60x30-white', name:'קרמיקה 60×30 לבנה מבריקה', group:'tile', kind:'tile', base:'#f3f2ee', size:[60,30], span:120},
  // bathroom wall tile: 40 wide × 25.5 high incl. grout, stack bond, glossy, light grout; spanV = non-square repeat
  {id:'ceramic-40x25-white', name:'קרמיקה 40×25 לבנה מבריקה', group:'tile', kind:'tile', base:'#f4f4f2', size:[40,25.5], span:120, spanV:76.5, grout:'#d9d7d2', rough:.15},
  {id:'dahlia-band', name:'פס דקורטיבי – דליות', group:'tile', kind:'dahlia', base:'#e7e4dc', span:60},
  {id:'wallpaper-leaf', name:'טפט עלים עדין (כביסה)', group:'paint', kind:'leaf', base:'#d9d5ca', span:60},
  {id:'wallpaper-plaster', name:'טפט אפקט טיח (גריז׳)', group:'paint', kind:'plaster', base:'#cbc4b6', span:100},
  {id:'jerusalem-stone', name:'אבן ירושלמית (חיפוי)', group:'stone', kind:'ashlar', base:'#e6dcc6', span:180},
  {id:'stucco', name:'שליכט אקרילי', group:'paint', kind:'stucco', base:'#dcd3c2', span:30},
];
const TEX_GROUPS = [['floor','פרקט'],['tile','אריחים'],['stone','אבן ושיש'],['outdoor','חוץ'],['paint','צבע']];
const texDef = id => TEXLIB.find(t=>t.id===id);
/* legacy finish shape {color, pattern:'wood'|'tile', tiles} → library */
function normFinish(f){ if(!f) return null; if (typeof f==='string') return {tex:'paint', color:f};
  if (f.tex) return f; if (f.pattern==='wood') return {tex:'oak-natural', color:f.color};
  return {tex:'porcelain-60-light', color:f.color}; }
function texRand(seed){ let s=seed>>>0||1; return ()=>((s=Math.imul(s^s>>>15,1|s),s^=s+Math.imul(s^s>>>7,61|s),((s^s>>>14)>>>0)/4294967296)) }
function shadeHex(hex,k){ const n=parseInt(hex.slice(1),16); let r=n>>16,g=n>>8&255,b=n&255; const f=v=>Math.max(0,Math.min(255,Math.round(k>0?v+(255-v)*k:v*(1+k)))); return `rgb(${f(r)},${f(g)},${f(b)})` }
const TEX_CANVAS = new Map();
// --- veneer: continuous rift-cut oak grain along u (no joints), seamless in both directions ---
function drawVeneer(g, px, base, R){
  const TAU=Math.PI*2, img=g.getImageData(0,0,px,px), a=img.data;
  const n=parseInt(base.slice(1),16), br=n>>16, bg=n>>8&255, bb=n&255;
  const mk=cells=>{ const v=Array.from({length:cells},()=>R()); return t=>{ const x=((t%px)+px)%px/px*cells, i=Math.floor(x), f=x-i, s=f*f*(3-2*f); return v[i%cells]*(1-s)+v[(i+1)%cells]*s } };
  const fine=mk(px>>1), lines=mk(px>>2), band=mk(px>>5), broad=mk(7), along=mk(10), drift=mk(5);
  const p1=R()*TAU, A1=px*.004;
  for (let y=0;y<px;y++) for (let x=0;x<px;x++){
    const u=x/px*TAU, yy=y + A1*Math.sin(u+p1) + (drift(x)-.5)*px*.012;
    const ln=lines(yy), dark = ln>.70 ? (ln-.70)*0.32 : 0;
    let k = (fine(yy)-.5)*.05 + (band(yy)-.5)*.06 + (broad(yy)-.5)*.07 - dark + (along(x+y*.3)-.5)*.03;
    const i=(y*px+x)*4, f=v=>Math.max(0,Math.min(255, k>0? v+(255-v)*k : v*(1+k)));
    a[i]=f(br); a[i+1]=f(bg); a[i+2]=f(bb); a[i+3]=255 }
  g.putImageData(img,0,0);
  for (let s=0;s<px*6;s++){ g.fillStyle=`rgba(70,40,15,${.05+R()*.10})`; g.fillRect(R()*px, R()*px, px*(.002+R()*.008), Math.max(1,px*.0009)) }
  for (let s=0;s<px*.8;s++){ g.fillStyle=`rgba(255,236,205,${.04+R()*.07})`; g.fillRect(R()*px, R()*px, px*(.004+R()*.01), Math.max(1,px*.0012)) }
}
// --- reclaimed elm: wide boards along u, cathedral grain (nested arches around a center per board), grey weathering, wire-brushed ---
function drawElm(g, px, base, R, span){
  const k=px/span, img=g.getImageData(0,0,px,px), a=img.data, n=parseInt(base.slice(1),16), br=n>>16, bg=n>>8&255, bb=n&255, grey=[156,138,114];
  const mk=cells=>{ const v=Array.from({length:cells},()=>R()); return t=>{ const x=((t%1)+1)%1*cells, i=Math.floor(x), f=x-i, s=f*f*(3-2*f); return v[i%cells]*(1-s)+v[(i+1)%cells]*s } };
  const boards=[]; let y=0; while (y<span){ let w=18+R()*10; if (span-y-w<14) w=span-y; boards.push({y0:y,y1:y+w,yc:y-w*R()*.4,xc:R()*span,L:14+R()*16,h:w*(.6+R()*.7),sp:.9+R()*.9,sh:(R()-.5)*.12,ph:R()*6.28,wob:mk(6),gr:mk(5),gr2:mk(9)}); y+=w }
  const rowB=new Array(px); for (let yy=0;yy<px;yy++){ const Y=(yy+.5)/k; rowB[yy]=boards.find(b=>Y>=b.y0&&Y<b.y1)||boards[boards.length-1] }
  for (let yy=0;yy<px;yy++){ const b=rowB[yy], Y=(yy+.5)/k, d=Y-b.yc;
    for (let x=0;x<px;x++){ const X=(x+.5)/k; let dx=X-b.xc; dx-=Math.round(dx/span)*span;
      // nested U-shaped arches opening across the board (flat-sawn cathedral), flattening into straight grain away from the center
      const f=d + b.h*(1-Math.exp(-((dx/b.L)**2))) + (b.wob(X/span)-.5)*3 + .35*Math.sin(X*.09+b.ph), q=f/b.sp, ring=Math.floor(q), t=q-ring;
      const hr=((Math.sin(ring*12.9898+b.ph*7)*43758.5453)%1+1)%1, late=t<.28?Math.sin(t/.28*Math.PI):0;
      let kk=b.sh - late*(.07+hr*.17) + (b.gr2(X/span*40+Y*.7)-.5)*.05 + (t>.4?.025+hr*.03:0);
      if (Math.min(Y-b.y0,b.y1-Y)<.18) kk-=.28;
      const gw=Math.max(0,(b.gr(X/span+Y*.013)-.55)*2.2)*.35 + Math.max(0,(b.gr2(X/span*2+Y*.02)-.7)*3)*.2;
      const i=(yy*px+x)*4, sh=v=>Math.max(0,Math.min(255, kk>0? v+(255-v)*kk : v*(1+kk)));
      const r=sh(br), g2=sh(bg), b2=sh(bb), m=Math.min(.6,gw);
      a[i]=r*(1-m)+grey[0]*m; a[i+1]=g2*(1-m)+grey[1]*m; a[i+2]=b2*(1-m)+grey[2]*m; a[i+3]=255 } }
  g.putImageData(img,0,0);
  for (let s=0;s<px*5;s++){ g.fillStyle=`rgba(60,38,18,${.05+R()*.1})`; g.fillRect(R()*px, R()*px, px*(.003+R()*.012), Math.max(1,px*.0009)) } // wire-brush scratches
  for (let s=0;s<px*.6;s++){ g.fillStyle=`rgba(255,238,210,${.04+R()*.06})`; g.fillRect(R()*px, R()*px, px*(.004+R()*.01), Math.max(1,px*.0012)) }
}
function drawFinish(f, px=1024){
  f=normFinish(f)||{tex:'paint'}; const d=texDef(f.tex)||texDef('paint'), base=f.color||d.base, key=d.id+base+px;
  if (TEX_CANVAS.has(key)) return TEX_CANVAS.get(key);
  const c=document.createElement('canvas'); c.width=c.height=px; const g=c.getContext('2d'), R=texRand([...key].reduce((a,ch)=>a*31+ch.charCodeAt(0)|0,7)), k=px/d.span;
  g.fillStyle=base; g.fillRect(0,0,px,px);
  const grain=(x,y,w,h,alpha)=>{ for(let i=0;i<h*k*0.9;i++){ g.fillStyle=`rgba(${R()<.5?'60,35,15':'255,240,220'},${alpha*R()})`; g.fillRect(x, y+R()*h, w, Math.max(1,k*0.25)) } };
  if (d.kind==='plank' || d.kind==='herring'){
    const [L,W]=d.plank, joint=(d.joint??.25)*k;
    if (d.kind==='plank'){ for(let row=0; row*W<d.span; row++){ let x=-R()*L; const y=row*W;
        while(x<d.span){ const len=L*(0.55+R()*0.45); g.fillStyle=shadeHex(base,(R()-.5)*.22); g.fillRect(x*k,y*k,len*k,W*k); grain(x*k,y*k,len*k,W*k,.10);
          g.fillStyle='rgba(40,25,12,.45)'; g.fillRect(x*k,y*k,joint,W*k); x+=len }
        g.fillStyle='rgba(40,25,12,.40)'; g.fillRect(0,y*k,px,joint) } }
    else { g.save(); for(let i=-4;i<d.span/W+4;i++) for(let j=-2;j<d.span/L*2+4;j++){ const cx=(i*W*2)*k, cy=(j*L*0.5)*k;
        [[45,0],[-45,W*1.0]].forEach(([a,off])=>{ g.save(); g.translate(cx+off*k, cy); g.rotate(a*Math.PI/180); g.fillStyle=shadeHex(base,(R()-.5)*.24); g.fillRect(0,0,L*k,W*k);
          g.strokeStyle='rgba(40,25,12,.45)'; g.lineWidth=joint; g.strokeRect(0,0,L*k,W*k); g.restore() }) } g.restore() }
  } else if (d.kind==='tile' || d.kind==='marble' || d.kind==='terrazzo'){
    // spanV: the canvas (square) maps to span × spanV cm, so rows are stretched by ky and the texture repeats every spanV vertically
    const [tw,th]=d.size, sv=d.spanV||d.span, ky=k*d.span/sv; const cols=Math.round(d.span/tw), rows=Math.round(sv/th);
    for(let i=0;i<cols;i++) for(let j=0;j<rows;j++){ const x=i*tw*k, y=j*th*ky;
      g.fillStyle=shadeHex(base,(R()-.5)*(d.kind==='tile'?.06:.03)); g.fillRect(x,y,tw*k,th*ky);
      if (d.noise) for(let n=0;n<tw*th/6;n++){ g.fillStyle=`rgba(${R()<.5?'0,0,0':'255,255,255'},${d.noise*R()})`; const s=k*(0.4+R()*1.6); g.fillRect(x+R()*tw*k,y+R()*th*k,s,s) }
      if (d.clouds){ g.save(); g.beginPath(); g.rect(x,y,tw*k,th*k); g.clip(); // soft cement-like clouds, different on each of the 16 tiles
        for(let n=0;n<11;n++){ const cx=x+R()*tw*k, cy=y+R()*th*k, r=k*(8+R()*26), light=R()<.5, a=(.035+R()*.05)*d.clouds;
          const gr=g.createRadialGradient(cx,cy,0,cx,cy,r); gr.addColorStop(0,light?`rgba(255,250,240,${a})`:`rgba(120,100,78,${a})`); gr.addColorStop(1,'rgba(0,0,0,0)');
          g.fillStyle=gr; g.beginPath(); g.ellipse(cx,cy,r,r*(0.5+R()*0.6),R()*3,0,7); g.fill() }
        g.restore() }
      if (d.kind==='terrazzo') for(let n=0;n<tw*th/9;n++){ const cols2=['#9a948b','#c9b9a3','#6f6a63','#d8cfc2','#a7744a']; g.fillStyle=cols2[n%cols2.length]; g.beginPath(); g.ellipse(x+R()*tw*k,y+R()*th*k,k*(0.3+R()*1.4),k*(0.3+R()*1.1),R()*3,0,7); g.fill() }
      if (d.kind==='marble'){ g.save(); g.beginPath(); g.rect(x,y,tw*k,th*k); g.clip();
        for(let v=0;v<7;v++){ let px0=x+R()*tw*k, py0=y-10, ang=Math.PI*(0.25+R()*0.5); g.strokeStyle=d.vein; g.globalAlpha=.18+R()*.45; g.lineWidth=k*(0.12+R()*(v<2?0.9:0.35)); g.shadowColor=d.vein; g.shadowBlur=k*(v<2?1.6:0.6);
          g.beginPath(); g.moveTo(px0,py0); for(let s=0;s<60;s++){ ang+=(R()-.5)*0.55; px0+=Math.cos(ang)*k*3; py0+=Math.sin(ang)*k*3; g.lineTo(px0,py0) } g.stroke() }
        g.restore(); g.globalAlpha=1; g.shadowBlur=0 } }
    g.fillStyle=d.grout||(d.kind==='marble'?'rgba(0,0,0,.18)':'rgba(0,0,0,.20)');
    for(let i=0;i<=cols;i++) g.fillRect(i*tw*k-k*.15,0,Math.max(1,k*.3),px);
    for(let j=0;j<=rows;j++) g.fillRect(0,j*th*ky-k*.15,px,Math.max(1,k*.3));
  } else if (d.kind==='cement'){ for(let n=0;n<160;n++){ const r=k*(8+R()*30); const gr=g.createRadialGradient(0,0,0,0,0,r); const a=.035+R()*.04, col=R()<.5?'0,0,0':'255,255,255'; gr.addColorStop(0,`rgba(${col},${a})`); gr.addColorStop(1,`rgba(${col},0)`); g.save(); g.translate(R()*px,R()*px); g.fillStyle=gr; g.fillRect(-r,-r,r*2,r*2); g.restore() } }
  else if (d.kind==='veneer'){ drawVeneer(g, px, base, R) }
  else if (d.kind==='elm'){ drawElm(g, px, base, R, d.span) }
  else if (d.kind==='voile'){ // fine cream voile: very fine even weave, a few soft slubs, almost no mottling
    for (let y=0;y<px;y+=Math.max(1,k*.05)){ g.fillStyle=`rgba(${R()<.5?'255,253,248':'120,110,92'},${.02+R()*.035})`; g.fillRect(0,y,px,Math.max(1,k*.02)) }
    for (let x=0;x<px;x+=Math.max(1,k*.05)){ g.fillStyle=`rgba(${R()<.5?'255,253,248':'120,110,92'},${.015+R()*.03})`; g.fillRect(x,0,Math.max(1,k*.02),px) }
    for (let n=0;n<px*.35;n++){ const L=k*(.5+R()*2), x=R()*px, y=R()*px; g.fillStyle=`rgba(255,252,244,${.08+R()*.1})`; g.fillRect(x,y,L,Math.max(1,k*.03)); if(x+L>px) g.fillRect(x-px,y,L,Math.max(1,k*.03)) } }
  else if (d.kind==='linen'){ // linen-look blind / curtain: fine cross threads, irregular slubs along both directions, mottled light
    for (let n=0;n<40;n++){ const x=R()*px, y=R()*px, r=k*(2+R()*6); g.fillStyle=`rgba(${R()<.5?'255,252,244':'120,108,90'},${.012+R()*.02})`; g.beginPath(); g.ellipse(x,y,r*1.6,r,0,0,7); g.fill() }
    for (let y=0;y<px;y+=Math.max(1,k*.07)){ g.fillStyle=`rgba(${R()<.5?'255,250,240':'95,84,66'},${.03+R()*.06})`; g.fillRect(0,y,px,Math.max(1,k*.03)) }
    for (let x=0;x<px;x+=Math.max(1,k*.07)){ g.fillStyle=`rgba(${R()<.5?'255,250,240':'95,84,66'},${.02+R()*.05})`; g.fillRect(x,0,Math.max(1,k*.03),px) }
    for (let n=0;n<px*2.2;n++){ const horiz=R()<.6, L=k*(.6+R()*3.5), t=Math.max(1,k*(.03+R()*.06)), x=R()*px, y=R()*px, light=R()<.55;
      g.fillStyle=light?`rgba(255,252,246,${.18+R()*.25})`:`rgba(88,76,58,${.12+R()*.2})`; if (horiz){ g.fillRect(x,y,L,t); if(x+L>px) g.fillRect(x-px,y,L,t) } else { g.fillRect(x,y,t,L); if(y+L>px) g.fillRect(x,y-px,t,L) } } }
  else if (d.kind==='weave'){ // woven upholstery: basket of over/under threads with heathered (mélange) yarns
    const n=24, c=px/n; for (let i=0;i<n;i++) for (let j=0;j<n;j++){ const over=(i+j)%2===0, v=(R()-.5)*.18+(over?.06:-.08);
      g.fillStyle=v>0?`rgba(255,255,255,${v})`:`rgba(0,0,0,${-v})`; if (over) g.fillRect(i*c+c*.1,j*c,c*.8,c); else g.fillRect(i*c,j*c+c*.1,c,c*.8) }
    for (let k=0;k<px*2;k++){ g.fillStyle=`rgba(${R()<.5?'0,0,0':'255,255,255'},${.05+R()*.08})`; g.fillRect(R()*px,R()*px,1+R()*2,1) } }
  else if (d.kind==='dahlia'){ // decor tile band: big dahlias (peach / magenta) with grey-green leaves, tileable both ways
    const flower=(cx,cy,r,c1,c2)=>{ for(const [dx,dy] of [[0,0],[px,0],[-px,0],[0,px],[0,-px]]){ const x=cx+dx,y=cy+dy;
        g.fillStyle='#b9bcb0'; for(let l=0;l<3;l++){ const a=R()*6.3; g.beginPath(); g.ellipse(x+Math.cos(a)*r*1.1,y+Math.sin(a)*r*1.1,r*.9,r*.35,a,0,7); g.fill() }
        for(let ring=0;ring<5;ring++){ const rr=r*(1-ring*.18), n=14+ring*2; for(let p=0;p<n;p++){ const a=p/n*6.283+ring*.3;
          g.fillStyle=shadeHex(ring%2?c1:c2,(R()-.5)*.25-ring*.03); g.beginPath(); g.ellipse(x+Math.cos(a)*rr*.55,y+Math.sin(a)*rr*.55,rr*.45,rr*.16,a,0,7); g.fill() } }
        g.fillStyle=shadeHex(c2,-.35); g.beginPath(); g.arc(x,y,r*.12,0,7); g.fill() } };
    flower(px*.27,0,px*.2,'#f7d3ae','#f1b98f'); flower(px*.74,px*.02,px*.22,'#de6f8f','#cf5a7d'); flower(px*.5,px*.5,px*.2,'#e47e97','#f5c39f'); flower(px*.02,px*.52,px*.17,'#d9688a','#efb0b4') }
  else if (d.kind==='leaf'){ // tone-on-tone willow-leaf sprigs on a faint woven ground (wraps)
    for (let y=0;y<px;y+=Math.max(2,Math.round(px/170))){ g.fillStyle=`rgba(${R()<.5?'255,255,255':'90,80,60'},.05)`; g.fillRect(0,y,px,1) }
    const lc=shadeHex(base,.1), sc=px/512;
    for (let n=0;n<140;n++){ const x0=R()*px, y0=R()*px, L=(20+R()*20)*sc*2.2, ang=-Math.PI/2+(R()-.5)*0.87, bend=(R()-.5)*.5, nl=6+Math.floor(R()*5), la=Array.from({length:nl+1},()=>0.6+R()*0.3);
      for (const dx of [-px,0,px]) for (const dy of [-px,0,px]){ g.save(); g.translate(x0+dx,y0+dy); g.rotate(ang);
        g.strokeStyle=lc; g.globalAlpha=.55; g.lineWidth=Math.max(1,sc*1.2); g.beginPath(); g.moveTo(0,0); g.quadraticCurveTo(L*.5,bend*L,L,0); g.stroke();
        g.fillStyle=lc; for (let i=1;i<=nl;i++){ const t=i/(nl+1), lx=L*t, ly=bend*L*2*t*(1-t), side=i%2?1:-1;
          g.save(); g.translate(lx,ly); g.rotate(side*la[i]); g.beginPath(); g.ellipse(5*sc*1.6,0,5*sc*1.6,1.5*sc*1.6,0,0,7); g.fill(); g.restore() }
        g.restore(); g.globalAlpha=1 } } }
  else if (d.kind==='plaster'){ // wallpaper with a trowelled-plaster look: very soft light/dark clouds, faint vertical dry-brush streaks, fine linen grain
    const wrap=(fn)=>{ for(const dx of [-px,0,px]) for(const dy of [-px,0,px]) fn(dx,dy) };
    for(let n=0;n<45;n++){ const cx=R()*px, cy=R()*px, r=k*(8+R()*22), light=R()<.5, a=.025+R()*.03;
      wrap((dx,dy)=>{ const gr=g.createRadialGradient(cx+dx,cy+dy,0,cx+dx,cy+dy,r); gr.addColorStop(0,light?`rgba(255,253,248,${a})`:`rgba(120,110,92,${a})`); gr.addColorStop(1,'rgba(0,0,0,0)');
        g.fillStyle=gr; g.beginPath(); g.ellipse(cx+dx,cy+dy,r*.55,r*(1.3+R()*.9),0,0,7); g.fill() }) }
    for(let n=0;n<px*.5;n++){ const x=R()*px, y=R()*px, L=k*(4+R()*20), light=R()<.6; g.fillStyle=light?`rgba(255,252,245,${.02+R()*.035})`:`rgba(110,100,84,${.015+R()*.03})`;
      const w=Math.max(1,k*(.06+R()*.15)); g.fillRect(x,y,w,L); if(y+L>px) g.fillRect(x,y-px,w,L) }
    for(let y=0;y<px;y+=2){ g.fillStyle=`rgba(255,255,255,${.006+R()*.01})`; g.fillRect(0,y,px,1) }
    for(let x=0;x<px;x+=2){ g.fillStyle=`rgba(0,0,0,${.005+R()*.009})`; g.fillRect(x,0,1,px) } }
  else if (d.kind==='ashlar'){ // dressed stone cladding: running bond, rows of 30 cm, lengths 40–80 cm, a shade per stone, fine tooling marks
    const rowH=30; for (let r=0;r*rowH<d.span;r++){ let x=-R()*60; const y=r*rowH;
      while (x<d.span){ const L=40+Math.round(R()*4)*10, x0=x;
        g.fillStyle=shadeHex(base,(R()-.5)*.12); g.fillRect(x0*k,y*k,L*k,rowH*k);
        for (let n=0;n<L*rowH/3;n++){ g.fillStyle=`rgba(${R()<.5?'90,70,40':'255,250,235'},${.04+R()*.07})`; g.fillRect((x0+R()*L)*k,(y+R()*rowH)*k,k*(.3+R()*1.2),k*(.2+R()*.5)) }
        g.fillStyle='rgba(120,105,80,.35)'; g.fillRect(x0*k,y*k,Math.max(1,k*.4),rowH*k);
        x+=L }
      g.fillStyle='rgba(120,105,80,.35)'; g.fillRect(0,y*k,px,Math.max(1,k*.4)) } }
  else if (d.kind==='stucco'){ // acrylic render (שליכט): dense fine grain, small pits and a few scraped streaks
    for (let n=0;n<px*px/5;n++){ const v=(R()-.5)*.14; g.fillStyle=v>0?`rgba(255,255,255,${v})`:`rgba(0,0,0,${-v})`; g.fillRect(R()*px,R()*px,1+R()*2.2,1+R()*2.2) }
    for (let n=0;n<px*.5;n++){ g.fillStyle=`rgba(90,74,52,${.10+R()*.18})`; const s2=1+R()*2.5; g.fillRect(R()*px,R()*px,s2,s2*(.5+R())) }
    for (let n=0;n<14;n++){ let x=R()*px, y=R()*px; g.strokeStyle=`rgba(70,58,40,${.12+R()*.15})`; g.lineWidth=1+R(); g.beginPath(); g.moveTo(x,y); for(let k=0;k<6;k++){ x+=(R()-.3)*px*.03; y+=(R()-.5)*px*.012; g.lineTo(x,y) } g.stroke() } }
  else if (d.kind==='cord'){ // fine-wale ribs along u: two ribs per tile, light crest / darker groove, a little fiber noise
    for (let y=0;y<px;y++){ const c=Math.cos(y/px*2*Math.PI*2), k=c>0?c*.10:c*.17; g.fillStyle=k>0?`rgba(255,255,255,${k})`:`rgba(0,0,0,${-k})`; g.fillRect(0,y,px,1) }
    for (let n=0;n<px*3;n++){ g.fillStyle=`rgba(${R()<.5?'0,0,0':'255,255,255'},${.03+R()*.04})`; g.fillRect(R()*px,R()*px,px*(.01+R()*.04),1) } }
  else if (d.kind==='grass'){ for(let n=0;n<px*px/14;n++){ g.fillStyle=shadeHex(base,(R()-.45)*.5); g.fillRect(R()*px,R()*px,Math.max(1,k*.15),k*(0.4+R()*0.8)) } }
  const out={canvas:c, span:d.span, spanV:d.spanV||d.span, bump:d.kind==='cord'?1.5:d.kind==='weave'?0.9:d.kind==='stucco'?0.5:d.kind==='elm'?0.4:0, rough:d.rough ?? (d.kind==='linen'||d.kind==='voile'?0.95:d.kind==='marble'?0.18:d.kind==='tile'?0.4:d.kind==='paint'?0.9:d.kind==='grass'||d.kind==='cord'||d.kind==='weave'||d.kind==='stucco'?0.95:0.6)};
  TEX_CANVAS.set(key,out); return out;
}
const THUMBS = new Map();
function finishThumb(f){ f=normFinish(f)||{tex:'paint'}; const key=f.tex+(f.color||'')+(f.rot||0); if (THUMBS.has(key)) return THUMBS.get(key);
  const src=drawFinish(f,512).canvas, t=document.createElement('canvas'); t.width=t.height=72; const d=texDef(f.tex)||texDef('paint'), g=t.getContext('2d');
  const part=Math.min(1, 120/d.span); if (f.rot){ g.translate(36,36); g.rotate(f.rot*Math.PI/180); g.translate(-36,-36) }
  g.drawImage(src,0,0,512*part,512*part,0,0,72,72); const u=t.toDataURL(); THUMBS.set(key,u); return u }
window.SpacesFinish = { drawFinish, normFinish, texDef };

const SYMBOLS = [['rect','מלבן'],['closet','ארון'],['counter','משטח'],['table','שולחן'],['chair','כיסא'],['sofa','ספה'],['bed','מיטה'],
  ['toilet','אסלה'],['wallToilet','אסלה תלויה'],['vessel','כיור מונח'],['bench','ספסל'],['sink','כיור'],['bathtub','אמבט'],['shower','מקלחון'],['washer','מכונת כביסה'],['fridge','מקרר'],['cooktop','כיריים'],['tv','טלוויזיה'],['grill','מנגל'],['light','גוף תאורה'],['plant','צמח']];

/* ---------- storage adapters: same interface for the artifact db now, REST/Neon later ---------- */
class ArtifactDbAdapter {
  constructor(db){ this.db = db }
  watch(table, onRows, onError){ return this.db.collection(table).onSnapshot(s => onRows(s.docs.map(d => d.data())), onError) }
  put(table, row){ return this.db.collection(table).doc(row.id).set(row) }
  remove(table, id){ return this.db.collection(table).doc(id).delete() }
}
class MemoryAdapter {
  constructor(bundle){ this.t = {}; this.subs = {}; for (const k of new Set([...TABLES,'views',...Object.keys(bundle?.tables||{})])) this.t[k] = new Map((bundle?.tables?.[k]||[]).map(r=>[r.id, structuredClone(r)])) }
  tab(table){ return this.t[table] ||= new Map() }
  emit(table){ const rows=[...this.tab(table).values()]; (this.subs[table]||[]).forEach(cb=>cb(rows)) }
  watch(table, cb){ (this.subs[table] ||= []).push(cb); queueMicrotask(()=>this.emit(table)); return ()=>{} }
  async put(table,row){ this.tab(table).set(row.id, structuredClone(row)); this.emit(table) }
  async remove(table,id){ this.tab(table).delete(id); this.emit(table) }
}

/* ---------- state ---------- */
const S = { repo:null, rows:Object.fromEntries([...TABLES,'views'].map(t=>[t,new Map()])), loaded:new Set(),
  sel:new Set(), drag:null, marquee:null, snapLines:[], wallRects:[], downloads:null, views:[], loadedAt:new Date().toISOString(), goAt:null };
const UI_DEFAULT = { spaceId:null, scenarioId:null, mode:'plan', sideTab:'items', query:'', snap:true, view3d:'overview', cut:true, doors:true,
  layers:{ structure:{visible:true,locked:true}, builtin:{visible:true,locked:true}, furniture:{visible:true,locked:false}, decor:{visible:true,locked:false}, notes:{visible:true,locked:false} },
  view:{ names:true, dims:true, grid:false, builtins:true, underlay:true } };
let UI = structuredClone(UI_DEFAULT);
try { const s = JSON.parse(localStorage.getItem('spaces-ui')||'null'); if (s) UI = {...UI, ...s, layers:{...UI.layers, ...s.layers}, view:{...UI.view, ...s.view}} } catch {}
// a view link (#space=…&scenario=…&mode=3d&view=walk&room=…&item=…) opens straight on a room or an item
let HASH_ITEM=null, HASH_FOCUS=false;
try { const q=new URLSearchParams((location.hash||'').slice(1)); if (q.has('mode')||q.has('item')||q.has('room')){
  if(q.get('space')) UI.spaceId=q.get('space'); if(q.get('scenario')) UI.scenarioId=q.get('scenario');
  if(['plan','design','3d'].includes(q.get('mode'))) UI.mode=q.get('mode'); if(['walk','overview'].includes(q.get('view'))) UI.view3d=q.get('view');
  if(q.get('room')) UI.roomSel=q.get('room'); HASH_ITEM=q.get('item')||null; HASH_FOCUS=true } } catch {}
const saveUI = () => { try { localStorage.setItem('spaces-ui', JSON.stringify(UI)) } catch {} };

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nowIso = () => new Date().toISOString();
const newId = p => p + '-' + (crypto.randomUUID ? crypto.randomUUID().slice(0,8) : Math.random().toString(36).slice(2,10));
const area = p => Math.abs(p.reduce((s,[x,y],i)=>{const [x2,y2]=p[(i+1)%p.length]; return s+x*y2-x2*y},0))/2/1e4;
const all = t => [...S.rows[t].values()];
const get = (t,id) => S.rows[t].get(id);
const fmtDate = iso => { try { return new Date(iso).toLocaleDateString('he-IL',{day:'numeric',month:'numeric',year:'2-digit'}) } catch { return '' } };
const isMod = e => e.metaKey || e.ctrlKey;
// a letter shortcut on any keyboard: a Latin letter counts as typed, any other script (Hebrew, Arabic, Russian…) goes by the key's position
const isLetter = (e,l) => /^[a-z]$/i.test(e.key) ? e.key.toLowerCase()===l : e.code==='Key'+l.toUpperCase();
function inPoly([x,y],poly){ let c=false; for(let i=0,j=poly.length-1;i<poly.length;j=i++){ const [xi,yi]=poly[i],[xj,yj]=poly[j]; if(((yi>y)!==(yj>y)) && x<(xj-xi)*(y-yi)/(yj-yi)+xi) c=!c } return c }

function toast(msg, action){
  const d=document.createElement('div'); d.className='toast'; d.innerHTML=`<span>${esc(msg)}</span>`;
  if (action){ const b=document.createElement('button'); b.textContent=action.label; b.onclick=()=>{action.run(); d.remove()}; d.appendChild(b) }
  $('#toasts').appendChild(d); setTimeout(()=>d.remove(), action?6000:2800);
}
/* every change goes through write/del; inside tx() they are recorded with before/after snapshots for undo/redo */
let REC=null; const H={undo:[],redo:[]};
const snap=v=>v?structuredClone(v):null;
// local rows are updated right away (the store's snapshot follows), so several dependent writes in one action see each other
const localPut=(table,row)=>{ const m=new Map(S.rows[table]); m.set(row.id,row); S.rows[table]=m };
const localDel=(table,id)=>{ const m=new Map(S.rows[table]); m.delete(id); S.rows[table]=m };
async function write(table,row){ if(REC) REC.push({table,id:row.id,before:snap(get(table,row.id)),after:snap(row)});
  localPut(table,row); try { await S.repo.put(table,row) } catch(e){ toast('השמירה נכשלה. נסה שוב.'); throw e } }
async function del(table,id){ if(REC) REC.push({table,id,before:snap(get(table,id)),after:null});
  localDel(table,id); try { await S.repo.remove(table,id) } catch(e){ toast('המחיקה נכשלה. נסה שוב.'); throw e } }
/* two-click confirm for destructive actions: the first click arms the button for 4 s, the second runs it */
const armed = key => S.armed?.key===key && performance.now()-S.armed.t<6000;
function confirmClick(key, run, btn, armedText){ if (armed(key)){ S.armed=null; run(); return }
  S.armed={key,t:performance.now()}; if (btn){ btn.classList.add('armed'); if (armedText) btn.textContent=armedText }
  setTimeout(()=>{ if (S.armed?.key===key && !armed(key)){ S.armed=null; render() } }, 6100) }
async function tx(label, fn){
  if (REC) return fn();
  REC=[]; let ch;
  try { return await fn() } finally { ch=REC; REC=null;
    if (ch.length){ H.undo.push({label,ch}); if(H.undo.length>200) H.undo.shift(); H.redo=[] } } }
async function applyHistory(entry, dir){
  const list = dir==='undo' ? [...entry.ch].reverse() : entry.ch;
  for (const c of list){ const target = dir==='undo' ? c.before : c.after;
    try { if (target){ localPut(c.table,target); await S.repo.put(c.table, target) } else { localDel(c.table,c.id); await S.repo.remove(c.table, c.id) } } catch { toast('השחזור נכשל באמצע. נסה שוב.'); return false } }
  return true }
async function undo(){ const e=H.undo.pop(); if(!e){ toast('אין מה לבטל'); return }
  if (await applyHistory(e,'undo')){ H.redo.push(e); fixAfterHistory(e,'undo'); toast(`בוטל: ${e.label}`) } }
async function redo(){ const e=H.redo.pop(); if(!e){ toast('אין מה לשחזר'); return }
  if (await applyHistory(e,'redo')){ H.undo.push(e); fixAfterHistory(e,'redo'); toast(`שוחזר: ${e.label}`) } }
function fixAfterHistory(e,dir){ // keep the view on something that exists, and select what changed
  const pls=e.ch.filter(c=>c.table==='placements').map(c=>dir==='undo'?c.before:c.after).filter(Boolean);
  const sc=e.ch.find(c=>c.table==='scenarios'); if (sc){ const r=dir==='undo'?sc.before:sc.after; UI.scenarioId = r ? r.id : (sc.before||sc.after).parentId }
  if (pls.length){ const eff=current().byId; S.sel=new Set(pls.map(p=>p.of||p.id).filter(id=>eff.has(id))) } render() }

/* ---------- icons ---------- */
const I = {
  eye:'<svg viewBox="0 0 16 16"><path d="M1 8s2.6-5 7-5 7 5 7 5-2.6 5-7 5-7-5-7-5z"/><circle cx="8" cy="8" r="2"/></svg>',
  eyeOff:'<svg viewBox="0 0 16 16"><path d="M1 8s2.6-5 7-5 7 5 7 5-2.6 5-7 5-7-5-7-5z"/><path d="M2 14L14 2"/></svg>',
  lock:'<svg viewBox="0 0 16 16"><rect x="3" y="7" width="10" height="7" rx="1.5"/><path d="M5 7V5a3 3 0 0 1 6 0v2"/></svg>',
  unlock:'<svg viewBox="0 0 16 16"><rect x="3" y="7" width="10" height="7" rx="1.5"/><path d="M5 7V5a3 3 0 0 1 5.8-1"/></svg>',
  fork:'<svg viewBox="0 0 16 16"><circle cx="4" cy="3" r="1.6"/><circle cx="4" cy="13" r="1.6"/><circle cx="12" cy="5" r="1.6"/><path d="M4 4.6v6.8M12 6.6c0 3-8 2-8 4.8"/></svg>',
  edit:'<svg viewBox="0 0 16 16"><path d="M10.5 2.5l3 3L6 13H3v-3z"/></svg>',
  trash:'<svg viewBox="0 0 16 16"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/></svg>',
  home:'<svg viewBox="0 0 16 16"><path d="M2.5 7.5L8 3l5.5 4.5V13h-11z"/></svg>',
  office:'<svg viewBox="0 0 16 16"><rect x="3" y="2.5" width="10" height="11" rx="1"/><path d="M6 5.5h1M9 5.5h1M6 8h1M9 8h1M7 13.5v-2h2v2"/></svg>',
  plus:'<svg viewBox="0 0 16 16"><path d="M8 3v10M3 8h10"/></svg>',
  dl:'<svg viewBox="0 0 16 16"><path d="M8 2.5v8M4.5 7L8 10.5 11.5 7M3 13.5h10"/></svg>',
  search:'<svg viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/></svg>',
  magnet:'<svg viewBox="0 0 16 16"><path d="M3.5 2.5v5a4.5 4.5 0 0 0 9 0v-5"/><path d="M3.5 5h3M9.5 5h3M6.5 2.5v5a1.5 1.5 0 0 0 3 0v-5"/></svg>',
  comp:'<svg viewBox="0 0 16 16"><path d="M8 1.8l2.6 2.6L8 7 5.4 4.4zM8 9l2.6 2.6L8 14.2l-2.6-2.6zM4.4 5.4L7 8l-2.6 2.6L1.8 8zM11.6 5.4L14.2 8l-2.6 2.6L9 8z"/></svg>',
  // alignment (physical directions, so they read the same in RTL)
  aL:'<svg viewBox="0 0 16 16"><path d="M2.5 2v12"/><rect x="4.5" y="4" width="8" height="3" rx=".5"/><rect x="4.5" y="9" width="5" height="3" rx=".5"/></svg>',
  aCx:'<svg viewBox="0 0 16 16"><path d="M8 2v12"/><rect x="3.5" y="4" width="9" height="3" rx=".5"/><rect x="5" y="9" width="6" height="3" rx=".5"/></svg>',
  aR:'<svg viewBox="0 0 16 16"><path d="M13.5 2v12"/><rect x="3.5" y="4" width="8" height="3" rx=".5"/><rect x="6.5" y="9" width="5" height="3" rx=".5"/></svg>',
  aT:'<svg viewBox="0 0 16 16"><path d="M2 2.5h12"/><rect x="4" y="4.5" width="3" height="8" rx=".5"/><rect x="9" y="4.5" width="3" height="5" rx=".5"/></svg>',
  aCy:'<svg viewBox="0 0 16 16"><path d="M2 8h12"/><rect x="4" y="3.5" width="3" height="9" rx=".5"/><rect x="9" y="5" width="3" height="6" rx=".5"/></svg>',
  aB:'<svg viewBox="0 0 16 16"><path d="M2 13.5h12"/><rect x="4" y="3.5" width="3" height="8" rx=".5"/><rect x="9" y="6.5" width="3" height="5" rx=".5"/></svg>',
};

/* ---------- derived ---------- */
/* ---------- the store (מחסן) ----------
   A virtual room per home, open from design and 3D: every item of the home that has no placement in the current scenario,
   laid out side by side on a plain floor to inspect and edit. Nothing here is a placement row; positions you drag to are
   remembered per viewer (UI.whPos). "שיבוץ" writes a real placement into a room of the home. */
const inStore = () => !!UI.store && UI.mode!=='plan';
const STORE_FLOOR = {tex:'microcement', color:'#d8d3ca'};
/* the store's ceiling lights (patch 2026-10-14): fluorescent battens laid out over the floor, always on, scene-only (not items, not pickable) */
const FLUO={id:'pr-store-fluorescent',updatedAt:'v1',name:'פלורוסנט',category:'lighting',symbol:'light',footprint:{shape:'rect',w:120,d:8},height:6,noPick:true,
  light:{on:true,always:true,at:[[-35,0,0],[35,0,0]],color:'#f1f6ff',distance:6,intensity:14,spot:160,penumbra:0.75},
  model:{v:1,size:[120,8,6],materials:{body:{color:'#f2f4f6',roughness:.45},tube:{color:'#f4f8ff',glow:'#eef4ff',glowI:1.7,roughness:.3},cap:{color:'#d9dcdf',roughness:.5}},
    parts:[{box:[0,0,2.4,120,8,3.6],m:'body',r:.8},{box:[0,0,.2,114,4.6,2.4],m:'tube',r:1.1},{box:[-58,0,.2,2.4,5.4,2.8],m:'cap'},{box:[58,0,.2,2.4,5.4,2.8],m:'cap'}]}};
function storeLights(c){ const b=c.structure.bounds, room=c.structure.geometry.rooms[0], ch=room?.ceilingHeight||300;
  const rows=2, perRow=Math.max(1,Math.min(3,Math.round(b.w/250))), out=[];
  for (let r=0;r<rows;r++) for (let i=0;i<perRow;i++) out.push({id:`wh-fluo-${r}-${i}`, x:b.x+(i+.5)*b.w/perRow, y:b.y+(r+.5)*b.h/rows, rotation:0, elev:ch-6, layer:'builtin', product:FLUO, footprint:FLUO.footprint, locked:true});
  return out }
function storeCtx(h){
  const placed=new Set(h.placements.map(p=>p.itemId)), pos=UI.whPos||{};
  const list=all('items').filter(it=>it.homeSpaceId===h.space.id && !placed.has(it.id)).map(it=>({it,pr:get('products',it.productId)})).filter(x=>x.pr)
    .sort((a,b)=>(a.pr.category||'').localeCompare(b.pr.category||'')||((b.pr.footprint?.w||0)-(a.pr.footprint?.w||0)));
  const ROW=900, GAP=45, eff=new Map(); let x=0, y=0, rowD=0;
  for (const {it,pr} of list){ const fp=pr.footprint||{w:40,d:40}, sv=pos[it.id]; let px, py;
    if (!sv){ if (x>0 && x+fp.w>ROW){ x=0; y+=rowD+GAP*1.6; rowD=0 } px=x+fp.w/2; py=y+fp.d/2; x+=fp.w+GAP; rowD=Math.max(rowD,fp.d) }
    const r={id:'wh-'+it.id, scenarioId:h.scen.id, itemId:it.id, layer:defaultLayer(pr), x:sv?.x??px, y:sv?.y??py, rotation:sv?.rotation||0, elev:sv?.elev??null, ...(sv?.variant?{variant:sv.variant}:{}), ...(sv?.drop!=null?{drop:sv.drop}:{}), mirror:false, overrides:{}, _virtual:true};
    eff.set(r.id,{r,own:true,ovr:false,conf:null}) }
  const byId=worldOf(eff, S.drag?.items), placements=[...byId.values()];
  let x0=-120, y0=-120, x1=ROW+120, y1=Math.max(400,y+rowD+160);
  for (const p of placements){ const b=aabb(p,resolve(p).product); x0=Math.min(x0,b.x0-120); y0=Math.min(y0,b.y0-120); x1=Math.max(x1,b.x1+120); y1=Math.max(y1,b.y1+120) }
  [x0,y0,x1,y1]=[x0,y0,x1,y1].map(v=>Math.round(v/50)*50);
  const poly=[[x0,y0],[x1,y0],[x1,y1],[x0,y1]];
  const structure={id:'st-store-'+h.space.id, updatedAt:`${x0},${y0},${x1},${y1}`, spaceId:h.space.id, units:'cm', bounds:{x:x0,y:y0,w:x1-x0,h:y1-y0},
    geometry:{rooms:[{id:'store', name:'מחסן', type:'storage', polygon:poly, labelAt:[(x0+x1)/2, y0+60], ceilingHeight:300, compactLabel:true}], walls:[], openings:[], outdoor:[], annotations:{}}};
  return {...h, structure, home:h.structure, placements, byId, kids:new Map(), fin:{store:{floor:STORE_FLOOR}}, wallFin:{}, store:true} }
function current(){ const h=homeCtx(); return inStore() && h.scen && h.structure ? storeCtx(h) : h }
function homeCtx(scOverride){
  const spaces = all('spaces').sort((a,b)=>(a.sortOrder??0)-(b.sortOrder??0));
  const space = get('spaces', UI.spaceId) || spaces[0];
  if (!space) return {spaces};
  const scens = all('scenarios').filter(s=>s.spaceId===space.id);
  // scOverride: another scenario of the same space (compare panes); it never changes the UI's own selection
  const scen = (scOverride && scens.find(s=>s.id===scOverride)) || scens.find(s=>s.id===UI.scenarioId) || scens.find(s=>s.kind==='current') || scens[0];
  const structure = get('structures', scen?.structureId || space.activeStructureId);
  if (!scOverride){ UI.spaceId = space.id; UI.scenarioId = scen?.id || null }
  const byId = scen ? worldOf(effRows(scen.id), scOverride?null:S.drag?.items) : new Map(), placements=[...byId.values()];
  const kids = new Map(); for (const p of placements) if (p.parentId && byId.has(p.parentId) && !p._orphan) (kids.get(p.parentId)||kids.set(p.parentId,[]).get(p.parentId)).push(p.id);
  const fin = scen ? effScenFin(scen,'finishes') : {}, wallFin = scen ? effScenFin(scen,'wallFinishes') : {};
  return {spaces, space, scens, scen, structure, placements, byId, kids, fin, wallFin};
}
/* ---------- placement resolver ----------
   Delta branches: a child scenario stores only what differs from its parent. Its placement rows are new rows (no `of`),
   overrides ({of, base, …full row}) or tombstones ({of, base, deleted:true}). An override is presented under its `of`,
   so effective ids stay stable down the branch chain (selection, undo and parentId references use them).
   Attach: a placement with `parentId` keeps x / y / rotation local to its host (host's own axes, local +y = host front);
   `elev` stays absolute. The world transform is resolved here; nothing else needs to know. */
function rowsByScen(){ if (S.byScen?.src===S.rows.placements) return S.byScen.m;
  const m=new Map(); for (const r of S.rows.placements.values()) (m.get(r.scenarioId)||m.set(r.scenarioId,[]).get(r.scenarioId)).push(r);
  S.byScen={src:S.rows.placements,m}; return m }
function effRows(scId, depth=0){ const sc=get('scenarios',scId); if(!sc) return new Map();
  const base = sc.parentId && depth<8 ? new Map([...effRows(sc.parentId,depth+1)].map(([k,v])=>[k,{r:v.r,own:false,ovr:false,conf:null}])) : new Map();
  for (const r of rowsByScen().get(scId)||[]){
    if (r.of){ const pe=base.get(r.of);
      if (r.deleted){ base.delete(r.of); continue }
      const conf = !pe ? (r.orphanOk?null:'deleted') : (r.base && pe.r.updatedAt>r.base ? 'changed' : null);
      base.set(r.of,{r,own:true,ovr:true,conf,parentAt:pe?.r.updatedAt}) }
    else base.set(r.id,{r,own:true,ovr:false,conf:null}) }
  return base }
const deg=a=>a*Math.PI/180, r1=v=>Math.round(v*10)/10, norm360=a=>((a%360)+360)%360;
function compose(H, l){ const t=deg(H.rotation||0), lx=H.mirror?-l.x:l.x;
  return { x:H.x+lx*Math.cos(t)-l.y*Math.sin(t), y:H.y+lx*Math.sin(t)+l.y*Math.cos(t), rotation:norm360((H.rotation||0)+(H.mirror?-1:1)*(l.rotation||0)) } }
function toLocal(H, x, y, rot){ const t=deg(H.rotation||0), dx=x-H.x, dy=y-H.y; let lx=dx*Math.cos(t)+dy*Math.sin(t); const ly=-dx*Math.sin(t)+dy*Math.cos(t);
  if (H.mirror) lx=-lx; return { x:r1(lx), y:r1(ly), rotation:norm360((H.mirror?-1:1)*((rot||0)-(H.rotation||0))) } }
function hostVariantId(H){ const it=get('items',H.itemId), pr=it&&get('products',it.productId); return variantOf(pr,H)?.id || null }
function worldOf(eff, drag){ const out=new Map(), busy=new Set();
  const w=id=>{ if (out.has(id)) return out.get(id); const e=eff.get(id); if(!e) return null; const r=e.r;
    let g={x:r.x,y:r.y,rotation:r.rotation||0}, depth=0, orphan=false, hv=null;
    if (r.parentId){ let H=null; if (!busy.has(id) && eff.has(r.parentId)){ busy.add(id); H=w(r.parentId); busy.delete(id) }
      if (H && H._depth<4){ let l=r; // a child laid out per host variant (chairs around an extendable table) takes that variant's local spot
        if (r.byHostVariant){ hv=hostVariantId(H); const e=hv&&r.byHostVariant[hv]; if (e) l={...r, x:e.x, y:e.y, rotation:e.rotation ?? r.rotation} }
        g=compose(H,l); depth=H._depth+1 } else orphan=true }
    const d=drag?.get(id); if (d){ g.x=d.x; g.y=d.y }
    const p={...r, id, x:g.x, y:g.y, rotation:g.rotation, _r:r, _own:e.own, _ovr:e.ovr, _conf:e.conf, _parentAt:e.parentAt, _depth:depth, _orphan:orphan, _hv:hv};
    out.set(id,p); return p };
  for (const id of eff.keys()) w(id); return out }
function effScenFin(sc, field, depth=0){ const P=sc.parentId&&depth<8?get('scenarios',sc.parentId):null;
  const base = P ? effScenFin(P,field,depth+1) : {};
  for (const [k,v] of Object.entries(sc[field]||{})){ if (v===null) delete base[k]; else base[k]=v } return base }
const descendants=(c,id,seen=new Set())=>{ const out=[]; for (const k of c.kids.get(id)||[]){ if(seen.has(k)) continue; seen.add(k); out.push(k,...descendants(c,k,seen)) } return out };
function rootOf(c,id){ let p=c.byId.get(id), n=0; while (p?.parentId && c.byId.has(p.parentId) && !p._orphan && n++<6) p=c.byId.get(p.parentId); return p?.id||id }
// drop descendants whose ancestor is also in the list: moving the host moves them, never apply a delta twice
function topLevel(c, list){ const ids=new Set(list.map(p=>p.id));
  return list.filter(p=>{ let q=p, n=0; while (q.parentId && !q._orphan && n++<6){ if (ids.has(q.parentId)) return false; q=c.byId.get(q.parentId); if(!q) break } return true }) }
const ROW_META=['id','scenarioId','of','base','deleted','orphanOk','createdAt','updatedAt'];
const cleanRow=r=>{ const o={}; for (const [k,v] of Object.entries(r)) if (!k.startsWith('_')) o[k]=v; if (o.parentId==null) delete o.parentId; return o };
const rowFields=r=>{ const o=cleanRow(r); for (const k of ROW_META) delete o[k]; return o };
/* write the stored form of an effective placement in scenario scId: edits its own row, or creates an override of an inherited one */
async function putEff(scId, effId, fields){ const e=effRows(scId).get(effId), t=nowIso();
  if (!e){ await write('placements',cleanRow({schemaVersion:SCHEMA_VERSION,...fields,id:effId,scenarioId:scId,createdAt:t,updatedAt:t})); return }
  const row = e.own ? {...e.r, ...fields, updatedAt:t}
    : {...rowFields(e.r), ...fields, id:newId('pl'), scenarioId:scId, of:effId, base:e.r.updatedAt, createdAt:t, updatedAt:t};
  await write('placements', cleanRow(row)) }
async function removeEff(scId, effId){ const e=effRows(scId).get(effId), t=nowIso(); if(!e) return;
  if (e.own && !e.ovr){ await del('placements',e.r.id); return }
  const tomb={id:e.own?e.r.id:newId('pl'), schemaVersion:SCHEMA_VERSION, scenarioId:scId, of:effId, base:e.own?e.r.base:e.r.updatedAt, deleted:true, itemId:e.r.itemId, createdAt:e.own?e.r.createdAt:t, updatedAt:t};
  const P=get('scenarios',scId)?.parentId; if (!P || !effRows(P).has(effId)){ await del('placements',tomb.id); return } // nothing left to hide
  await write('placements',tomb) }
/* edit an effective placement; x / y / rotation in the patch are world values, converted to local when it is attached */
async function savePl(p, patch, scId=UI.scenarioId){
  if (p._virtual){ const o={x:p.x,y:p.y,rotation:p.rotation||0,elev:p.elev??null,variant:p.variant}; o.drop=p.drop; for (const k of ['x','y','rotation','elev','variant','drop']) if (k in patch) o[k]=patch[k];
    UI.whPos={...(UI.whPos||{}), [p.itemId]:{x:r1(o.x), y:r1(o.y), rotation:norm360(o.rotation), elev:o.elev, ...(o.variant?{variant:o.variant}:{}), ...(o.drop!=null?{drop:o.drop}:{})}}; saveUI(); render(); return }
  const c=current(), f={...patch};
  const parentId = 'parentId' in patch ? patch.parentId : (p._orphan ? null : p.parentId);
  if (['x','y','rotation','parentId'].some(k=>k in patch) || p._orphan){
    const x=patch.x??p.x, y=patch.y??p.y, rot=patch.rotation??p.rotation??0, H=parentId&&c.byId.get(parentId);
    if (H){ const l=toLocal(H,x,y,rot), bv=p._r?.byHostVariant, hv=H.id===p.parentId && bv ? hostVariantId(H) : null;
      if (hv && bv[hv]){ f.byHostVariant={...bv, [hv]:{x:l.x, y:l.y, rotation:l.rotation}}; // keep the per-variant layout; the root mirrors the default variant
        const pr=get('products',get('items',H.itemId)?.productId); if (hv===(pr?.defaultVariant ?? pr?.variants?.[0]?.id)) Object.assign(f,l); else { delete f.x; delete f.y; delete f.rotation } f.parentId=parentId }
      else Object.assign(f, l, {parentId}, H.id!==p.parentId&&bv?{byHostVariant:null}:{}) }
    else Object.assign(f, {x:r1(x), y:r1(y), rotation:norm360(rot), parentId:null}, p._r?.byHostVariant?{byHostVariant:null}:{}) }
  await putEff(scId, p.id, f) }
/* product variants: the same object in different physical states (table closed / open). A placement picks one with `variant`;
   otherwise product.defaultVariant, then the first. Keys present in the variant override the product's. */
const VAR_KEYS=['footprint','height','model','mesh','light'], VCACHE=new Map();
function variantOf(product, pl){ const vs=product?.variants; if(!vs?.length) return null; const id=pl?.variant ?? product.defaultVariant; return vs.find(v=>v.id===id) || vs[0] }
function effProduct(product, v){ if(!v) return product; const key=product.id+'|'+v.id+'|'+product.updatedAt; let e=VCACHE.get(key);
  if(!e){ e={...product}; for (const k of VAR_KEYS) if (k in v) e[k]=v[k]; e._variant=v.id; if (VCACHE.size>400) VCACHE.clear(); VCACHE.set(key,e) } return e }
// an edit made while a variant shows goes into that variant (and the root too when it is the default variant, which the root mirrors)
function productPatch(raw, v, patch){ const out={...raw,...patch,updatedAt:nowIso()}; if(!v) return out;
  const isDef=v.id===(raw.defaultVariant ?? raw.variants[0].id), vp={};
  for (const k of VAR_KEYS) if (k in patch && k in v) vp[k]=patch[k];
  if (Object.keys(vp).length){ out.variants=raw.variants.map(x=>x.id===v.id?{...x,...vp}:x); if(!isDef) for (const k in vp) out[k]=raw[k] }
  return out }
/* roller blinds: product.roller = {fabric:{tex,color,opacity}, tube, bar, chain:'left'|'right', chainLen, drop}; the model is generated
   from the placement's `drop` (0 = rolled up, 1 = fully down). footprint.w = blind width, height = top of the tube to the fully-down bottom. */
const dropOf = (pl, p) => Math.max(0, Math.min(1, pl?.drop ?? (p?.roller||p?.curtain)?.drop ?? 1));
const isBlind = p => !!(p?.roller || p?.curtain);
/* curtains: product.curtain = {fabric:{tex,color,opacity}, split:'center'|'left'|'right', stack (cm per side when open), fullness, pitch (cm per wave)};
   `drop` on the placement = how closed (0 = drawn open to the side(s), 1 = closed). Ripple-fold panels hang from a ceiling track. */
function curtainModel(p, t){ const C=p.curtain||{}, w=p.footprint?.w||200, d=p.footprint?.d||12, H=p.height||260, split=C.split||'center', sides=split==='center'?2:1;
  const span=w/sides, stack=C.stack ?? Math.max(18, span*.16), s=stack+t*(span-stack), full=C.fullness||1.8, pitch=C.pitch||11, n=Math.max(2,Math.round(span/pitch));
  const lam=s/n, ratio=Math.max(1.0001, span*full/s), a=Math.min(lam*.9, (lam/Math.PI)*Math.sqrt((ratio*ratio-1)/2)), th=.35, top=H-4, parts=[{box:[0,0,H-3,w,4,3],m:'track'}];
  const panel=(x0,dir)=>{ const f=[], b=[]; const m=n*10; for (let i=0;i<=m;i++){ const x=x0+dir*i/m*s, y=a*Math.sin(Math.PI*2*n*i/m); f.push([+x.toFixed(2),+(y+th/2).toFixed(2)]); b.push([+x.toFixed(2),+(y-th/2).toFixed(2)]) }
    return {extrude:{at:[0,0,1],plane:'xy',pts:[...f,...b.reverse()],depth:top-1},m:'fabric'} };
  const TB=C.tieback, f=1-t; // tieback (patch 2026-10-13): open = pulled aside and gathered by a band, the inner edge a diagonal from the top to the band
  const tied=(E,dir)=>{ // E = the panel's wall-side end, dir = toward its closed inner edge
    const F=split==='center'?0:-E, sp=Math.abs(F-E), gX=E+dir*6, h=TB.h??100, bw=Math.min(16,Math.max(10,sp*.06)), xi=F-dir*(1+f*Math.min(stack,sp*.15));
    const xs0=E+dir*1, n2=Math.max(8,Math.round(Math.abs(xi-xs0)/pitch)), out=[];
    for (let i=0;i<n2;i++){ const u=(i+.5)/n2, xt=xs0+(xi-xs0)*u, xb=gX-dir*bw/2+dir*bw*u*.999, zt=top, zb=h+(TB.w??9)/2, dx=xt-xb, dz=zt-zb, L=Math.hypot(dx,dz);
      const ang=Math.atan2(-dx,dz)*180/Math.PI, wr=Math.abs(xi-xs0)/n2*1.15;
      out.push({box:[+((xt+xb)/2).toFixed(2),(i%2?1.4:-1.4),+((zt+zb)/2-L/2).toFixed(2),+wr.toFixed(2),.3,+L.toFixed(2)],rot:[0,0,+ang.toFixed(2)],m:'fabric'}) }
    // the inner edge band along the diagonal
    { const dx=xi-(gX-dir*bw/2), dz=top-(h+(TB.w??9)/2), L=Math.hypot(dx,dz), ang=Math.atan2(-dx,dz)*180/Math.PI;
      out.push({box:[+((xi+gX-dir*bw/2)/2).toFixed(2),2,+((top+h+(TB.w??9)/2)/2-L/2).toFixed(2),(C.edgeBand?.inner||5),.35,+L.toFixed(2)],rot:[0,0,+ang.toFixed(2)],m:'band'}) }
    // below the tieback: a narrow bundle to the floor, flaring a little at the hem
    { const m2=60, nb=5, a2=3.2, fpts=[], bpts=[]; for (let i=0;i<=m2;i++){ const x=gX-dir*bw/2+dir*bw*i/m2, y=a2*Math.sin(Math.PI*2*nb*i/m2); fpts.push([+x.toFixed(2),+(y+.2).toFixed(2)]); bpts.push([+x.toFixed(2),+(y-.2).toFixed(2)]) }
      out.push({extrude:{at:[0,0,1],plane:'xy',pts:[...fpts,...bpts.reverse()],depth:h-1},m:'fabric'}) }
    out.push({box:[gX,0,h-(TB.w??9)/2,bw+5,2*3.2+3,TB.w??9],m:'tie',r:1.2});
    out.push({sphere:[E-dir*0.5,-d/2+1.5,h,1.6,1.6,1.6],m:'hook'});
    return out };
  // the tieback holds the curtain only when fully open (patch 2026-10-14); otherwise a normal curtain, the band hanging loose from its hook
  const ends=[...(split==='center'||split==='left'?[[-w/2,1]]:[]), ...(split==='center'||split==='right'?[[w/2,-1]]:[])];
  if (TB && t < (TB.holdsOnlyWhenDropBelow ?? 0.02)) ends.forEach(([E,dir])=>parts.push(...tied(E,dir)));
  else { ends.forEach(([E,dir])=>parts.push(panel(E+dir,dir)));
    if (TB) ends.forEach(([E,dir])=>{ const h=TB.h??100, len=TB.len??35, y=-d/2+1.5;
      parts.push({sphere:[E-dir*0.5,y,h,1.6,1.6,1.6],m:'hook'}, {box:[E+dir*(TB.w??9)/2,y+.6,h-len,TB.w??9,.8,len],m:'tie',r:.3}) }) }
  const fab=C.fabric||{};
  return {v:1,size:[w,d,H],materials:{fabric:{tex:fab.tex||'linen-sheer',color:fab.color||'#f2f0ea',roughness:.95,opacity:fab.opacity??.82,twoSided:true},
    band:{tex:fab.tex||'linen-sheer',color:fab.color||'#f2f0ea',roughness:.95,opacity:Math.min(1,(fab.opacity??.82)+.12),twoSided:true},
    tie:{tex:fab.tex||'linen-sheer',color:TB?.color||fab.color||'#f4f1e8',roughness:.9},hook:{color:TB?.hook||'#f4f1e8',roughness:.4},track:{color:'#ecebe7',roughness:.5}},parts} }
function rollerModel(p, drop){ const R=p.roller||{}, w=p.footprint?.w||100, H=p.height||180, tD=R.tube||6, bar=R.bar||2.6, travel=H-tD-bar-1;
  const top=H-tD/2-.5, rollR=tD/2+(1-drop)*1.8, L=drop*travel, fy=-rollR+.3, side=R.chain==='left'?-1:1, cx=side*(w/2+1.2), cl=R.chainLen??150;
  const parts=[
    {tube:{pts:[[-w/2+1.5,0,top],[w/2-1.5,0,top]],r:rollR},m:'roll'},
    {box:[-(w/2-.5),0,top-tD/2-1,1.2,tD+2,tD+2],m:'bracket',sym:true},
    {box:[0,fy,top-L-bar,w-1,2,bar],m:'bar',r:.8},
    {tube:{pts:[[cx,-.6,top],[cx,-.6,top-cl]],r:.22},m:'chain'},{tube:{pts:[[cx,.8,top],[cx,.8,top-cl]],r:.22},m:'chain'},
    {box:[cx,.1,top-cl-4.5,2.4,2,4.5],m:'chain',r:.9}];
  if (cl<=0) parts.splice(3,3); // motorized: no bead chain
  if (L>.3) parts.splice(2,0,{box:[0,fy,top-L,w-3,.25,L],m:'fabric'});
  const fab=R.fabric||{tex:'linen-sheer'};
  return {v:1,size:[w+5,tD+4,H],materials:{fabric:{tex:fab.tex||'linen-sheer',color:fab.color,roughness:.95,opacity:fab.opacity??.93},roll:{tex:fab.tex||'linen-sheer',color:fab.color?shadeHex6(fab.color,-.06):'#cdc3b1',roughness:.9},
    bar:{color:R.barColor||'#ece6da',roughness:.4},bracket:{color:R.barColor||'#ece6da',roughness:.5},chain:{color:'#f1eee8',roughness:.5}},parts} }
const shadeHex6=(hex,k)=>'#'+shadeHex(hex,k).match(/\d+/g).map(v=>(+v).toString(16).padStart(2,'0')).join('');
function resolve(pl){ const item=get('items',pl.itemId); const raw=item&&get('products',item.productId), variant=variantOf(raw,pl);
  let product=raw&&effProduct(raw,variant);
  if (isBlind(product)){ const dr=Math.round(dropOf(pl,product)*100)/100, key=product.id+'|roll|'+dr+'|'+product.updatedAt+'|'+(variant?.id||''); let e=VCACHE.get(key);
    if (!e){ e={...product, model:product.curtain?curtainModel(product,dr):rollerModel(product,dr), _drop:dr}; VCACHE.set(key,e) } product=e }
  return {item,product,raw,variant,name:item?.label||raw?.name||'פריט'} }
/* set the roll of one or many blinds (placement ids); in the store the value is kept per viewer like positions */
async function setDrop(pids, drop){ const c=current(); for (const id of pids){ const p=c.byId.get(id); if (p && isBlind(resolve(p).product) && dropOf(p,resolve(p).raw)!==drop) await savePl(p,{drop}) } }
function footprint(pl,product){ return {...(product?.footprint||{w:40,d:40,shape:'rect'}), ...(pl.overrides?.footprint||{})} }
function aabbAt(x,y,rot,fp){ const r=(rot||0)*Math.PI/180, c=Math.abs(Math.cos(r)), s=Math.abs(Math.sin(r));
  const W=fp.w*c+fp.d*s, H=fp.w*s+fp.d*c; return {x0:x-W/2,x1:x+W/2,y0:y-H/2,y1:y+H/2,W,H,cx:x,cy:y} }
function aabb(pl,product){ return aabbAt(pl.x,pl.y,pl.rotation,footprint(pl,product)) }
function union(bbs){ const x0=Math.min(...bbs.map(b=>b.x0)), x1=Math.max(...bbs.map(b=>b.x1)), y0=Math.min(...bbs.map(b=>b.y0)), y1=Math.max(...bbs.map(b=>b.y1));
  return {x0,x1,y0,y1,W:x1-x0,H:y1-y0,cx:(x0+x1)/2,cy:(y0+y1)/2} }
/* an outdoor space's edges as rails: parapet ('wall') or glass, inset into the space; edges along a house wall or kind 'none' are skipped.
   Spaces without `edges` get a parapet all around (except along house walls). Returns [{kind, rect:[x,y,w,h], axis:'h'|'v'}] */
function railRects(g, o){ const P=o.polygon, n=P.length, cx=P.reduce((s,p)=>s+p[0],0)/n, cy=P.reduce((s,p)=>s+p[1],0)/n, out=[], per=new Array(n);
  const onWall=(x,y)=>g.walls.some(w=>x>=w.rect[0]-2&&x<=w.rect[0]+w.rect[2]+2&&y>=w.rect[1]-2&&y<=w.rect[1]+w.rect[3]+2);
  for (let i=0;i<n;i++){ const a=P[i], b=P[(i+1)%n], e=o.edges?.[i]||{kind:'wall'}; if(e.kind==='none') continue;
    const mx=(a[0]+b[0])/2, my=(a[1]+b[1])/2; if(onWall(mx,my)) continue;
    const t=e.kind==='glass'?8:14, horiz=a[1]===b[1]; let r;
    if (horiz){ const x0=Math.min(a[0],b[0]), x1=Math.max(a[0],b[0]), y=cy>a[1]?a[1]:a[1]-t; r={kind:e.kind,axis:'h',rect:[x0,y,x1-x0,t]} }
    else if (a[0]===b[0]){ const y0=Math.min(a[1],b[1]), y1=Math.max(a[1],b[1]), x=cx>a[0]?a[0]:a[0]-t; r={kind:e.kind,axis:'v',rect:[x,y0,t,y1-y0]} }
    if (r){ out.push(r); per[i]=r } }
  // corner squares: where a horizontal and a vertical wall edge meet, the inset rects leave a t×t notch on the outer side (overlap on inner corners is the same fill)
  for (let i=0;i<n;i++){ const A=per[i], B=per[(i+1)%n];
    if (A&&B&&A.kind==='wall'&&B.kind==='wall'&&A.axis!==B.axis){ const h=A.axis==='h'?A:B, v=A.axis==='h'?B:A; out.push({kind:'wall',axis:'c',rect:[v.rect[0],h.rect[1],v.rect[2],h.rect[3]]}) } }
  return out }
function roomOf(c, pt){ const g=c.structure.geometry; return g.rooms.find(r=>inPoly(pt,r.polygon)) || g.outdoor.find(o=>inPoly(pt,o.polygon)) || null }
const layerVisible = id => UI.layers[id]?.visible !== false;
const layerLocked = id => !inStore() && !!UI.layers[id]?.locked;
const instancesOf = productId => all('items').filter(i=>i.productId===productId);
function shown(pl){ if (pl._virtual) return true; const design=UI.mode!=='plan'; if (pl.layer==='builtin') return design?layerVisible('builtin'):UI.view.builtins; return design && layerVisible(pl.layer==='decor'?'decor':'furniture') }
const selPlacements = c => c.placements.filter(p=>S.sel.has(p.id));
const DECOR_CATS=['plant','decor','rug'];
const defaultLayer = pr => pr?.defaultLayer || (DECOR_CATS.includes(pr?.category) ? 'decor' : 'furniture');
/* ---------- attach helpers ---------- */
// same rule as the 3D stacking: small things rest on whatever is under their center
const stacksOn = pr => !!pr && (['vessel','tv','cooktop'].includes(pr.symbol) || pr.category==='lighting' || (pr.category==='plant' && (pr.height||50)<=60) || pr.stack===true);
function insideHost(H, x, y){ const fp=footprint(H,resolve(H).product), l=toLocal(H,x,y,0); return Math.abs(l.x)<=fp.w/2+1 && Math.abs(l.y)<=fp.d/2+1 }
function hostUnder(c, p, x, y){ const skip=new Set([p.id,...descendants(c,p.id)]); let best=null;
  for (const h of c.placements){ if (skip.has(h.id) || !shown(h)) continue; const pr=resolve(h).product; if (!pr || stacksOn(pr) || !insideHost(h,x,y)) continue;
    const top=(h.elev||0)+(pr.height??75); if (top<160 && (!best || top>best.top)) best={h,top} }
  return best?.h || null }
/* where a moved item ends up: still on its host, detached (center left the host), or attached to the host it now rests on */
function dropPlan(c, p, x, y, alt){ if (alt) return {};
  if (p.parentId && !p._orphan){ const H=c.byId.get(p.parentId); if (H && insideHost(H,x,y)) return {}; if (H) return {parentId:null, from:H} }
  if (p.elev==null && stacksOn(resolve(p).product)){ const h=hostUnder(c,p,x,y); if (h) return {parentId:h.id, to:h} }
  return {} }
async function dropPl(p, x, y, alt){ if (p._virtual) return savePl(p,{x,y}); const c=current(), d=dropPlan(c,p,x,y,alt); const patch={x,y}; if ('parentId' in d) patch.parentId=d.parentId; await savePl(p,patch) }
function widen(pid){ const c=current(), root=rootOf(c,pid), fam=[root,...descendants(c,root)]; if (fam.length<2) return false;
  S.sel=new Set(fam); S.widen={id:pid, key:[...S.sel].sort().join()}; render(); return true }
async function attachTo(p, hostId){ await savePl(p, {x:p.x, y:p.y, rotation:p.rotation, parentId:hostId||null}) }

/* ---------- header + popovers ---------- */
function renderHeader(c){
  $('#spaceName').textContent = c.space?.name || '—';
  $('#scenName').textContent = c.scen?.name || '—';
  const chip=$('#scenChip'); chip.textContent = c.scen ? (c.scen.kind==='current'?'מצב נוכחי':'הצעה') : ''; chip.className='chip'+(c.scen?.kind==='current'?'':' ghost');
  chip.hidden = !c.scen || c.scen.name==='מצב נוכחי';
  document.querySelectorAll('.seg button[data-mode]').forEach(b=>b.setAttribute('aria-pressed', String(b.dataset.mode===UI.mode)));
  $('#snapBtn').setAttribute('aria-pressed', String(UI.snap)); $('#snapBtn').hidden = UI.mode!=='design';
  $('#storeBtn').hidden = $('#storeSep').hidden = UI.mode==='plan'; $('#storeBtn').setAttribute('aria-pressed', String(inStore()));
  const is3d=UI.mode==='3d'; document.querySelector('.zoom').hidden=is3d; $('#minimap').hidden=!is3d||!!UI.dock.mmHidden; mmShowBtn(is3d&&!!UI.dock.mmHidden);
  if (is3d){ $('#hint').innerHTML = UI.view3d==='walk'
      ? `<span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> תנועה</span><span>גרירה להסתכלות</span><span><kbd>Q</kbd><kbd>E</kbd> סיבוב</span><span><kbd>Shift</kbd> מהר</span><span>דאבל־קליק על הרצפה לקפיצה</span><span><kbd>G</kbd> הזזת פריט</span>`
      : `<span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> תנועה</span><span><kbd>Q</kbd><kbd>E</kbd> סיבוב</span><span>גרירה לסיבוב</span><span>גלגלת לזום</span><span>דאבל־קליק לקפיצה</span><span>קליק לבחירה</span><span><kbd>G</kbd> הזזת פריט</span>`; return }
  $('#hint').innerHTML = UI.mode==='design'
    ? `<span>גרירה להזזה</span><span><kbd>⌘</kbd> + קליק: בחירה מרובה</span><span><kbd>⌘</kbd> + גרירה: בחירת אזור</span><span><kbd>R</kbd> סיבוב</span><span><kbd>⌥</kbd> בלי הצמדה</span><span><kbd>⌘Z</kbd> ביטול</span>`
    : `<span>קליק על חדר לבחירה</span><span>גלגלת לזום</span><span>גרירה להזזת התצוגה</span><span>דאבל־קליק לאיפוס</span>`;
}
let popKind=null, renaming=null, armedDelete=null;
function openPop(kind, anchor){
  popKind=kind; renaming=null; armedDelete=null;
  const pop=$('#pop'), r=anchor.getBoundingClientRect(), app=$('#app').getBoundingClientRect();
  pop.hidden=false; renderPop();
  const w=pop.offsetWidth; let right=app.right-r.right; right=Math.max(8, Math.min(right, app.width-w-8));
  pop.style.top=(r.bottom-app.top+8)+'px'; pop.style.right=right+'px'; pop.style.left='auto';
}
function closePop(){ popKind=null; $('#pop').hidden=true }
function renderPop(){
  const pop=$('#pop'), c=current(); if(!popKind) return;
  if (popKind==='space'){
    pop.innerHTML = `<h4>חללים</h4>` + c.spaces.map(s=>{ const n=all('scenarios').filter(x=>x.spaceId===s.id).length;
      return `<div class="vrow"><button class="opt vgo" data-space="${esc(s.id)}" aria-current="${s.id===c.space?.id}"><span class="glyph">${s.type==='office'?I.office:I.home}</span><span><span class="ttl">${esc(s.name)}</span><br><span class="s">${esc(s.subtitle||'')}${s.subtitle?' · ':''}${n} הדמיות</span></span></button><button type="button" class="icon-btn vdel" data-spedit="${esc(s.id)}" aria-label="עריכת שם ותיאור" title="עריכת שם ותיאור">${I.edit}</button><button type="button" class="icon-btn vdel" data-spdel="${esc(s.id)}" aria-label="מחיקת החלל" title="מחיקת החלל">${I.trash}</button></div>` }).join('')
      + `<hr><button class="opt" id="nsOpen"><span class="glyph">${I.plus}</span><span><span class="ttl">חלל חדש</span><br><span class="s">בית נוסף, משרד, הבית של ההורים</span></span></button>`;
    $('#nsOpen').onclick=()=>{ pop.innerHTML=`<h4>חלל חדש</h4><div class="ns"><input id="nsName" placeholder="שם (למשל: הבית של ההורים)" maxlength="60"><input id="nsSub" placeholder="תיאור קצר (לא חובה)" maxlength="80"><div class="ns-t"><label><input type="radio" name="nsT" value="home" checked> בית</label><label><input type="radio" name="nsT" value="office"> משרד</label></div><button class="pbtn pri" id="nsGo">יצירה</button><div class="wmsg" id="nsMsg"></div><p class="s">החלל נוצר ריק. כדי לבנות אותו מתכנית, פתחו שיחה בפרויקט של הבית וכתבו "בוא נבנה את החלל החדש מתכנית".</p></div>`;
      $('#nsName').focus();
      $('#nsGo').onclick=async()=>{ const name=($('#nsName').value||'').trim(); if(!name){ $('#nsMsg').textContent='צריך שם'; return } try{ $('#nsMsg').textContent='יוצר…'; await createEmptySpace(name,pop.querySelector('[name=nsT]:checked').value,($('#nsSub').value||'').trim()); closePop(); render() }catch(e){ $('#nsMsg').textContent='היצירה נכשלה: '+(e?.message||e) } } };
    pop.querySelectorAll('[data-space]').forEach(b=>b.onclick=()=>{ UI.spaceId=b.dataset.space; UI.scenarioId=null; S.sel.clear(); HOME=null; closePop(); render() });
    pop.querySelectorAll('[data-spdel]').forEach(b=>b.onclick=async e=>{ e.stopPropagation(); const id=b.dataset.spdel, k='spdel:'+id;
      if(!armed(k)){ S.armed={key:k,t:performance.now()}; b.classList.add('armed'); b.title='קליק נוסף למחיקה סופית של החלל והדמיותיו'; toast('קליק נוסף על הפח מוחק את החלל וכל מה שבו. אי אפשר לשחזר.'); return }
      S.armed=null; try{ await deleteSpace(id); closePop(); render() }catch(err){ toast('המחיקה נכשלה: '+(err?.message||err)) } });
    pop.querySelectorAll('[data-spedit]').forEach(b=>b.onclick=e=>{ e.stopPropagation(); const sp=get('spaces',b.dataset.spedit); if(!sp) return;
      pop.innerHTML=`<h4>עריכת חלל</h4><div class="ns"><input id="seName" value="${esc(sp.name)}" maxlength="60" placeholder="שם"><input id="seSub" value="${esc(sp.subtitle||'')}" maxlength="80" placeholder="תיאור קצר (למשל: דירת שלושה חדרים)"><button class="pbtn pri" id="seGo">שמירה</button></div>`;
      $('#seName').focus(); $('#seGo').onclick=async()=>{ const name=($('#seName').value||'').trim(); if(!name) return; await write('spaces',{...sp,name,subtitle:($('#seSub').value||'').trim(),updatedAt:nowIso()}); closePop(); render() } });
  } else if (popKind==='scen'){
    const counts=new Map(c.scens.map(s=>[s.id,effRows(s.id).size]));
    const kids=new Map(); c.scens.forEach(s=>{ const k=s.parentId&&c.scens.some(x=>x.id===s.parentId)?s.parentId:'__root'; (kids.get(k)||kids.set(k,[]).get(k)).push(s) });
    const sortK=a=>a.sort((x,y)=>(x.kind==='current'?-1:0)-(y.kind==='current'?-1:0)||String(x.createdAt).localeCompare(String(y.createdAt)));
    const node=s=>{ const hasKids=(kids.get(s.id)||[]).length>0, cur=s.id===c.scen?.id;
      const body = renaming===s.id
        ? `<input id="renameInput" value="${esc(s.name)}" maxlength="60" aria-label="שם ההדמיה">`
        : `<button class="pick" data-scen="${esc(s.id)}"><span class="ttl">${esc(s.name)}</span><span class="s">${s.kind==='current'?'מצב נוכחי · ':''}${s.status==='merged'?'הוחל על האב · ':''}${counts.get(s.id)||0} פריטים · ${s.parentId?`${ownCount(s.id)} שינויים · `:''}${fmtDate(s.updatedAt)}</span></button>
           <span class="tools">
             <button data-act="fork" data-id="${esc(s.id)}" title="פיצול: הדמיה חדשה שמתחילה מכאן" aria-label="פיצול">${I.fork}</button>
             <button data-act="rename" data-id="${esc(s.id)}" title="שינוי שם" aria-label="שינוי שם">${I.edit}</button>
             ${s.kind==='current'?'':`<button data-act="delete" data-id="${esc(s.id)}" class="${armedDelete===s.id?'armed':''}" title="${armedDelete===s.id?(hasKids?'לחץ שוב: נמחקים גם הענפים שמתחתיו':'לחץ שוב למחיקה'):'מחיקה'}" aria-label="מחיקה">${I.trash}</button>`}
           </span>`;
      return `<li><div class="node" aria-current="${cur}">${body}</div>${hasKids?`<ul>${sortK(kids.get(s.id)).map(node).join('')}</ul>`:''}</li>` };
    pop.innerHTML = `<h4>הדמיות · ${esc(c.space?.name||'')}</h4><ul class="tree">${sortK(kids.get('__root')||[]).map(node).join('')}</ul>
      ${branchHTML(c)}
      <div class="pop-foot"><button class="primary" id="forkCur">${I.fork} פיצול "${esc(c.scen?.name||'')}"</button></div>`;
    bindBranch(pop,c);
    pop.querySelectorAll('[data-scen]').forEach(b=>b.onclick=()=>{ UI.scenarioId=b.dataset.scen; S.sel.clear(); closePop(); render() });
    pop.querySelectorAll('[data-act]').forEach(b=>b.onclick=async e=>{ e.stopPropagation(); const s=get('scenarios',b.dataset.id); if(!s) return;
      if (b.dataset.act==='fork'){ await forkScenario(s); closePop() }
      else if (b.dataset.act==='rename'){ renaming=s.id; renderPop(); const i=$('#renameInput'); i.focus(); i.select();
        const done=async ok=>{ const v=i.value.trim(); renaming=null; if(ok&&v&&v!==s.name) await tx('שינוי שם הדמיה',()=>write('scenarios',{...s,name:v,updatedAt:nowIso()})); renderPop() };
        i.onkeydown=ev=>{ if(ev.key==='Enter') done(true); if(ev.key==='Escape'){ ev.stopPropagation(); done(false) } }; i.onblur=()=>done(true) }
      else if (b.dataset.act==='delete'){ if (armedDelete!==s.id){ armedDelete=s.id; renderPop(); return }
        armedDelete=null; const sub=subtree(s.id), was=UI.scenarioId;
        await tx('מחיקת הדמיה',async()=>{ for (const id of sub){ for (const p of rowsByScen().get(id)||[]) await del('placements',p.id); await del('scenarios',id) } });
        if (sub.includes(was)) UI.scenarioId=s.parentId; toast(sub.length>1?`ההדמיה ו־${sub.length-1} ענפים שמתחתיה נמחקו`:'ההדמיה נמחקה'); renderPop(); render() } });
    $('#forkCur').onclick=async()=>{ if(c.scen){ await forkScenario(c.scen); closePop() } };
  } else if (popKind==='more'){
    pop.innerHTML = `<button class="opt" id="exportBtn" ${S.downloads?'':'disabled'}><span class="glyph">${I.dl}</span><span><span class="ttl">ייצוא JSON</span><br><span class="s">כל החללים, ההדמיות והפריטים בפורמט נייד</span></span></button>`;
    const t=focusTarget(), c0=current();
    pop.innerHTML += `<button class="opt" id="saveViewBtn" ${t&&!c0.store?'':'disabled'}><span class="glyph">${I.plus}</span><span><span class="ttl">שמירת התצוגה</span><br><span class="s">${t?'החדר או הפריט הנבחר, במצב ובמבט הנוכחיים':'בחר חדר או פריט קודם'}</span></span></button>`
      + (S.views.length?`<h4>תצוגות שמורות</h4>`+S.views.slice(0,12).map(v=>`<div class="vrow"><button type="button" class="opt vgo" data-view="${esc(v.id)}"><span><span class="ttl">${esc(v.name)}</span><br><span class="s">${v.mode==='3d'?(v.view==='walk'?'תלת־ממד · הליכה':'תלת־ממד · מבט־על'):v.mode==='design'?'עיצוב':'תכנית'}</span></span></button><button type="button" class="icon-btn vdel" data-vdel="${esc(v.id)}" aria-label="מחיקה" title="מחיקה (קליק נוסף לאישור)">${I.trash}</button></div>`).join(''):'');
    $('#exportBtn').onclick=exportBundle;
    { const f=document.createElement('div'); f.className='verline'; pop.appendChild(f);
      const render_=v=>{ f.innerHTML=`<a href="https://github.com/ReallyGood/Spaces" target="_blank" rel="noopener">Spaces</a> by <a href="https://reallygood.co.il/?utm_source=spaces" target="_blank" rel="noopener">Really Good</a>${v?` · גרסה ${v}`:''}` };
      render_(ENGINE_VER); if(ENGINE_VER===null) loadEngineVer().then(render_) }
    $('#saveViewBtn').onclick=saveView;
    pop.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{ const v=S.views.find(x=>x.id===b.dataset.view); closePop(); if(v) openView(v) });
    pop.querySelectorAll('[data-vdel]').forEach(b=>b.onclick=e=>{ e.stopPropagation(); const k='vdel:'+b.dataset.vdel;
      if(!armed(k)){ S.armed={key:k,t:performance.now()}; b.classList.add('armed'); b.title='קליק נוסף למחיקה'; return } S.armed=null; del('views',b.dataset.vdel).then(()=>renderPop()) });
  }
}
// a branch starts empty: it shows its parent until something is changed in it
async function forkScenario(src){
  const t=nowIso();
  const scen={id:newId('sc'),schemaVersion:SCHEMA_VERSION,createdAt:t,updatedAt:t,spaceId:src.spaceId,structureId:src.structureId,parentId:src.id,kind:'proposal',status:'active',name:`${src.name} – כיוון חדש`,notes:null,forkedAt:t,finishes:{},wallFinishes:{},finishBase:{}};
  await write('scenarios',scen);
  UI.scenarioId=scen.id; S.sel.clear(); render(); toast('נוצר ענף חדש. הוא מציג את ההדמיה שממנה התפצל, ושומר רק את מה שמשנים בו.');
}
const subtree=id=>[id,...all('scenarios').filter(s=>s.parentId===id).flatMap(s=>subtree(s.id))];
const ownCount=id=>(rowsByScen().get(id)||[]).length + Object.keys(get('scenarios',id)?.finishes||{}).length + Object.keys(get('scenarios',id)?.wallFinishes||{}).length;
/* finishes in a branch: only changed keys, null = removed here; finishBase keeps the parent's value at override time (conflict check) */
async function setFinKeys(sc, field, entries){ const P=sc.parentId?get('scenarios',sc.parentId):null, pe=P?effScenFin(P,field):{};
  const F={...(sc[field]||{})}, B={...(sc.finishBase||{})};
  for (const [key,val] of entries){ const bk=field+':'+key;
    if (!P){ if (val===undefined) delete F[key]; else F[key]=val; continue }
    const pv=pe[key]??null; if (!(bk in B)) B[bk]=pv;
    const target = val===undefined ? null : val;
    if (JSON.stringify(target)===JSON.stringify(pv)){ delete F[key]; delete B[bk] } else F[key]=target }
  await write('scenarios',{...sc,[field]:F,...(P?{finishBase:B}:{}),updatedAt:nowIso()}) }
function finConflicts(sc){ const P=sc?.parentId&&get('scenarios',sc.parentId); if(!P) return [];
  const out=[]; for (const [bk,was] of Object.entries(sc.finishBase||{})){ const [field,key]=[bk.slice(0,bk.indexOf(':')),bk.slice(bk.indexOf(':')+1)];
    if (!(key in (sc[field]||{}))) continue; const now=effScenFin(P,field)[key]??null; if (JSON.stringify(now)!==JSON.stringify(was)) out.push({field,key,now}) }
  return out }
/* branch panel in the scenario menu: conflicts, what changed in the parent, apply to parent */
function branchHTML(c){ const sc=c.scen; if(!sc?.parentId) return ''; const P=get('scenarios',sc.parentId); if(!P) return '';
  const pc=c.placements.filter(p=>p._conf), fc=finConflicts(sc), seen=UI.seen?.[sc.id]||sc.createdAt;
  const changed=[...worldOf(effRows(P.id)).values()].filter(p=>p.updatedAt>seen);
  const nm=p=>esc(resolve(p).name);
  return `<div class="branch"><div class="eyebrow">ענף של "${esc(P.name)}" · ${ownCount(sc.id)} שינויים</div>
    ${pc.length||fc.length?`<div class="conf"><b>${pc.length+fc.length} התנגשויות עם ענף האב</b>
      ${pc.map(p=>`<div class="crow"><span>${nm(p)} · ${p._conf==='deleted'?'נמחק בענף האב':'שונה גם בענף האב'}</span><button class="mini" data-keep="${esc(p.id)}">שלי</button><button class="mini" data-take="${esc(p.id)}">${p._conf==='deleted'?'מחיקה':'של האב'}</button></div>`).join('')}
      ${fc.map(f=>`<div class="crow"><span>גימור ${esc(f.key)} · שונה גם בענף האב</span><button class="mini" data-fkeep="${esc(f.field+':'+f.key)}">שלי</button><button class="mini" data-ftake="${esc(f.field+':'+f.key)}">של האב</button></div>`).join('')}</div>`:''}
    ${changed.length?`<div class="feed"><span>שינויים בענף האב מאז הביקור האחרון: ${changed.slice(0,6).map(nm).join(', ')}${changed.length>6?` ועוד ${changed.length-6}`:''}</span><button class="linkbtn" id="seenBtn">סימון כנקרא</button></div>`:''}
    <button class="mini" id="applyBranch" ${ownCount(sc.id)?'':'disabled'}>החלת כל השינויים על "${esc(P.name)}"</button></div>` }
function bindBranch(root,c){ const sc=c.scen; if(!sc?.parentId) return;
  root.querySelectorAll('[data-keep]').forEach(b=>b.onclick=()=>keepMine(c.byId.get(b.dataset.keep)));
  root.querySelectorAll('[data-take]').forEach(b=>b.onclick=()=>revertPl(c.byId.get(b.dataset.take)));
  root.querySelectorAll('[data-fkeep],[data-ftake]').forEach(b=>b.onclick=async()=>{ const bk=b.dataset.fkeep||b.dataset.ftake, field=bk.slice(0,bk.indexOf(':')), key=bk.slice(bk.indexOf(':')+1);
    const P=get('scenarios',sc.parentId), B={...(sc.finishBase||{})}, F={...(sc[field]||{})};
    if (b.dataset.fkeep) B[bk]=effScenFin(P,field)[key]??null; else { delete F[key]; delete B[bk] }
    await tx('התנגשות גימור',()=>write('scenarios',{...sc,[field]:F,finishBase:B,updatedAt:nowIso()})); renderPop(); render() });
  $('#seenBtn')?.addEventListener('click',()=>{ UI.seen={...(UI.seen||{}),[sc.id]:nowIso()}; saveUI(); renderPop() });
  $('#applyBranch')?.addEventListener('click',async()=>{ await applyBranch(sc); closePop(); render() }) }
async function keepMine(p){ if(!p?._ovr) return; const r=p._r;
  await tx('שמירת השינוי שלי', ()=> p._conf==='deleted' ? write('placements',{...r,orphanOk:true,updatedAt:nowIso()}) : write('placements',{...r,base:p._parentAt,updatedAt:nowIso()})); renderPop(); render() }
async function revertPl(p){ if(!p?._own) return; await tx(p._ovr?'חזרה למצב של ענף האב':'מחיקה מהענף', ()=>del('placements',p._r.id)); renderPop(); render() }
/* promote: one item, or the whole branch, into the parent scenario */
async function applyRowToParent(sc, r){ const P=sc.parentId;
  if (r.deleted){ if (effRows(P).has(r.of)) await removeEff(P, r.of); await del('placements',r.id); return }
  if (r.of){ await putEff(P, r.of, rowFields(r)); await del('placements',r.id); return }
  await write('placements',{...r, scenarioId:P, updatedAt:nowIso()}) } // same id: the row moves up
async function applyPlToParent(p){ const sc=current().scen; if(!sc?.parentId||!p?._own) return;
  await tx('החלה על ענף האב', ()=>applyRowToParent(sc, p._r)); toast('השינוי הוחל על ענף האב'); render() }
async function applyBranch(sc){ const P=get('scenarios',sc.parentId); if(!P) return;
  await tx('החלת ענף על האב', async()=>{
    for (const r of [...(rowsByScen().get(sc.id)||[])]) await applyRowToParent(sc, r);
    for (const field of ['finishes','wallFinishes']){ const e=Object.entries(sc[field]||{}).map(([k,v])=>[k, v===null?undefined:v]); if (e.length) await setFinKeys(get('scenarios',P.id), field, e) }
    await write('scenarios',{...get('scenarios',sc.id),finishes:{},wallFinishes:{},finishBase:{},status:'merged',updatedAt:nowIso()}) });
  toast(`כל השינויים הוחלו על "${P.name}"`) }

/* ---------- plan SVG ---------- */
const NS='http://www.w3.org/2000/svg', svg=$('#plan');
const el=(t,a,p)=>{const e=document.createElementNS(NS,t);for(const k in a)e.setAttribute(k,a[k]);p.appendChild(e);return e};
const pts=p=>p.map(q=>q.join(',')).join(' ');
let VB=null, HOME=null, roomEls={}, gGuide=null;

function hexToRgb(h){ const m=/^#?([0-9a-f]{6})$/i.exec(h||''); if(!m) return null; const n=parseInt(m[1],16); return [n>>16&255,n>>8&255,n&255] }
function shade(h,f){ const c=hexToRgb(h); if(!c) return h; return `rgb(${c.map(v=>Math.round(f<0?v*(1+f):v+(255-v)*f)).join(',')})` }

/* Top-view symbols. Convention: the item's back (wall side) is local −y. */
function drawSymbol(g, product, w, d, color){
  const sym=product.symbol||'rect', shape=product.footprint?.shape||'rect';
  const stroke = color ? shade(color,-.35) : null, fill = color ? shade(color,.55) : null;
  const body = (tag,a)=>{ const e=el(tag,{class:'body',...a},g); if(color){e.setAttribute('fill',fill);e.setAttribute('stroke',stroke)} return e };
  const mk = (tag,a)=>{ const e=el(tag,{class:'mk',...a},g); if(color) e.setAttribute('stroke',stroke); return e };
  const x=-w/2, y=-d/2, m=Math.min(w,d);
  if (shape==='ellipse' && sym!=='vessel' && sym!=='wallToilet' && sym!=='light'){ body('ellipse',{cx:0,cy:0,rx:w/2,ry:d/2}); if(sym==='plant'){ for(let a=0;a<6;a++){const r=a*Math.PI/3; mk('line',{x1:0,y1:0,x2:Math.cos(r)*w*.42,y2:Math.sin(r)*d*.42})} } return }
  if (shape==='pebble'){ const r=m*.45; body('rect',{x,y,width:w,height:d,rx:r,ry:r}); return }
  if (sym==='tv'){ const e=body('rect',{x,y,width:w,height:d,rx:1}); e.setAttribute('fill',stroke||'currentColor'); return }
  if (sym==='wallToilet'){ body('ellipse',{cx:0,cy:0,rx:w/2,ry:d/2}); mk('ellipse',{cx:0,cy:2,rx:w*.3,ry:d*.32}); return }
  if (sym==='vessel'){ body('ellipse',{cx:0,cy:0,rx:w/2,ry:d/2}); mk('ellipse',{cx:0,cy:0,rx:w*.38,ry:d*.32}); return }
  if (sym==='bench'){ body('rect',{x,y,width:w,height:d,rx:2}); for(let i=1;i<4;i++) mk('line',{x1:x+w*i/4,y1:y+3,x2:x+w*i/4,y2:-y-3}); return }
  if (sym==='toilet'){ const th=Math.min(18,d*.3); body('rect',{x,y,width:w,height:th,rx:3}); body('ellipse',{cx:0,cy:y+th+(d-th)/2-1,rx:w*.42,ry:(d-th)/2}); mk('ellipse',{cx:0,cy:y+th+(d-th)/2+1,rx:w*.26,ry:(d-th)/2*.62}); return }
  if (sym==='sink'){ body('rect',{x,y,width:w,height:d,rx:4}); mk('ellipse',{cx:0,cy:2,rx:w*.36,ry:d*.32}); mk('circle',{cx:0,cy:y+6,r:1.6}); return }
  if (sym==='bathtub'){ body('rect',{x,y,width:w,height:d,rx:4}); mk('rect',{x:x+6,y:y+6,width:w-12,height:d-12,rx:Math.min(18,(d-12)/2)}); mk('circle',{cx:x+16,cy:0,r:2.2}); return }
  if (sym==='shower'){ body('rect',{x,y,width:w,height:d,rx:2}); mk('line',{x1:x+4,y1:y+4,x2:-x-4,y2:-y-4}); mk('line',{x1:-x-4,y1:y+4,x2:x+4,y2:-y-4}); mk('circle',{cx:0,cy:0,r:3}); return }
  if (sym==='washer'){ body('rect',{x,y,width:w,height:d,rx:3}); mk('circle',{cx:0,cy:2,r:m*.32}); return }
  if (sym==='fridge'){ body('rect',{x,y,width:w,height:d,rx:2}); mk('line',{x1:x,y1:-y-6,x2:-x,y2:-y-6}); return }
  if (sym==='cooktop'){ body('rect',{x,y,width:w,height:d,rx:2}); [[-1,-1],[1,-1],[-1,1],[1,1]].forEach(([a,b])=>mk('circle',{cx:a*w*.22,cy:b*d*.22,r:m*.13})); return }
  if (sym==='light'){ const r=Math.min(w,d)/2; body('circle',{cx:0,cy:0,r}); mk('circle',{cx:0,cy:0,r:r*.35}); for(let a=0;a<8;a++){ const t=a*Math.PI/4; mk('line',{x1:Math.cos(t)*r*.5,y1:Math.sin(t)*r*.5,x2:Math.cos(t)*r*.85,y2:Math.sin(t)*r*.85}) } return }
  if (sym==='grill'){ body('rect',{x,y,width:w,height:d,rx:2}); const bw=Math.min(w*.6,65); mk('rect',{x:-bw/2,y:y+3,width:bw,height:d-6,rx:3}); for(let i=1;i<5;i++) mk('line',{x1:-bw/2+bw*i/5,y1:y+6,x2:-bw/2+bw*i/5,y2:-y-6}); return }
  body('rect',{x,y,width:w,height:d,rx:sym==='closet'||sym==='counter'?1:3});
  if (sym==='closet'){ mk('line',{x1:x,y1:y,x2:-x,y2:-y}); mk('line',{x1:-x,y1:y,x2:x,y2:-y}) }
  else if (sym==='bed'){ const pw=w>=120?(w-18)/2:w-12, ph=Math.min(28,d*.14);
    if (w>=120){ mk('rect',{x:x+6,y:y+6,width:pw,height:ph,rx:4}); mk('rect',{x:x+12+pw,y:y+6,width:pw,height:ph,rx:4}) } else mk('rect',{x:x+6,y:y+6,width:pw,height:ph,rx:4});
    mk('line',{x1:x,y1:y+d*.32,x2:-x,y2:y+d*.32}) }
  else if (sym==='sofa'){ const bd=Math.min(24,d*.26); mk('rect',{x,y,width:w,height:bd,rx:3}) }
  else if (sym==='counter'){ mk('rect',{x:x+4,y:y+4,width:w-8,height:d-8,rx:1}) }
  else if (sym==='table'){ mk('rect',{x:x+5,y:y+5,width:w-10,height:d-10,rx:3}) }
  else if (sym==='chair'){ mk('rect',{x:x+3,y,width:w-6,height:Math.min(8,d*.2),rx:2}) }
}

const underlaySrc = u => u?.url || (u?.asset ? '/_blob/' + u.asset : '');
function renderPlan(c){
  const g=c.structure.geometry, design=UI.mode==='design';
  svg.replaceChildren(); roomEls={}; S.wallRects=[];
  const L=cls=>el('g',{class:cls},svg);
  const gFloor=L('floor');
  g.outdoor.forEach(o=>el('polygon',{class:'balc'+(UI.roomSel===o.id&&!c.store?' sel':''),points:pts(o.polygon),'data-room':o.id},gFloor));
  g.rooms.forEach(r=>{ roomEls[r.id]=el('polygon',{class:'room'+(UI.roomSel===r.id&&!c.store?' sel':''),points:pts(r.polygon),'data-room':r.id},gFloor) });
  { const u=c.structure.underlay; if (u && UI.view.underlay!==false && !c.store && underlaySrc(u)){
      const gu=L('underlay'), cx=u.x+u.w/2, cy=u.y+u.h/2, a={href:underlaySrc(u),x:u.x,y:u.y,width:u.w,height:u.h,opacity:u.opacity??0.5,preserveAspectRatio:'none','pointer-events':'none'};
      if (u.rot) a.transform=`rotate(${u.rot} ${cx} ${cy})`; el('image',a,gu) } }
  if (!design && UI.view.grid){ const gg=L('gridl'), b=c.structure.bounds;
    for(let x=Math.ceil(b.x/100)*100;x<=b.x+b.w;x+=100) el('line',{x1:x,y1:b.y,x2:x,y2:b.y+b.h},gg);
    for(let y=Math.ceil(b.y/100)*100;y<=b.y+b.h;y+=100) el('line',{x1:b.x,y1:y,x2:b.x+b.w,y2:y},gg) }

  const gB=L('pls-builtin'), gF=L('pls-furniture');
  const fpArea=pl=>{ const pr=resolve(pl).product; const f=footprint(pl,pr); return f.w*f.d };
  for (const pl of [...c.placements].sort((a,b)=>fpArea(b)-fpArea(a))){ if(!shown(pl)) continue;
    const {product}=resolve(pl); if(!product) continue;
    const fp=footprint(pl,product), color=product.color||null, locked=layerLocked(pl.layer);
    const grp=el('g',{class:`pl ${pl.layer}${color?'':' nocolor'}${design?(locked?' locked':' hot'):''}`,'data-pid':pl.id,
      transform:`translate(${pl.x} ${pl.y}) rotate(${pl.rotation||0})${pl.mirror?' scale(-1 1)':''}`}, pl.layer==='builtin'?gB:gF);
    drawSymbol(grp, product, fp.w, fp.d, color);
  }

  const gStruct=L('structure'); // walls, windows and doors sit above furniture
  const gW=el('g',{},gStruct), gWin=el('g',{},gStruct), gD=el('g',{},gStruct);
  // balconies: parapets read as walls, glass rails like windows, so the outdoor space reads as part of the home
  g.outdoor.forEach(o=>railRects(g,o).forEach(({kind,rect:[x,y,w,h],axis})=>{
    if (kind==='glass'){ el('rect',{class:'win',x,y,width:w,height:h},gWin); axis==='h'?el('line',{class:'win',x1:x,y1:y+h/2,x2:x+w,y2:y+h/2},gWin):el('line',{class:'win',x1:x+w/2,y1:y,x2:x+w/2,y2:y+h},gWin) }
    else el('rect',{class:'wall',x,y,width:w,height:h},gW) }));
  g.walls.forEach(wall=>{
    const [x,y,w,h]=wall.rect, horiz=w>=h, a0=horiz?x:y, a1=horiz?x+w:y+h;
    const ops=g.openings.filter(o=>o.wallId===wall.id).sort((p,q)=>p.from-q.from);
    const seg=(s,e)=>{ if(e-s<=0)return; const r=horiz?[s,y,e-s,h]:[x,s,w,e-s]; S.wallRects.push(r); el('rect',{class:'wall',x:r[0],y:r[1],width:r[2],height:r[3]},gW) };
    let cur=a0;
    ops.forEach(o=>{ seg(cur,o.from); cur=o.to;
      if (o.kind==='window'||o.kind==='slider'){
        S.wallRects.push(horiz?[o.from,y,o.to-o.from,h]:[x,o.from,w,o.to-o.from]); // windows are wall for snapping
        if(horiz){ el('rect',{class:'win',x:o.from,y,width:o.to-o.from,height:h},gWin); el('line',{class:o.kind==='slider'?'slide':'win',x1:o.from,y1:y+h/2,x2:o.to,y2:y+h/2},gWin) }
        else { el('rect',{class:'win',x,y:o.from,width:w,height:o.to-o.from},gWin); el('line',{class:'win',x1:x+w/2,y1:o.from,x2:x+w/2,y2:o.to},gWin) }
      } else if (o.kind==='sliding-door'){
        horiz?el('line',{class:'open',x1:o.from,y1:y+h/2,x2:o.to,y2:y+h/2},gWin):el('line',{class:'open',x1:x+w/2,y1:o.from,x2:x+w/2,y2:o.to},gWin) }
      (o.leaves||[]).forEach(({hinge:hg,toward:c2,swing:o2,length:Ln})=>{
        const tip=[hg[0]+o2[0]*Ln,hg[1]+o2[1]*Ln], jamb=[hg[0]+c2[0]*Ln,hg[1]+c2[1]*Ln];
        el('line',{class:'door leaf',x1:hg[0],y1:hg[1],x2:tip[0],y2:tip[1]},gD);
        const sweep=(o2[0]*c2[1]-o2[1]*c2[0])>0?1:0;
        el('path',{class:'door',d:`M${tip[0]},${tip[1]} A${Ln},${Ln} 0 0 ${sweep} ${jamb[0]},${jamb[1]}`},gD) });
    });
    seg(cur,a1);
  });

  const notesOn = design ? layerVisible('notes') : UI.view.names;
  const gN=L('labels'+(design?' faded':'')); if(!notesOn) gN.style.display='none';
  g.rooms.forEach(r=>{ const [x,y]=r.labelAt, sm=!!r.compactLabel;
    const t=el('text',{class:'rname',x,y,'font-size':sm?18:24},gN); t.textContent=r.name;
    if (!design){ const d=el('text',{class:'rdim',x,y:y+(sm?22:28),'font-size':sm?13:16},gN); d.textContent=r.dimsLabel||'';
      if(!sm){ const a=el('text',{class:'rdim',x,y:y+50,'font-size':16},gN); a.textContent=area(r.polygon).toFixed(1)+' m²' } } });
  g.outdoor.forEach(o=>{ const t=el('text',{class:'rname',x:o.labelAt[0],y:o.labelAt[1],'font-size':22,fill:'var(--muted)'},gN); t.textContent=o.name;
    if(!design){ const a=el('text',{class:'rdim',x:o.labelAt[0],y:o.labelAt[1]+26,'font-size':16},gN); a.textContent=area(o.polygon).toFixed(1)+' m²' } });
  if (!design) (g.annotations?.ceilings||[]).forEach(cl=>{ const t=el('text',{class:'ceil',x:cl.at[0],y:cl.at[1]},gN); t.textContent=cl.text });
  if (!design && UI.view.dims){ const gd=L('dim');
    (g.annotations?.dimensions||[]).forEach(({from,to,offset,label})=>{ const a=[from[0]+offset[0],from[1]+offset[1]], b=[to[0]+offset[0],to[1]+offset[1]];
      el('line',{x1:a[0],y1:a[1],x2:b[0],y2:b[1]},gd); [a,b].forEach(p=>el('line',{x1:p[0]-6,y1:p[1]+6,x2:p[0]+6,y2:p[1]-6},gd));
      const horiz=from[1]===to[1], mx=(a[0]+b[0])/2, my=(a[1]+b[1])/2;
      const t=el('text',{x:horiz?mx:mx-8,y:horiz?my-8:my,transform:horiz?'':`rotate(-90 ${mx-8} ${my})`},gd); t.textContent=label }) }

  if (design){ const gl=L('plabels');
    for (const pl of c.placements){ if(!shown(pl)) continue;
      const {product,name}=resolve(pl); if(!product) continue; const bb=aabb(pl,product);
      const vertical = bb.H > bb.W*1.25, len=Math.max(bb.W,bb.H), thick=Math.min(bb.W,bb.H);
      const fs=Math.max(10,Math.min(16,thick*.32)); if (thick<26 || name.length*fs*.55>len*.92) continue;
      const t=el('text',{class:'plabel',x:pl.x,y:pl.y,'font-size':fs,transform:vertical?`rotate(-90 ${pl.x} ${pl.y})`:''},gl); t.textContent=name } }

  modPlanLayers(c, L);
  gGuide=L('guides');
  Object.entries(roomEls).forEach(([id,e])=>{ e.addEventListener('mouseenter',()=>hiRoom(id,true)); e.addEventListener('mouseleave',()=>hiRoom(id,false)) });
  calMarks();
}
function hiRoom(id,on){ if(UI.mode!=='plan')return; roomEls[id]?.classList.toggle('hi',on); document.querySelector(`#side tr[data-room="${id}"]`)?.classList.toggle('hi',on) }

/* selection rings, marquee, snap lines, clearance distances */
function renderGuides(){
  if (!gGuide) return; gGuide.replaceChildren();
  if (UI.mode!=='design') return;
  const c=current(), k=VB?VB.w/1100:1, sel=selPlacements(c);
  for (const pl of sel){ const {product}=resolve(pl); if(!product) continue; const bb=aabb(pl,product);
    el('rect',{class:'sel-ring',x:bb.x0-3*k,y:bb.y0-3*k,width:bb.W+6*k,height:bb.H+6*k,rx:3*k,'stroke-width':2*k},gGuide) }
  if (sel.length>1){ const u=union(sel.map(p=>aabb(p,resolve(p).product)));
    el('rect',{class:'sel-group',x:u.x0-8*k,y:u.y0-8*k,width:u.W+16*k,height:u.H+16*k,'stroke-width':1.2*k,'stroke-dasharray':`${4*k} ${3*k}`},gGuide) }
  if (S.marquee){ const m=S.marquee; el('rect',{class:'marquee',x:Math.min(m.x0,m.x1),y:Math.min(m.y0,m.y1),width:Math.abs(m.x1-m.x0),height:Math.abs(m.y1-m.y0),'stroke-width':1.2*k},gGuide) }
  for (const s of S.snapLines){ el('line',{class:'snapl',x1:s[0],y1:s[1],x2:s[2],y2:s[3],'stroke-width':1.3*k},gGuide);
    [[s[0],s[1]],[s[2],s[3]]].forEach(([x,y])=>{ el('line',{class:'snapl',x1:x-4*k,y1:y-4*k,x2:x+4*k,y2:y+4*k,'stroke-width':1.3*k},gGuide); el('line',{class:'snapl',x1:x-4*k,y1:y+4*k,x2:x+4*k,y2:y-4*k,'stroke-width':1.3*k},gGuide) }) }
  if (S.drag?.hint){ const h=S.drag.hint, fs=13*k, w=(h.text.length*7+16)*k; const gh=el('g',{class:'drag-hint'},gGuide);
    el('rect',{x:h.x-w/2,y:h.y-34*k,width:w,height:20*k,rx:10*k},gh); const t=el('text',{x:h.x,y:h.y-24*k,'font-size':fs},gh); t.textContent=h.text }
  // attached items: a thin line from each selected child to its host's center
  for (const p of sel){ const H=p.parentId&&!p._orphan&&c.byId.get(p.parentId); if (H) el('line',{class:'attach-l',x1:p.x,y1:p.y,x2:H.x,y2:H.y,'stroke-width':1.2*k,'stroke-dasharray':`${3*k} ${3*k}`},gGuide) }
  if (sel.length!==1) return;
  const pl=sel[0], {product}=resolve(pl); if(!product) return; const bb=aabb(pl,product);
  const obstacles = S.wallRects.map(([x,y,w,h])=>({x0:x,x1:x+w,y0:y,y1:y+h}));
  for (const o of c.placements){ if(o.id===pl.id||!shown(o)) continue; const r=resolve(o); if(r.product) obstacles.push(aabb(o,r.product)) }
  const cx=pl.x, cy=pl.y, MAX=500, gg=el('g',{class:'guide'},gGuide);
  const near=(dir)=>{ let best=null;
    for (const o of obstacles){
      if (dir==='l' && o.x1<=bb.x0+.5 && o.y0<=cy && o.y1>=cy){ const d=bb.x0-o.x1; if(d<MAX&&(!best||d<best.d)) best={d,a:[o.x1,cy],b:[bb.x0,cy]} }
      if (dir==='r' && o.x0>=bb.x1-.5 && o.y0<=cy && o.y1>=cy){ const d=o.x0-bb.x1; if(d<MAX&&(!best||d<best.d)) best={d,a:[bb.x1,cy],b:[o.x0,cy]} }
      if (dir==='u' && o.y1<=bb.y0+.5 && o.x0<=cx && o.x1>=cx){ const d=bb.y0-o.y1; if(d<MAX&&(!best||d<best.d)) best={d,a:[cx,o.y1],b:[cx,bb.y0]} }
      if (dir==='d' && o.y0>=bb.y1-.5 && o.x0<=cx && o.x1>=cx){ const d=o.y0-bb.y1; if(d<MAX&&(!best||d<best.d)) best={d,a:[cx,bb.y1],b:[cx,o.y0]} } }
    return best };
  for (const dir of ['l','r','u','d']){ const n=near(dir); if(!n||n.d<1) continue;
    el('line',{x1:n.a[0],y1:n.a[1],x2:n.b[0],y2:n.b[1],'stroke-width':1.4*k,'stroke-dasharray':`${5*k} ${4*k}`},gg);
    const mx=(n.a[0]+n.b[0])/2, my=(n.a[1]+n.b[1])/2, txt=String(Math.round(n.d)), fs=12*k, w=(txt.length*7.6+10)*k, h=18*k;
    el('rect',{x:mx-w/2,y:my-h/2,width:w,height:h,rx:h/2},gg); const t=el('text',{x:mx,y:my,'font-size':fs},gg); t.textContent=txt }
}

/* ---------- snapping: flush to walls, align edges/centers with other items (Figma-style) ---------- */
function snapDelta(c, startBB, dx, dy, exclude){
  const k=scale(), T=8*k; S.snapLines=[];
  const bb={x0:startBB.x0+dx,x1:startBB.x1+dx,y0:startBB.y0+dy,y1:startBB.y1+dy}; bb.cx=(bb.x0+bb.x1)/2; bb.cy=(bb.y0+bb.y1)/2;
  const walls=S.wallRects.map(([x,y,w,h])=>({x0:x,x1:x+w,y0:y,y1:y+h}));
  const items=[]; for (const o of c.placements){ if(exclude.has(o.id)||!shown(o)) continue; const r=resolve(o); if(r.product) items.push(aabb(o,r.product)) }
  let bx=null, by=null;
  const tryX=(val,target,ref)=>{ const d=target-val; if(Math.abs(d)<=T && (!bx||Math.abs(d)<Math.abs(bx.d))) bx={d,x:target,ref} };
  const tryY=(val,target,ref)=>{ const d=target-val; if(Math.abs(d)<=T && (!by||Math.abs(d)<Math.abs(by.d))) by={d,y:target,ref} };
  const PAD=40;
  for (const w of walls){ // flush to wall faces the item actually faces
    if (w.y1>bb.y0-PAD && w.y0<bb.y1+PAD){ tryX(bb.x0,w.x1,w); tryX(bb.x1,w.x0,w) }
    if (w.x1>bb.x0-PAD && w.x0<bb.x1+PAD){ tryY(bb.y0,w.y1,w); tryY(bb.y1,w.y0,w) } }
  for (const o of items){ for (const a of ['x0','cx','x1']) for (const b of ['x0','cx','x1']) tryX(bb[a],o[b],o);
    for (const a of ['y0','cy','y1']) for (const b of ['y0','cy','y1']) tryY(bb[a],o[b],o) }
  const ndx=dx+(bx?bx.d:0), ndy=dy+(by?by.d:0);
  if (bx){ const y0=Math.min(bb.y0+(by?by.d:0),bx.ref.y0), y1=Math.max(bb.y1+(by?by.d:0),bx.ref.y1); S.snapLines.push([bx.x,y0,bx.x,y1]) }
  if (by){ const x0=Math.min(bb.x0+(bx?bx.d:0),by.ref.x0), x1=Math.max(bb.x1+(bx?bx.d:0),by.ref.x1); S.snapLines.push([x0,by.y,x1,by.y]) }
  return [ndx,ndy];
}

/* ---------- side panel ---------- */
function renderSide(c){
  const side=$('#side'), g=c.structure.geometry;
  if (UI.mode==='plan'){
    let tot=0; const rows=g.rooms.map(r=>{const a=area(r.polygon);tot+=a;return `<tr data-room="${esc(r.id)}"><td>${esc(r.name)}</td><td class="n">${a.toFixed(1)} m²</td></tr>`}).join('');
    const out=g.outdoor.reduce((s,o)=>s+area(o.polygon),0);
    side.innerHTML=`<div class="side-body">
      <div class="eyebrow">שטחים</div>
      <table><tbody>${rows}</tbody><tfoot>
        <tr><td>סה״כ פנים</td><td class="n">${tot.toFixed(1)} m²</td></tr>
        <tr class="sub"><td>מרפסות</td><td class="n">${out.toFixed(1)} m²</td></tr>
        <tr><td>סה״כ כולל מרפסות</td><td class="n">${(tot+out).toFixed(1)} m²</td></tr></tfoot></table>
      <div class="eyebrow">תצוגה</div>
      <div class="toggles">${[['names','שמות ומידות חדרים'],['dims','קווי מידה חיצוניים'],['grid','רשת 1 מ׳'],['builtins','צמודי קיר']].map(([k,l])=>`<label><input type="checkbox" data-view="${k}" ${UI.view[k]?'checked':''}> ${l}</label>`).join('')}</div>
      ${c.structure.underlay?underlayPanel(c.structure.underlay):''}
      <div id="modSlot"></div>
      ${c.structure.sources?.length?`<div class="eyebrow">מקורות</div><ol class="notes">${c.structure.sources.map(s=>`<li>${esc(s)}</li>`).join('')}</ol>`:''}</div>`;
    side.querySelectorAll('tr[data-room]').forEach(tr=>{ tr.onmouseenter=()=>hiRoom(tr.dataset.room,true); tr.onmouseleave=()=>hiRoom(tr.dataset.room,false) });
    side.querySelectorAll('[data-view]').forEach(i=>i.onchange=()=>{UI.view[i.dataset.view]=i.checked;saveUI();render()});
    wireUnderlayPanel(side); modPanels(c, side);
    return;
  }
  if (UI.mode==='3d'){ renderSide3d(c); modPanels(c, side); return }
  const keep=$('#sideBody')?.scrollTop||0;
  const tab=UI.sideTab; let body='';
  if (tab==='finishes'){ body=finishesHTML(c) }
  else if (tab==='layers'){
    body = LAYERS.map(l=>{ const st=UI.layers[l.id], n=c.placements.filter(p=>p.layer===l.id).length;
      return `<div class="layer"><div>${esc(l.name)}<small>${esc(l.desc)}${['builtin','furniture','decor'].includes(l.id)?` · ${n}`:''}</small></div>
        <button class="ico" data-vis="${l.id}" aria-pressed="${st.visible}" title="${st.visible?'הסתרה':'הצגה'}" aria-label="נראות: ${esc(l.name)}">${st.visible?I.eye:I.eyeOff}</button>
        ${l.lockable?`<button class="ico" data-lock="${l.id}" aria-pressed="${st.locked}" title="${st.locked?'פתיחת נעילה':'נעילה'}" aria-label="נעילה: ${esc(l.name)}">${st.locked?I.lock:I.unlock}</button>`
          :`<button class="ico" disabled title="${l.id==='structure'?'המבנה נעול תמיד':'אין מה לנעול'}" aria-label="נעול">${l.id==='structure'?I.lock:''}</button>`}</div>` }).join('')
      + `<p class="muted" style="margin-top:12px">שכבה נעולה מוצגת ואפשר לבחור את הפריטים שלה, אבל לא להזיז אותם.</p>`;
  } else {
    const q=UI.query.trim(), match=n=>!q||n.includes(q);
    const groups=new Map(); const order=[...g.rooms.map(r=>r.id),...g.outdoor.map(o=>o.id),'__none'];
    for (const pl of c.placements){ const r=resolve(pl); if(!r.product||!match(r.name)) continue; const k=roomOf(c,[pl.x,pl.y])?.id||'__none';
      (groups.get(k)||groups.set(k,[]).get(k)).push({pl,...r}) }
    const placedItemIds=new Set(c.placements.map(p=>p.itemId));
    const unplaced=all('items').filter(it=>it.homeSpaceId===c.space.id && !placedItemIds.has(it.id)).map(it=>({it,product:get('products',it.productId)})).filter(x=>x.product&&match(x.it.label||x.product.name));
    const roomName=id=>id==='__none'?'מחוץ לחדרים':(g.rooms.find(r=>r.id===id)||g.outdoor.find(o=>o.id===id))?.name;
    const inst=new Map(); all('items').forEach(i=>inst.set(i.productId,(inst.get(i.productId)||0)+1));
    body = dressedHTML() + blindsHTML(c) + `<div style="display:flex;gap:8px;margin-top:10px"><label class="search" style="flex:1">${I.search}<input id="q" type="search" placeholder="חיפוש פריט" value="${esc(UI.query)}" aria-label="חיפוש פריט"></label><button class="mini" id="newItem" type="button" title="פריט חדש במרכז התצוגה" style="padding:0 10px">${I.plus.replace('<svg','<svg width="13" height="13" style="fill:none;stroke:currentColor;stroke-width:1.8;vertical-align:-2px"')} חדש</button></div>`
      + order.filter(k=>groups.has(k)).map(k=>`<div class="grp"><span>${esc(roomName(k))}</span><span>${groups.get(k).length}</span></div><ul class="rows">${
        groups.get(k).sort((a,b)=>(a.pl.layer>b.pl.layer?1:a.pl.layer<b.pl.layer?-1:0)||a.name.localeCompare(b.name,'he')).map(({pl,product,name})=>{ const fp=footprint(pl,product), n=inst.get(product.id)||1;
          return `<li><button class="rowbtn" data-pick="${esc(pl.id)}" aria-current="${S.sel.has(pl.id)}"><span class="sw" style="background:${esc(product.color||'transparent')}"></span><span class="nm">${esc(name)}${n>1?` <span class="inst" title="${n} יחידות מאותו דגם">${I.comp.replace('<svg','<svg width="10" height="10"')}${n}</span>`:''}${pl.layer==='builtin'?' <span class="n">· מובנה</span>':pl.layer==='decor'?' <span class="n">· הלבשה</span>':''}${pl.parentId&&!pl._orphan?` <span class="n" title="מוצמד ל${esc(resolve(c.byId.get(pl.parentId)||{}).name)}">· מוצמד</span>`:''}${pl._ovr?' <span class="n" title="שונה בענף הזה">•</span>':''}</span><span class="n">${Math.round(fp.w)}×${Math.round(fp.d)}</span></button></li>` }).join('')}</ul>`).join('')
      + (c.store ? (c.placements.length?'':`<p class="muted">המחסן ריק: כל הפריטים של הבית משובצים בהדמיה הזו.</p>`) : `<div class="grp"><span>פריטים חדשים ולא משובצים</span><span>${unplaced.length?`<button class="linkbtn" type="button" data-store="1" title="לראות אותם אחד ליד השני">פתיחת המחסן</button> · `:''}${unplaced.length}</span></div>`
      + (unplaced.length ? unplaced.map(({it,product})=>`<div class="unplaced"><span class="sw" style="background:${esc(product.color||'transparent')}"></span><span class="nm">${esc(it.label||product.name)}</span><span class="n" style="font-family:var(--f-num);font-size:11px;color:var(--muted);direction:ltr">${Math.round(product.footprint.w)}×${Math.round(product.footprint.d)}</span><button class="mini" data-place="${esc(it.id)}">שיבוץ</button></div>`).join('')
        : `<p class="muted">כל הפריטים של הבית משובצים.</p>`));
    if (c.store) body = storeNoteHTML(c) + body;
  }
  side.innerHTML = `<div class="tabs" role="tablist"><button role="tab" data-tab="items" aria-selected="${tab==='items'}">פריטים</button><button role="tab" data-tab="finishes" aria-selected="${tab==='finishes'}">גימורים</button><button role="tab" data-tab="layers" aria-selected="${tab==='layers'}">שכבות</button></div><div class="side-body" id="sideBody">${body}</div>`;
  $('#sideBody').scrollTop=keep;
  side.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{UI.sideTab=b.dataset.tab;saveUI();render()});
  side.querySelectorAll('[data-vis]').forEach(b=>b.onclick=()=>{const l=UI.layers[b.dataset.vis];l.visible=!l.visible;saveUI();render()});
  side.querySelectorAll('[data-lock]').forEach(b=>b.onclick=()=>{const l=UI.layers[b.dataset.lock];l.locked=!l.locked;saveUI();render()});
  side.querySelectorAll('[data-pick]').forEach(b=>b.onclick=e=>{ const id=b.dataset.pick; if(isMod(e)||e.shiftKey){ S.sel.has(id)?S.sel.delete(id):S.sel.add(id); render() } else { S.sel=new Set([id]); render(); revealSel() } });
  side.querySelectorAll('[data-place]').forEach(b=>b.onclick=()=>placeItem(b.dataset.place)); bindStore(side); bindBlinds(side,c);
  $('#newItem')?.addEventListener('click', createItem); bindDressed(side);
  if (tab==='finishes') bindFinishes(side,c);
  if (tab==='items') modPanels(c, side);
  const q=$('#q'); if(q){ q.oninput=()=>{ UI.query=q.value; const pos=q.selectionStart; renderSide(current()); const n=$('#q'); n.focus(); n.setSelectionRange(pos,pos) } }
}

/* ---------- inspector ---------- */
function renderInspector(c){
  const box=$('#insp'); const sel=UI.mode!=='plan'?selPlacements(c):[];
  if (!sel.length && MODSEL && modInspector(c, box)) return;
  if (!sel.length && S.wallSel && UI.mode==='3d'){ renderWallInspector(c, box); return }
  if (!sel.length){ box.hidden=true; return }
  box.hidden=false;
  const focusId=document.activeElement?.closest?.('#insp')?document.activeElement.id:null;
  if (sel.length>1){
    const anyLocked=sel.some(p=>layerLocked(p.layer)), layers=new Set(sel.map(p=>p.layer));
    box.innerHTML=`<div class="insp-head" data-dockh="insp" title="דאבל־קליק לכיווץ / הרחבה"><h3>${sel.length} פריטים נבחרו</h3>${dockBtn('insp')}</div><div class="meta">גרירה של אחד מהם מזיזה את כולם</div>
      <div class="eyebrow" style="margin-top:4px">יישור</div>
      <div class="aligns">${[['l','aL','קצה מערבי'],['cx','aCx','מרכז אופקי'],['r','aR','קצה מזרחי'],['t','aT','קצה צפוני'],['cy','aCy','מרכז אנכי'],['b','aB','קצה דרומי']].map(([k,ic,t])=>`<button class="ico" data-align="${k}" title="${t}" aria-label="יישור: ${t}" ${anyLocked?'disabled':''}>${I[ic]}</button>`).join('')}</div>
      <label class="fld">שכבה<select id="f-layer" ${anyLocked?'disabled':''}>${layers.size>1?'<option value="">מעורב</option>':''}${['furniture','decor','builtin'].map(v=>`<option value="${v}" ${layers.size===1&&layers.has(v)?'selected':''}>${esc(LAYERS.find(l=>l.id===v).name)}</option>`).join('')}</select></label>
      ${anyLocked?`<p class="lockmsg">חלק מהפריטים בשכבה נעולה.</p>`:`<div class="acts"><button class="mini" id="a-rot" type="button">סיבוב 90°</button><button class="mini" id="a-dup" type="button">שכפול</button>${c.store?`<button class="mini danger${armed('del:'+[...S.sel].sort())?' armed':''}" id="a-del" type="button" title="מחיקה לגמרי מהבית (אפשר לבטל ב־⌘Z בסשן הזה)">${armed('del:'+[...S.sel].sort())?'לחיצה נוספת למחיקה':'מחיקה סופית'}</button>`:`<button class="mini danger" id="a-out" type="button" title="הפריט יוצא מההדמיה הזו ועובר למחסן (Delete)">העברה למחסן</button>`}</div>`}`;
    box.querySelectorAll('[data-align]').forEach(b=>b.onclick=()=>alignSel(b.dataset.align));
    $('#f-layer').onchange=e=>{ if(e.target.value) setLayer(e.target.value) };
    $('#a-rot')?.addEventListener('click',()=>rotateSel(90)); $('#a-dup')?.addEventListener('click',duplicateSel); $('#a-out')?.addEventListener('click',unplaceSel); bindDel();
    return;
  }
  const pl=sel[0], {item,product,raw,variant,name}=resolve(pl), fp=footprint(pl,product), locked=layerLocked(pl.layer);
  const room=roomOf(c,[pl.x,pl.y]), n=product?instancesOf(product.id).length:1, dis=locked?'disabled':'';
  const sym=product?.symbol||'rect', shape=product?.footprint?.shape||'rect';
  box.innerHTML=`<div class="insp-head" data-dockh="insp" title="דאבל־קליק לכיווץ / הרחבה"><h3>${esc(name)}</h3><span class="meta-room">${esc(room?.name||'מחוץ לחדרים')}</span>${dockBtn('insp')}</div>
    <div class="sec"><div class="sec-h"><span>${I.comp.replace('<svg','<svg width="12" height="12"')} דגם</span>${n>1?`<span class="badge" title="שינוי כאן מעדכן את כל היחידות">משותף ל-${n} יחידות</span>`:''}</div>
      <input class="lbl" id="p-name" value="${esc(product?.name||'')}" aria-label="שם הדגם" ${dis}>
      ${isBlind(product)?rollerCtlHTML(pl,product):''}${product?.curtain?tiebackHTML(product):''}${product?.decal?decalHTML(product):''}
      ${raw?.variants?.length>1?`<div class="seg2" role="group" aria-label="מצב הפריט" style="margin:8px 0">${raw.variants.map(v=>`<button type="button" data-variant="${esc(v.id)}" aria-pressed="${variant?.id===v.id}">${esc(v.name||v.id)}</button>`).join('')}</div>`:''}
      <div class="fields f4">
        <label>רוחב<input id="p-w" type="number" min="1" step="1" value="${Math.round(product?.footprint?.w||0)}" ${dis}></label>
        <label>עומק<input id="p-d" type="number" min="1" step="1" value="${Math.round(product?.footprint?.d||0)}" ${dis}></label>
        <label>גובה<input id="p-h" type="number" min="0" step="1" value="${product?.height??''}" placeholder="—" ${dis}></label>
        <label>צבע<input id="p-color" type="color" value="${esc(/^#[0-9a-f]{6}$/i.test(product?.color||'')?product.color:'#d9d4cc')}" ${dis}></label>
      </div>
      <div class="fields f2">
        <label>סמל<select id="p-sym" ${dis}>${SYMBOLS.map(([v,l])=>`<option value="${v}" ${v===sym?'selected':''}>${l}</option>`).join('')}</select></label>
        <label>צורה<select id="p-shape" ${dis}>${[['rect','מלבן'],['ellipse','אליפסה'],['pebble','מעוגל']].map(([v,l])=>`<option value="${v}" ${v===shape?'selected':''}>${l}</option>`).join('')}</select></label>
      </div>
      ${n>1&&!locked?`<button class="linkbtn" id="a-detach" type="button">ניתוק מהדגם: לשנות רק את היחידה הזו</button>`:''}
      ${product&&(product.light||product.category==='lighting'||sym==='light')?`<div class="fields f4" style="margin-top:10px">
        <label title="מקור אור בלילה">אור<input id="p-lon" type="checkbox" style="height:20px" ${product.light&&product.light.on!==false?'checked':''} ${dis}></label>
        <label title="עוצמה (קנדלה). מנורת תקרה ביתית: 20–40">עוצמה<input id="p-lint" type="number" min="0" step="5" value="${product.light?.intensity??25}" ${dis}></label>
        <label title="גובה הנורה מתחתית הפריט (ס״מ)">גובה נורה<input id="p-lz" type="number" step="1" value="${(Array.isArray(product.light?.at?.[0])?product.light.at[0][2]:product.light?.at?.[2])??10}" ${dis}></label>
        <label>גוון<input id="p-lcol" type="color" value="${esc(product.light?.color||'#ffd9a8')}" ${dis}></label></div>`:''}
      <details class="model3d" id="modelDet" ${UI.modelOpen?'open':''}><summary>מודל תלת־ממד · ${product?.mesh?'קובץ glTF'+(product?.model?.parts?' (גיבוי: מודל JSON)':''):product?.model?.parts?`מותאם, ${product.model.parts.length} חלקים`:'פשוט, לפי הסמל'}</summary>
        <textarea id="p-model" spellcheck="false" dir="ltr" placeholder='{"v":1,"size":[w,d,h],"materials":{},"parts":[]}' ${dis}>${esc(product?.model?JSON.stringify(product.model):'')}</textarea>
        <div class="acts"><button class="mini" id="p-model-save" type="button" ${dis}>שמירת מודל</button>${product?.model?`<button class="mini" id="p-model-copy" type="button">העתקה</button><button class="mini danger" id="p-model-clear" type="button" ${dis}>חזרה לסמל</button>`:''}</div>
        <p class="muted" id="p-model-msg" style="margin-top:6px">מודל JSON מחלקים פשוטים (קופסאות מעוגלות, גלילים, חומרים מספריית הגימורים). אפשר להדביק כאן מודל שנבנה בשיחה נפרדת.</p>
      </details>
    </div>
    <div class="sec"><div class="sec-h"><span>${c.store?'מיקום במחסן':'מיקום בהדמיה'}</span></div>
      <div class="fields">
        <label>X<input id="f-x" type="number" step="1" value="${Math.round(pl.x)}" ${dis}></label>
        <label>Y<input id="f-y" type="number" step="1" value="${Math.round(pl.y)}" ${dis}></label>
        <label>סיבוב°<input id="f-r" type="number" step="15" value="${Math.round(pl.rotation||0)}" ${dis}></label>
      </div>
      <div class="fields f2" style="margin-top:8px">
        <label title="המרחק מהרצפה לתחתית הפריט. ריק = אוטומטי (פריטים קטנים מונחים על מה שמתחתיהם)">גובה מהרצפה<input id="f-z" type="number" min="0" step="1" value="${pl.elev??''}" placeholder="אוטו׳" ${dis}></label>
        <label title="גובה עליון של הפריט מעל הרצפה">חלק עליון<input type="text" value="${pl.elev!=null&&product?.height?Math.round(pl.elev+product.height):'—'}" disabled></label>
      </div>
      ${c.store?'':`<label class="fld">שכבה<select id="f-layer" ${dis}>${['furniture','decor','builtin'].map(v=>`<option value="${v}" ${pl.layer===v?'selected':''}>${esc(LAYERS.find(l=>l.id===v).name)}</option>`).join('')}</select></label>`}
      <input class="lbl" id="f-label" value="${esc(item?.label||'')}" placeholder="כינוי ליחידה (לא חובה)" aria-label="כינוי ליחידה" ${dis}>
      ${c.store?'':attachHTML(c,pl)}
    </div>
    ${c.store?storeInspHTML(c):branchPlHTML(c,pl)}
    ${locked?`<p class="lockmsg">${I.lock.replace('<svg','<svg width="14" height="14" style="fill:none;stroke:currentColor;stroke-width:1.6"')} השכבה נעולה. <button id="unlockBtn" type="button">פתיחת נעילה</button></p>`
     :`<div class="acts"><button class="mini" id="a-rot" type="button">סיבוב 90°</button><button class="mini" id="a-dup" type="button" title="יחידה נוספת מאותו דגם">יחידה נוספת</button>${c.store?`<button class="mini danger${armed('del:'+[...S.sel].sort())?' armed':''}" id="a-del" type="button" title="מחיקה לגמרי מהבית (אפשר לבטל ב־⌘Z בסשן הזה)">${armed('del:'+[...S.sel].sort())?'לחיצה נוספת למחיקה':'מחיקה סופית'}</button>`:`<button class="mini danger" id="a-out" type="button" title="הפריט יוצא מההדמיה הזו ועובר למחסן (Delete)">העברה למחסן</button>`}</div>`}`;
  if (focusId){ const f=$('#'+focusId); f?.focus() }
  $('#unlockBtn')?.addEventListener('click',()=>{ UI.layers[pl.layer].locked=false; saveUI(); render() });
  box.querySelectorAll('[data-drop]').forEach(b=>b.onclick=()=>tx('גלילת וילון',()=>setDrop([pl.id],+b.dataset.drop)));
  $('#p-drop')?.addEventListener('change',e=>tx('גלילת וילון',()=>setDrop([pl.id],Math.round(+e.target.value)/100)));
  box.querySelectorAll('[data-variant]').forEach(b=>b.onclick=()=>{ if (b.dataset.variant!==variant?.id) tx('מצב פריט',()=>updatePlacement(pl.id,{variant:b.dataset.variant})) });
  if (c.store) $('#wh-place')?.addEventListener('click',()=>tx('שיבוץ פריט',()=>placeInRoom(pl.itemId,$('#wh-room').value)));
  else { bindAttach(c,pl); bindBranchPl(c,pl) }
  if (locked) return;
  [['f-x','x'],['f-y','y'],['f-r','rotation']].forEach(([id,k])=>{ const inp=$('#'+id); inp.onchange=()=>{ const v=Number(inp.value); if(!Number.isFinite(v)) return;
    updatePlacement(pl.id,{[k]:k==='rotation'?((v%360)+360)%360:v}) } });
  $('#f-z').onchange=e=>{ const raw=e.target.value.trim(); const v=raw===''?null:Math.max(0,Number(raw)); if(v!==null&&!Number.isFinite(v)) return; updatePlacement(pl.id,{elev:v}) };
  $('#f-layer')?.addEventListener('change',e=>setLayer(e.target.value));
  $('#f-label').onchange=async e=>{ const v=e.target.value.trim(); if(!item||(item.label||'')===v) return; await tx('כינוי',()=>write('items',{...item,label:v||null,updatedAt:nowIso()})) };
  const pUpd=patch=>raw&&tx('עריכת דגם',()=>write('products',productPatch(raw,variant,patch)));
  $('#p-name').onchange=e=>{ const v=e.target.value.trim(); if(v&&v!==product.name) pUpd({name:v}) };
  $('#p-w').onchange=e=>{ const v=Math.max(1,Number(e.target.value)); if(Number.isFinite(v)) pUpd({footprint:{...product.footprint,w:v}}) };
  $('#p-d').onchange=e=>{ const v=Math.max(1,Number(e.target.value)); if(Number.isFinite(v)) pUpd({footprint:{...product.footprint,d:v}}) };
  $('#p-h').onchange=e=>{ const v=e.target.value===''?null:Math.max(0,Number(e.target.value)); pUpd({height:v}) };
  $('#p-color').onchange=e=>pUpd({color:e.target.value});
  $('#p-sym').onchange=e=>pUpd({symbol:e.target.value});
  $('#p-shape').onchange=e=>pUpd({footprint:{...product.footprint,shape:e.target.value}});
  $('#a-detach')?.addEventListener('click',()=>detach(pl));
  const decalPatch=k=>{ const d={...raw.decal}, r=(d.h||1)/(d.w||1); d.w=Math.max(1,+(d.w*k).toFixed(1)); d.h=Math.max(1,+(d.w*r).toFixed(1));
    return {decal:d, footprint:{...raw.footprint, w:d.w}, height:d.h} };
  $('#d-w')?.addEventListener('change',e=>{ const v=Number(e.target.value); if(v>0) pUpd(decalPatch(v/raw.decal.w)) });
  $('#d-h')?.addEventListener('change',e=>{ const v=Number(e.target.value); if(v>0) pUpd(decalPatch(v/raw.decal.h)) });
  $('#d-op')?.addEventListener('change',e=>{ const v=Math.max(.05,Math.min(1,Number(e.target.value)/100)); pUpd({decal:{...raw.decal, opacity:v}}) });
  $('#d-mir')?.addEventListener('change',e=>pUpd({decal:{...raw.decal, mirror:e.target.checked}}));
  $('#d-cal')?.addEventListener('click',()=>{ const a=Number($('#d-cal-now').value), b=Number($('#d-cal-real').value); if(!(a>0&&b>0)){ toast('צריך שני מספרים: הגודל בתמונה והגודל במדידה'); return }
    pUpd(decalPatch(b/a)); toast(`המדבקה שונתה פי ${(b/a).toFixed(2)}`) });
  const tbPatch=()=>{ const C2={...raw.curtain}; if ($('#p-tb').checked) C2.tieback={...(raw.curtain.tieback||{w:9,len:35,color:'#f4f1e8',hook:'#f4f1e8'}), h:Number($('#p-tbh').value)||100}; else delete C2.tieback; return {curtain:C2} };
  ['p-tb','p-tbh'].forEach(id=>$('#'+id)?.addEventListener('change',()=>pUpd(tbPatch())));
  const lightPatch=()=>({ light:{ ...(product.light||{}), on:$('#p-lon').checked, intensity:Number($('#p-lint').value)||0, color:$('#p-lcol').value,
    at:(()=>{ const a=product.light?.at, z=Number($('#p-lz').value)||0; // several points (a rail of lamps): keep them all, change only their height
      return Array.isArray(a?.[0]) ? a.filter(Array.isArray).map(q=>[q[0]??0,q[1]??0,z]) : [a?.[0]??0, a?.[1]??0, z] })() } });
  ['p-lon','p-lint','p-lz','p-lcol'].forEach(id=>$('#'+id)?.addEventListener('change',()=>pUpd(lightPatch())));
  $('#modelDet')?.addEventListener('toggle',e=>{ UI.modelOpen=e.target.open });
  $('#p-model-save')?.addEventListener('click',()=>{ const raw=$('#p-model').value.trim(), msg=$('#p-model-msg');
    if(!raw){ pUpd({model:null}); return }
    let m; try { m=JSON.parse(raw) } catch(err){ msg.textContent='ה־JSON לא תקין: '+err.message; return }
    if(!Array.isArray(m.parts)||!Array.isArray(m.size)||m.size.length!==3){ msg.textContent='חסרים size (שלושה מספרים) או parts.'; return }
    const patch={model:m}; if(!product.height) patch.height=m.size[2]; pUpd(patch) });
  $('#p-model-copy')?.addEventListener('click',async()=>{ try { await navigator.clipboard.writeText(JSON.stringify(product.model,null,1)); toast('המודל הועתק') } catch { $('#p-model').select() } });
  $('#p-model-clear')?.addEventListener('click',()=>pUpd({model:null}));
  $('#a-rot').onclick=()=>rotateSel(90); $('#a-dup').onclick=duplicateSel; $('#a-out')?.addEventListener('click',unplaceSel); bindDel();
}

/* inspector: attach (child → host, host → its attached items, manual attach) */
function attachHTML(c,pl){ const H=pl.parentId&&!pl._orphan?c.byId.get(pl.parentId):null, kids=c.kids.get(pl.id)||[];
  let h='';
  if (H) h+=`<div class="att"><span>מוצמד ל: <b>${esc(resolve(H).name)}</b>${pl.byHostVariant?`<br><small class="muted" title="המיקום נשמר בנפרד לכל מצב של ${esc(resolve(H).name)}">מסודר לפי מצב השולחן${pl._hv?` · ${esc((resolve(H).raw?.variants||[]).find(v=>v.id===pl._hv)?.name||pl._hv)}`:''}</small>`:''}</span><button class="mini" id="att-off" type="button">ניתוק</button></div>`;
  if (kids.length) h+=`<div class="att"><span>${kids.length===1?'פריט אחד מוצמד':`${kids.length} פריטים מוצמדים`}</span><button class="mini" id="att-kids" type="button">בחירה</button></div>`;
  if (!H){ const skip=new Set([pl.id,...descendants(c,pl.id)]);
    const cands=c.placements.filter(h=>!skip.has(h.id)&&shown(h)&&resolve(h).product).map(h=>{ const bb=aabb(h,resolve(h).product); const dx=Math.max(bb.x0-pl.x,0,pl.x-bb.x1), dy=Math.max(bb.y0-pl.y,0,pl.y-bb.y1); return {h,d:Math.hypot(dx,dy)} })
      .filter(x=>x.d<=40).sort((a,b)=>a.d-b.d).slice(0,8);
    if (cands.length) h+=`<label class="fld">הצמדה ל…<select id="att-to"><option value="">—</option>${cands.map(({h})=>`<option value="${esc(h.id)}">${esc(resolve(h).name)}</option>`).join('')}</select></label>` }
  if (pl._orphan) h+=`<p class="muted">הפריט היה מוצמד לפריט שכבר לא בתכנית.</p>`;
  return h }
function bindAttach(c,pl){ if (layerLocked(pl.layer)) return;
  $('#att-off')?.addEventListener('click',()=>tx('ניתוק הצמדה',()=>attachTo(pl,null)));
  $('#att-kids')?.addEventListener('click',()=>{ S.sel=new Set(c.kids.get(pl.id)||[]); render() });
  $('#att-to')?.addEventListener('change',e=>{ if(e.target.value) tx('הצמדה',()=>attachTo(pl,e.target.value)) }) }
/* inspector: this item in a branch (override / branch-only / conflict) */
function branchPlHTML(c,pl){ if(!c.scen?.parentId) return ''; const P=get('scenarios',c.scen.parentId);
  if (!pl._own) return `<p class="muted br-note">מגיע מ"${esc(P?.name||'')}" ללא שינוי. עריכה כאן תשמור שינוי בענף הזה בלבד.</p>`;
  const conf=pl._conf==='changed'?'<span class="badge warn">שונה גם בענף האב</span>':pl._conf==='deleted'?'<span class="badge warn">נמחק בענף האב</span>':'';
  return `<div class="sec br"><div class="sec-h"><span>${pl._ovr?'שונה בענף הזה':'קיים רק בענף הזה'}</span>${conf}</div>
    <div class="acts">${pl._conf?`<button class="mini" id="br-keep" type="button">להשאיר את שלי</button>`:''}
      ${pl._ovr?`<button class="mini" id="br-revert" type="button">${pl._conf==='deleted'?'למחוק':'חזרה למצב של האב'}</button>`:''}
      <button class="mini" id="br-apply" type="button">החלה על "${esc(P?.name||'')}"</button></div></div>` }
function bindBranchPl(c,pl){ $('#br-keep')?.addEventListener('click',()=>keepMine(pl)); $('#br-revert')?.addEventListener('click',()=>revertPl(pl)); $('#br-apply')?.addEventListener('click',()=>applyPlToParent(pl)) }
/* dressed / clean house: visibility of the decor layer */
const dressedHTML=()=>`<div class="seg2 dressed" role="group" aria-label="הלבשה"><button type="button" data-dress="1" aria-pressed="${layerVisible('decor')}">בית מולבש</button><button type="button" data-dress="0" aria-pressed="${!layerVisible('decor')}">בית נקי</button></div>`;
function bindDressed(root){ root.querySelectorAll('[data-dress]').forEach(b=>b.onclick=()=>{ UI.layers.decor.visible=b.dataset.dress==='1'; saveUI(); render() }) }

/* ---------- actions ---------- */
async function updatePlacement(id,patch){ const p=current().byId.get(id); if(!p) return; await savePl(p,patch) }
function revealSel(){ const c=current(), sel=selPlacements(c); if(!sel.length||!VB) return; const pl=sel[0];
  const m=VB.w*.08; if (pl.x<VB.x+m||pl.x>VB.x+VB.w-m||pl.y<VB.y+m||pl.y>VB.y+VB.h-m){ VB.x=pl.x-VB.w/2; VB.y=pl.y-VB.h/2; applyVB() } }
function editable(list){ const locked=list.filter(p=>layerLocked(p.layer));
  if (locked.length){ toast(`השכבה "${LAYERS.find(l=>l.id===locked[0].layer)?.name}" נעולה. פתח אותה בלשונית שכבות.`); return false } return list.length>0 }
async function rotateSel(deg){ const c=current(), sel=selPlacements(c); if(!editable(sel)) return;
  for (const p of topLevel(c,sel)) await updatePlacement(p.id,{rotation:(((p.rotation||0)+deg)%360+360)%360}) }
async function setLayer(layer){ const sel=selPlacements(current()); if(!editable(sel)) return;
  if (!layerVisible(layer)){ UI.layers[layer].visible=true }
  if (layerLocked(layer)){ UI.layers[layer].locked=false; toast(`פתחתי את הנעילה של "${LAYERS.find(l=>l.id===layer).name}" כדי שתוכל להמשיך לערוך`) }
  saveUI(); for (const p of sel) if(p.layer!==layer) await updatePlacement(p.id,{layer}) }
async function alignSel(kind){ const c=current(), sel=topLevel(c,selPlacements(c)); if(!editable(sel)) return;
  const bbs=sel.map(p=>({p,bb:aabb(p,resolve(p).product)})), u=union(bbs.map(x=>x.bb));
  for (const {p,bb} of bbs){ let x=p.x, y=p.y;
    if(kind==='l') x+=u.x0-bb.x0; if(kind==='r') x+=u.x1-bb.x1; if(kind==='cx') x+=u.cx-bb.cx;
    if(kind==='t') y+=u.y0-bb.y0; if(kind==='b') y+=u.y1-bb.y1; if(kind==='cy') y+=u.cy-bb.cy;
    if (x!==p.x||y!==p.y) await updatePlacement(p.id,{x:Math.round(x*10)/10,y:Math.round(y*10)/10}) } }
// a duplicated host takes its attached items along, re-pointed at the copy; a duplicated child stays on the same host
async function duplicateSel(){ const c=current(), sel=selPlacements(c); if(!editable(sel)) return; const t=nowIso(), next=new Set(), map=new Map();
  if (c.store){ for (const pl of sel){ const {item}=resolve(pl); if(item) await write('items',{...item,id:newId('it'),label:null,createdAt:t,updatedAt:t}) }
    render(); toast(sel.length>1?`נוספו ${sel.length} יחידות למחסן`:'נוספה למחסן יחידה נוספת מאותו דגם'); return }
  const dupOne=async (pl, fields)=>{ const {item}=resolve(pl); if(!item) return null;
    const it={...item,id:newId('it'),label:null,createdAt:t,updatedAt:t};
    const np=cleanRow({...rowFields(pl._r),...fields,id:newId('pl'),scenarioId:c.scen.id,itemId:it.id,schemaVersion:SCHEMA_VERSION,createdAt:t,updatedAt:t});
    await write('items',it); await write('placements',np); map.set(pl.id,np.id); return np };
  for (const pl of topLevel(c,sel)){ const H=pl.parentId&&!pl._orphan&&c.byId.get(pl.parentId);
    const np=await dupOne(pl, H ? {...toLocal(H,pl.x+20,pl.y+20,pl.rotation), parentId:H.id, byHostVariant:null} : {x:pl.x+20,y:pl.y+20,rotation:pl.rotation,parentId:null}); if(!np) continue; next.add(np.id);
    for (const kid of descendants(c,pl.id)){ const k=c.byId.get(kid); await dupOne(k, {parentId:map.get(k.parentId)}) } }
  S.sel=next; render(); toast(next.size>1?`נוצרו ${next.size} יחידות נוספות`:'נוצרה יחידה נוספת מאותו דגם') }
// removing a host detaches what was attached to it: those items stay where they are
async function unplaceSel(){ const c=current(), sel=selPlacements(c); if(c.store||!editable(sel)) return; const ids=new Set(sel.map(p=>p.id));
  for (const p of sel) for (const kid of c.kids.get(p.id)||[]) if (!ids.has(kid)){ const k=c.byId.get(kid); await savePl(k,{x:k.x,y:k.y,rotation:k.rotation,parentId:null}) }
  for (const p of sel) await removeEff(c.scen.id, p.id); S.sel.clear(); render();
  toast(sel.length>1?`${sel.length} פריטים הועברו למחסן`:`"${resolve(sel[0]).name}" הועבר למחסן`, {label:'ביטול (⌘Z)', run:undo}) }
async function detach(pl){ const {item,raw:product}=resolve(pl); if(!item||!product) return; const t=nowIso();
  const np={...structuredClone(product),id:newId('pr'),name:`${product.name} (עותק)`,createdAt:t,updatedAt:t,source:{...(product.source||{}),detachedFrom:product.id}};
  await write('products',np); await write('items',{...item,productId:np.id,updatedAt:t}); toast('היחידה נותקה. עכשיו יש לה דגם משלה.') }
async function placeItem(itemId){ const it=get('items',itemId), product=it&&get('products',it.productId), c=current(); if(!product||!c.scen) return;
  const layer=defaultLayer(product); UI.layers[layer].locked=false; UI.layers[layer].visible=true; saveUI();
  const t=nowIso(), cx=VB?VB.x+VB.w/2:0, cy=VB?VB.y+VB.h/2:0;
  const pl={id:newId('pl'),schemaVersion:SCHEMA_VERSION,createdAt:t,updatedAt:t,scenarioId:c.scen.id,itemId,layer,x:Math.round(cx),y:Math.round(cy),rotation:0,mirror:false,overrides:{}};
  await write('placements',pl); S.sel=new Set([pl.id]); render(); toast('הפריט שובץ במרכז התצוגה. גרור אותו למקום.') }
const DROPS=[[0,'למעלה'],[0.5,'חצי'],[1,'למטה']], DRAWS=[[0,'פתוח'],[0.5,'חצי'],[1,'סגור']];
/* wall decal (sticker, poster, mural): size with the aspect locked, opacity, mirror, and calibration by one real measurement */
function decalHTML(p){ const d=p.decal;
  return `<div class="sec-h" style="margin-top:6px"><span>מדבקת קיר</span><span class="n">${d.ppc?`${d.ppc} פיקסלים לס״מ`:''}</span></div>
    <div class="fields f4"><label title="רוחב התמונה (ס״מ); הגובה משתנה באותו יחס">רוחב<input id="d-w" type="number" min="1" step="0.5" value="${+(+d.w).toFixed(1)}"></label>
      <label>גובה<input id="d-h" type="number" min="1" step="0.5" value="${+(+d.h).toFixed(1)}"></label>
      <label title="אטימות 0–100%">אטימות<input id="d-op" type="number" min="5" max="100" step="5" value="${Math.round((d.opacity??1)*100)}"></label>
      <label title="היפוך אופקי">היפוך<input id="d-mir" type="checkbox" style="height:20px" ${d.mirror?'checked':''}></label></div>
    <div class="fields f2" style="margin-top:6px"><label title="גודל של פרט אחד כפי שהוא מוצג עכשיו (למשל רוחב פרפר), בס״מ">פרט בתמונה<input id="d-cal-now" type="number" min="0.5" step="0.5" placeholder="ס״מ"></label>
      <label title="אותו פרט, כפי שמדדת על הקיר">במדידה<input id="d-cal-real" type="number" min="0.5" step="0.5" placeholder="ס״מ"></label></div>
    <button class="linkbtn" id="d-cal" type="button" style="margin:4px 0 8px">כיול לפי מדידה: שינוי גודל כל המדבקה סביב מרכזה</button>` }
function tiebackHTML(product){ const tb=product.curtain?.tieback;
  return `<div class="fields f2" style="margin:2px 0 8px"><label title="פתוח = הווילון נאסף בחבק בצד">חבק<input id="p-tb" type="checkbox" style="height:20px" ${tb?'checked':''}></label>
    <label title="גובה החבק מהרצפה (ס״מ)">גובה חבק<input id="p-tbh" type="number" step="1" value="${tb?.h??100}" ${tb?'':'disabled'}></label></div>` }
function rollerCtlHTML(pl, product){ const d=product._drop??1, cur=!!product.curtain;
  return `<div class="seg2" role="group" aria-label="${cur?'וילון':'גלילה'}" style="margin:8px 0 4px">${(cur?DRAWS:DROPS).map(([v,l])=>`<button type="button" data-drop="${v}" aria-pressed="${Math.abs(d-v)<.01}">${l}</button>`).join('')}</div>
    <label class="fld" style="margin-bottom:6px">${cur?`סגירה · ${Math.round(d*100)}%`:`גלילה · ${Math.round(d*100)}% למטה`}<input id="p-drop" dir="ltr" type="range" min="0" max="100" step="5" value="${Math.round(d*100)}" style="width:100%"></label>` }
/* all blinds in view (room in walk / everything in overview and design) */
function blindsHTML(c){ const n=c.placements.filter(p=>isBlind(resolve(p).product)).length; if(!n) return '';
  return `<div class="eyebrow">וילונות · ${n}</div><div class="seg2" role="group" aria-label="כל הוילונות">${DRAWS.map(([v,l])=>`<button type="button" data-alldrop="${v}" title="${['וילונות פתוחים, גלילה למעלה','באמצע','וילונות סגורים, גלילה למטה'][v*2]}">הכל ${l}</button>`).join('')}</div>` }
function bindBlinds(root,c){ root.querySelectorAll('[data-alldrop]').forEach(b=>b.onclick=()=>tx('גלילת וילונות',()=>setDrop(c.placements.filter(p=>isBlind(resolve(p).product)).map(p=>p.id),+b.dataset.alldrop))) }
/* permanent delete (store only): the item, its placements in every scenario, and the product when no other item uses it */
function bindDel(){ const b=$('#a-del'); if(!b) return; const key='del:'+[...S.sel].sort();
  b.onclick=()=>confirmClick(key, ()=>deleteForever([...S.sel]), b, 'לחיצה נוספת למחיקה') }
async function deleteForever(pids){ const c=current(); if(!c.store) return; const items=pids.map(id=>c.byId.get(id)?.itemId).filter(Boolean); if(!items.length) return;
  const names=items.map(id=>{ const it=get('items',id); return it?.label||get('products',it?.productId)?.name||'פריט' }); let other=0;
  await tx('מחיקה סופית', async()=>{ const gone=new Set(items);
    for (const r of [...S.rows.placements.values()]) if (gone.has(r.itemId)){ other++; await del('placements',r.id) }
    for (const id of items){ const it=get('items',id); if(!it) continue; await del('items',id);
      if (it.productId && !all('items').some(x=>x.productId===it.productId)) await del('products',it.productId) }
    if (UI.whPos){ const w={...UI.whPos}; items.forEach(id=>delete w[id]); UI.whPos=w; saveUI() } });
  S.sel.clear(); render();
  toast(`${items.length>1?`${items.length} פריטים נמחקו`:`"${names[0]}" נמחק`}${other?` (כולל ${other} מיקומים בהדמיות אחרות)`:''}`, {label:'ביטול (⌘Z)', run:undo}) }
/* store: banner, toggle, and placing an item into a room of the home at a free spot */
function storeNoteHTML(c){ const n=c.placements.length, moved=Object.keys(UI.whPos||{}).length;
  return `<div class="store-note"><span><b>מחסן</b> · ${n===1?'פריט אחד':`${n} פריטים`} לא משובצים</span><span>${moved?`<button class="linkbtn" type="button" data-store-reset="1" title="לסדר מחדש בשורות לפי קטגוריה">סידור</button> · `:''}<button class="mini" type="button" data-store="0">חזרה לבית</button></span></div>` }
function setStore(on){ UI.store=on; S.sel.clear(); S.wallSel=null; saveUI(); render(); requestAnimationFrame(()=>requestAnimationFrame(()=>{ if (UI.mode==='3d') V3?.reset() })) }
function bindStore(root){ root.querySelectorAll('[data-store]').forEach(b=>b.onclick=()=>setStore(b.dataset.store==='1'));
  root.querySelectorAll('[data-store-reset]').forEach(b=>b.onclick=()=>{ UI.whPos={}; saveUI(); render() }) }
function freeSpot(h, room, fp){ const g=h.structure.geometry, poly=room.polygon, M=4;
  const obst=[...h.placements.filter(p=>!(p.parentId&&!p._orphan)).map(p=>{ const r=resolve(p); return r.product?aabb(p,r.product):null }).filter(Boolean),
    ...g.walls.map(w=>({x0:w.rect[0],y0:w.rect[1],x1:w.rect[0]+w.rect[2],y1:w.rect[1]+w.rect[3]}))];
  const xs=poly.map(p=>p[0]), ys=poly.map(p=>p[1]), [lx,ly]=room.labelAt||[(Math.min(...xs)+Math.max(...xs))/2,(Math.min(...ys)+Math.max(...ys))/2];
  let best=null;
  for (let x=Math.min(...xs)+fp.w/2+M; x<=Math.max(...xs)-fp.w/2-M; x+=5) for (let y=Math.min(...ys)+fp.d/2+M; y<=Math.max(...ys)-fp.d/2-M; y+=5){
    const b=aabbAt(x,y,0,fp); if (![[b.x0,b.y0],[b.x1,b.y0],[b.x0,b.y1],[b.x1,b.y1],[x,y]].every(pt=>inPoly(pt,poly))) continue;
    if (obst.some(o=>o.x0<b.x1+M && o.x1>b.x0-M && o.y0<b.y1+M && o.y1>b.y0-M)) continue;
    const d=Math.hypot(x-lx,y-ly); if (!best||d<best.d) best={x,y,d} }
  return best || {x:lx, y:ly, crowded:true} }
async function placeInRoom(itemId, roomId){ const h=homeCtx(), it=get('items',itemId), product=it&&get('products',it.productId); if(!product||!h.scen) return;
  const room=[...h.structure.geometry.rooms,...h.structure.geometry.outdoor].find(r=>r.id===roomId); if(!room) return;
  const spot=freeSpot(h, room, product.footprint||{w:40,d:40}), layer=defaultLayer(product), t=nowIso();
  const pl={id:newId('pl'),schemaVersion:SCHEMA_VERSION,createdAt:t,updatedAt:t,scenarioId:h.scen.id,itemId,layer,x:Math.round(spot.x),y:Math.round(spot.y),rotation:0,mirror:false,overrides:{}};
  await write('placements',pl); UI.lastRoom=roomId; if (UI.whPos?.[itemId]){ const w={...UI.whPos}; delete w[itemId]; UI.whPos=w } saveUI(); S.sel.clear(); render();
  toast(`"${it.label||product.name}" שובץ ב${room.name}${spot.crowded?' (אין שם מקום פנוי, הוא במרכז החדר)':''}`, {label:'מעבר לחדר', run:()=>{ UI.store=false; UI.layers[layer].visible=true; saveUI(); S.sel=new Set([pl.id]); render();
    requestAnimationFrame(()=>requestAnimationFrame(()=>{ if (UI.mode==='3d') V3?.moveTo(pl.x,pl.y); else revealSel() })) }}) }
function storeInspHTML(c){ const rooms=[...c.home.geometry.rooms,...c.home.geometry.outdoor], cur=UI.lastRoom;
  return `<div class="sec"><div class="sec-h"><span>שיבוץ בבית</span></div>
    <div class="fields f2"><label>לאיזה חדר?<select id="wh-room">${rooms.map(r=>`<option value="${esc(r.id)}" ${r.id===cur?'selected':''}>${esc(r.name)}</option>`).join('')}</select></label>
    <label>&nbsp;<button class="mini" id="wh-place" type="button" style="height:32px">שיבוץ</button></label></div>
    <p class="muted" style="margin-top:6px">הפריט ייכנס למקום פנוי בחדר, בהדמיה "${esc(c.scen?.name||'')}". משם גוררים אותו למקום המדויק.</p></div>` }
async function createItem(){ const c=current(); if(!c.scen) return; const t=nowIso();
  UI.layers.furniture.locked=false; UI.layers.furniture.visible=true; saveUI();
  const pr={id:newId('pr'),schemaVersion:SCHEMA_VERSION,createdAt:t,updatedAt:t,name:'פריט חדש',category:'other',kind:'custom',defaultLayer:'furniture',footprint:{shape:'rect',w:60,d:60},height:null,symbol:'rect',color:null,images:[],sourceUrl:null,notes:null};
  const it={id:newId('it'),schemaVersion:SCHEMA_VERSION,createdAt:t,updatedAt:t,productId:pr.id,label:null,homeSpaceId:c.space.id,notes:null};
  const pl={id:newId('pl'),schemaVersion:SCHEMA_VERSION,createdAt:t,updatedAt:t,scenarioId:c.scen.id,itemId:it.id,layer:'furniture',x:Math.round(VB.x+VB.w/2),y:Math.round(VB.y+VB.h/2),rotation:0,mirror:false,overrides:{}};
  await write('products',pr); await write('items',it); await write('placements',pl); S.sel=new Set([pl.id]); render();
  setTimeout(()=>{ const n=$('#p-name'); n?.focus(); n?.select() },60) }
async function exportBundle(){ closePop(); if(!S.downloads) return;
  const bundle={format:'spaces-bundle',schemaVersion:SCHEMA_VERSION,exportedAt:nowIso(),tables:Object.fromEntries([...TABLES,...MODS.map(m=>modTable(m.id))].map(t=>[t,all(t)]))};
  try{ const r=await S.downloads.save({filename:`spaces-export-${nowIso().slice(0,10)}.json`,data:JSON.stringify(bundle,null,1)}); if(r?.status==='saved') toast('הקובץ נשמר') }
  catch(e){ if(!['declined','cancelled'].includes(e?.code)) toast('הייצוא לא הצליח') } }

const wrapTx=(label,fn)=>(...a)=>tx(label,()=>fn(...a));
updatePlacement=wrapTx('עריכת מיקום',updatePlacement); rotateSel=wrapTx('סיבוב',rotateSel); setLayer=wrapTx('שינוי שכבה',setLayer);
alignSel=wrapTx('יישור',alignSel); duplicateSel=wrapTx('שכפול',duplicateSel); unplaceSel=wrapTx('הוצאה מהתכנית',unplaceSel);
detach=wrapTx('ניתוק מהדגם',detach); placeItem=wrapTx('שיבוץ פריט',placeItem); createItem=wrapTx('פריט חדש',createItem); forkScenario=wrapTx('פיצול הדמיה',forkScenario);

/* ---------- 3D mode ---------- */
let V3=null, V3loading=false;
function ensure3d(){
  if (V3 || V3loading) return; V3loading=true;
  const go=()=>{ try {
      V3=window.Spaces3DFactory($('#view3d'), {
        isSelected:id=>S.sel.has(id),
        onSelect:(id,add)=>{ if(modPick(id)) return; MODSEL=null; if(id) S.wallSel=null; if(!id){ if(!add){ S.sel.clear(); S.wallSel=null } } else if(add){ S.sel.has(id)?S.sel.delete(id):S.sel.add(id) } else S.sel=new Set([id]); render() },
        onWall:face=>{ S.sel.clear(); S.wallSel=face; render() },
        onMove:(id,x,y,alt)=>{ const p=current().byId.get(id); if(!p) return; tx('הזזה',()=>dropPl(p,x,y,alt)) },
        familyOf:id=>{ const c=current(); return descendants(c,id) },
        onWiden:id=>widen(id),
        onCamera:cam=>drawMiniCam(cam),
        onNudge:mv=>grabNudge(mv),
        onInteract:()=>cmpLead(0), onCamSync:cs=>cmpSync(0,cs),
        onFps:f=>{ const el=$('#fps3'); if(el) el.textContent=`${f} פריימים לשנייה${f<15?' · איטי':''}` },
        onError:err=>toast('תקלה בתלת־ממד: '+(err?.message||err)),
      });
      $('#loading3d').remove(); render(); if (S.pendingFocus){ const p=S.pendingFocus; S.pendingFocus=null; whenRendered(()=>focusSel(p.prefer)) }
    } catch(err){ $('#loading3d').textContent='התלת־ממד לא נטען בדפדפן הזה (נדרש WebGL).'; console.error(err) } };
  if (window.Spaces3DFactory) go(); else window.addEventListener('spaces3d-ready', go, {once:true});
  setTimeout(()=>{ if(!V3) $('#loading3d') && ($('#loading3d').textContent='טעינת ספריית התלת־ממד נכשלה. רענן את הדף.') }, 15000);
}
/* ---------- day / night: one switch for the 3D sky and the app theme ---------- */
const THEME_KEY='spaces.theme';
let THEME=(()=>{ try { return localStorage.getItem(THEME_KEY) } catch { return null } })();
const sysNight=()=>{ try { return matchMedia('(prefers-color-scheme: dark)').matches } catch { return false } };
const isNight=()=>THEME ? THEME==='night' : sysNight();
const SUN_ICON='<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="3.6"/><path d="M10 1.8v2.2M10 16v2.2M1.8 10H4M16 10h2.2M4.2 4.2l1.6 1.6M14.2 14.2l1.6 1.6M4.2 15.8l1.6-1.6M14.2 5.8l1.6-1.6"/></svg>';
const MOON_ICON='<svg viewBox="0 0 20 20"><path d="M15.8 12.6A6.6 6.6 0 0 1 7.4 4.2a6.6 6.6 0 1 0 8.4 8.4Z"/><path d="M14.5 3.2v2.2M13.4 4.3h2.2" /></svg>';
function applyTheme(){ const night=isNight(); document.documentElement.dataset.theme=night?'dark':'light';
  const b=$('#themeBtn'); if(b){ b.innerHTML=night?MOON_ICON:SUN_ICON; b.setAttribute('aria-label',night?'מעבר ליום':'מעבר ללילה'); b.title=night?'לילה · לחיצה למעבר ליום':'יום · לחיצה למעבר ללילה' }
  V3?.setSky(night?'night':'day') }
function toggleTheme(){ THEME=isNight()?'day':'night'; try { localStorage.setItem(THEME_KEY,THEME) } catch {} applyTheme(); render() }
try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change',()=>{ if(!THEME){ applyTheme(); render() } }) } catch {}

/* ---------- focus: the camera follows the selected item, else the selected room ---------- */
function focusTarget(){ const c=current(), sel=topLevel(c,selPlacements(c)); if(sel.length) return {item:sel[0].id}; if(UI.roomSel && !c.store) return {room:UI.roomSel}; return null }
function focusSel(prefer){ if(UI.mode!=='3d') return false; if(!V3){ S.pendingFocus={prefer}; return false } const t=focusTarget(); if(!t) return false;
  return t.item ? V3.focusItem(t.item,{prefer}) : V3.focusRoom(t.room,{dir:prefer?[-prefer[0],-prefer[1]]:null}) }
function switchView3d(v){ if(v===UI.view3d) return; const prefer=V3?V3.heading().map(x=>-x):null, t=focusTarget();
  UI.view3d=v; saveUI(); V3?.setView(v,{carry:!t}); if(t) whenRendered(()=>focusSel(prefer)); else render() }
/* ---------- grab mode (G): the movement keys move the selected item in 3D ---------- */
let grabTx=null;
function setGrab(on,silent){ if(on){ const sel=selPlacements(current()); if(!sel.length){ toast('בחר פריט כדי להזיז אותו במקלדת'); return } if(!editable(sel)) return }
  V3?.setGrab(on); grabTx=null; renderGrabChip(); if(!silent && on) toast('מצב הזזה: W A S D להזזה, R / F לגובה, Q / E לסיבוב') }
function renderGrabChip(){ let el=$('#grabChip'); const on=!!V3?.grab && UI.mode==='3d';
  if(!on){ el?.remove(); return } if(!el){ el=document.createElement('div'); el.id='grabChip'; el.className='card grabchip'; $('#app').appendChild(el) }
  const p=selPlacements(current())[0], nm=p?resolve(p).name:'';
  el.innerHTML=`<b>מצב הזזה</b><span>${esc(nm)}</span><span class="muted">5 ס״מ · <kbd>Shift</kbd> 1 · <kbd>⌥</kbd> 25</span><span class="muted"><kbd>G</kbd> / <kbd>Esc</kbd> ליציאה</span>` }
// key repeats within 600 ms join one undo step
let grabQ=Promise.resolve();
const grabNudge=mv=>{ grabQ=grabQ.then(()=>grabNudge1(mv)).catch(err=>console.error(err)) };
async function grabNudge1(mv){ const c=current(), sel=topLevel(c,selPlacements(c)); if(!sel.length){ setGrab(false); return } if(!editable(sel)) return;
  const now=Date.now(), apply=async()=>{ for(const p0 of sel){ const p=current().byId.get(p0.id)||p0, patch={};
      if(mv.dx||mv.dy){ patch.x=Math.round((p.x+mv.dx)*10)/10; patch.y=Math.round((p.y+mv.dy)*10)/10 }
      if(mv.dz){ patch.elev=Math.max(0,Math.round(((p.elev??V3?.baseOf(p.id)??0)+mv.dz)*10)/10) }
      if(mv.drot) patch.rotation=(((p.rotation||0)+mv.drot)%360+360)%360;
      await updatePlacement(p.id,patch) } };
  if(grabTx && now-grabTx.t<600 && H.undo.at(-1)===grabTx.entry){ grabTx.t=now; const n0=H.undo.length; await tx('הזזה במקלדת',apply);
    if(H.undo.length>n0){ const e=H.undo.pop(); grabTx.entry.ch.push(...e.ch) } }
  else { await tx('הזזה במקלדת',apply); grabTx={t:now,entry:H.undo.at(-1)} }
  renderGrabChip() }
/* dev / sharing aid: V3 focus from the console or a URL hash (#mode=3d&view=walk&room=…&item=…) */
function applyFocus({item,room,view,mode}={}){ if(item){ S.sel=new Set([item]) } if(room){ UI.roomSel=room } if(view) UI.view3d=view; saveUI();
  if(mode && mode!==UI.mode){ setMode(mode); return } whenRendered(()=>{ if(UI.mode==='3d') focusSel(null) }) }
async function saveView(){ const c=current(), t=focusTarget(); if(!t) return;
  const nm=t.item?resolve(c.byId.get(t.item)).name:[...c.structure.geometry.rooms,...c.structure.geometry.outdoor].find(r=>r.id===t.room)?.name||'תצוגה';
  const name=prompt('שם לתצוגה:', nm); if(!name?.trim()) return; closePop();
  await write('views',{id:newId('vw'), name:name.trim(), spaceId:UI.spaceId, scenarioId:UI.scenarioId, mode:UI.mode, view:UI.view3d, room:UI.roomSel||null, item:t.item||null, createdAt:nowIso()});
  toast('התצוגה נשמרה בתפריט ⋯') }
function openView(v, fromChat){ if(v.spaceId && v.spaceId!==UI.spaceId){ UI.spaceId=v.spaceId; HOME=null } if(v.scenarioId) UI.scenarioId=v.scenarioId; UI.store=false;
  S.sel=new Set(v.item?[v.item]:[]); applyFocus({room:v.room||undefined, view:v.view, mode:v.mode});
  if(fromChat) toast('התצוגה עודכנה מצ׳אט') }
window.SpacesFocus={ focus:applyFocus, state:()=>({mode:UI.mode,view:UI.view3d,camera:V3?.camera?.()||null,roomSel:UI.roomSel||null,sel:[...S.sel],grab:!!V3?.grab}),
  link:()=>{ const t=focusTarget(), q=new URLSearchParams({space:UI.spaceId||'',scenario:UI.scenarioId||'',mode:UI.mode,view:UI.view3d}); if(UI.roomSel) q.set('room',UI.roomSel); if(t?.item) q.set('item',t.item); return location.href.split('#')[0]+'#'+q } };
/* ---------- compare mode (3D): 2–4 scenarios side by side on one shared camera ----------
   Pane 0 is the main 3D view (the current scenario, editable); panes 1+ are extra 3D instances (read-only).
   The pane the user touches (pointer / wheel) leads; the others copy its exact camera every frame it changes.
   Not persisted: it is a working mode, closed by leaving 3D, the store or the "סגירה" button. */
const CMP_MAX=4;
S.cmp={on:false, others:[], hl:true, leader:0, list:false};
const CMP_P=[]; // runtime panes 1..n-1: {scId, cell, el, V}
let cmpGrid=null;
function cmpEligible(c){ return !c.store && (c.scens||[]).length>1 }
function cmpIds(c){ const ids=[c.scen.id]; for (const id of S.cmp.others) if (!ids.includes(id) && c.scens.some(s=>s.id===id)) ids.push(id); return ids.slice(0,CMP_MAX) }
function cmpDefaultOther(c, taken){ const free=c.scens.filter(s=>!taken.includes(s.id)); if(!free.length) return null;
  const par=c.scen.parentId && free.find(s=>s.id===c.scen.parentId); if (par) return par.id;
  const kids=free.filter(s=>s.parentId===c.scen.id).sort((a,b)=>(b.updatedAt||'').localeCompare(a.updatedAt||'')); if (kids.length) return kids[0].id;
  return free.sort((a,b)=>(b.updatedAt||'').localeCompare(a.updatedAt||''))[0].id }
function startCompare(){ const c=current(); if(!cmpEligible(c)) return; const o=cmpDefaultOther(c,[c.scen.id]); if(!o) return;
  S.cmp={on:true, others:[o], hl:S.cmp.hl, leader:0, list:false}; whenRendered(cmpInitialFocus) }
function stopCompare(){ S.cmp.on=false; S.cmp.list=false; cmpTeardown(); render() }
function cmpTeardown(){ for (const p of CMP_P.splice(0)) { try { p.V?.dispose() } catch {} p.cell?.remove() }
  if (cmpGrid){ const v=$('#view3d'); $('#app').insertBefore(v, $('#loading')); cmpGrid.remove(); cmpGrid=null }
  $('#cmpBar')?.remove(); $('#cmpChanges')?.remove(); $('#app').classList.remove('cmp'); V3?.setFollower(false);
  if (S.cmp.pr){ S.cmp.pr=null; V3?.setPixelRatio(Math.min(1.5, window.devicePixelRatio||1)) } }
// 3D items of one scenario context (shared by the main view and the compare panes)
function items3d(c, ro){ const items=[], doorOpenings=new Set();
  for (const pl of c.placements){ if(!shown(pl)) continue; const {product}=resolve(pl); if(!product) continue;
    if (product.doorOf){ doorOpenings.add(product.doorOf); if (UI.doors===false) continue }
    items.push({id:pl.id,x:pl.x,y:pl.y,rotation:pl.rotation||0,elev:pl.elev??null,layer:pl.layer,product,footprint:footprint(pl,product),locked:ro||layerLocked(pl.layer)}) }
  return {items, doorOpenings:[...doorOpenings]} }
const CMP_KEYS=['itemId','x','y','rotation','elev','variant','mirror','drop','open','layer','parentId','tie'];
const plSig=p=>JSON.stringify(CMP_KEYS.map(k=>typeof p[k]==='number'?Math.round(p[k]*2)/2:(p[k]??null)));
// what differs between pane 0 and each other pane: items added / removed / moved or changed, and room finishes
function cmpChanges(c, ctxs){ const out=[], seen=new Set(), base=c.byId;
  const roomName=p=>roomOf(c,[p.x,p.y])?.name||'', roomIdOf=p=>roomOf(c,[p.x,p.y])?.id||null;
  ctxs.forEach((k,i)=>{ if(!i) return;
    for (const [id,p] of k.byId){ if (p._virtual) continue; const b=base.get(id);
      if (!b){ if(!seen.has('a'+id)){ seen.add('a'+id); out.push({kind:'add', id, pane:i, name:resolve(p).name, room:roomName(p), rid:roomIdOf(p)}) } }
      else if (plSig(b)!==plSig(p) && !seen.has('c'+id)){ seen.add('c'+id); const moved=Math.hypot(b.x-p.x,b.y-p.y)>1||(b.rotation||0)!==(p.rotation||0);
        out.push({kind:moved?'move':'change', id, pane:i, name:resolve(p).name, room:roomName(p), rid:roomIdOf(p)}) } }
    for (const [id,b] of base){ if (b._virtual || k.byId.has(id) || seen.has('r'+id)) continue; seen.add('r'+id); out.push({kind:'remove', id, pane:0, name:resolve(b).name, room:roomName(b), rid:roomIdOf(b)}) }
    const fa=effFinishes(c), fb=effFinishes(k);
    for (const r of finishSpaces(c)) if (JSON.stringify(fa[r.id])!==JSON.stringify(fb[r.id]) && !seen.has('f'+r.id)){ seen.add('f'+r.id); out.push({kind:'finish', room:r.name, roomId:r.id, pane:i, name:'גימור רצפה / קירות'}) }
    const wa=c.wallFin||{}, wb=k.wallFin||{};
    for (const key of new Set([...Object.keys(wa),...Object.keys(wb)])) if (JSON.stringify(wa[key])!==JSON.stringify(wb[key])){ const rid=key.split(':')[2]; if(seen.has('f'+rid)) continue; seen.add('f'+rid);
      const r=finishSpaces(c).find(x=>x.id===rid); out.push({kind:'finish', room:r?.name||'', roomId:rid, pane:i, name:'גימור קיר'}) } });
  return out }
function cmpV(i){ return i===0 ? V3 : CMP_P[i-1]?.V }
function cmpLead(i){ if(!S.cmp.on) return; S.cmp.leader=i; [V3,...CMP_P.map(p=>p.V)].forEach((V,j)=>V?.setFollower(j!==i)) }
function cmpSync(i, cs){ if(!S.cmp.on || i!==S.cmp.leader) return; [V3,...CMP_P.map(p=>p.V)].forEach((V,j)=>{ if(j!==i) V?.setCamState(cs) }) }
function cmpPush(i){ const V=cmpV(i); if (V) cmpSync(i, V.camState()) }
function cmpFocus(ch){ const i = ch.kind==='remove' ? 0 : ch.pane, V=cmpV(i); if(!V) return; cmpLead(i); S.cmp.last=ch;
  if (ch.roomId) V.focusRoom(ch.roomId,{animate:false}); else V.focusItem(ch.id,{animate:false}); cmpPush(i) }
// the room where the branch changed the most (moves / adds / removes weigh 1, other changes .7, finishes .5),
// and the spots of its changed items (from the pane that shows each one)
function cmpHotspot(list){ const W={add:1,remove:1,move:1,change:.7,finish:.5}, by=new Map();
  for (const ch of list){ const r=ch.rid||ch.roomId; if(!r) continue; by.set(r,(by.get(r)||0)+W[ch.kind]) }
  const room=[...by].sort((a,b)=>b[1]-a[1])[0]?.[0]; if(!room) return null;
  const pts=list.filter(ch=>ch.id&&ch.rid===room).map(ch=>cmpV(ch.kind==='remove'?0:ch.pane)?.itemSpot(ch.id)).filter(Boolean);
  if (!pts.length){ const r=finishSpaces(current()).find(x=>x.id===room); if(!r) return null; const P=r.polygon||[]; pts.push([P.reduce((a,p)=>a+p[0],0)/P.length, P.reduce((a,p)=>a+p[1],0)/P.length, 120]) }
  return {room, pts} }
// overview of the changes: frame the hotspot in pane 0, the others follow
function cmpFrameChanges(){ const hot=cmpHotspot(S.cmpList||[]); cmpLead(0); S.cmp.last=null; if (hot) V3?.frameSpot(hot); cmpPush(0); return !!hot }
function cmpInitialFocus(){ if(!S.cmp.on) return; const sel=[...S.sel][0];
  if (sel){ cmpLead(0); V3?.focusItem(sel,{animate:false}); cmpPush(0); return }
  cmpFrameChanges(); renderCompare(current(), cmpPrepare(current())) }
function cmpLayout(n){ const app=$('#app'); app.classList.add('cmp');
  if (!cmpGrid){ cmpGrid=document.createElement('div'); cmpGrid.className='cmpgrid'; app.insertBefore(cmpGrid, $('#view3d'));
    const c0=document.createElement('div'); c0.className='cmpcell'; c0.dataset.i='0'; c0.appendChild($('#view3d')); cmpGrid.appendChild(c0) }
  cmpGrid.dataset.n=n;
  while (CMP_P.length>n-1){ const p=CMP_P.pop(); try { p.V?.dispose() } catch {} p.cell.remove() }
  while (CMP_P.length<n-1){ const i=CMP_P.length+1, cell=document.createElement('div'); cell.className='cmpcell'; cell.dataset.i=i;
    const el=document.createElement('div'); el.className='view3d'; cell.appendChild(el); cmpGrid.appendChild(cell);
    const p={cell, el, V:null, scId:null}; CMP_P.push(p);
    try { p.V=window.Spaces3DFactory(el, {
      isSelected:id=>S.sel.has(id),
      onSelect:(id)=>{ if(!id){ if(S.sel.size){ S.sel.clear(); render() } return } if(current().byId.has(id)){ S.sel=new Set([id]); render() } else toast('הפריט הזה קיים רק בהצעה שבחלון הזה') },
      onWall:()=>{}, onMove:()=>{}, familyOf:()=>[], onCamera:()=>{},
      onInteract:()=>cmpLead(i), onCamSync:cs=>cmpSync(i,cs),
      onError:err=>toast('תקלה בתלת־ממד: '+(err?.message||err)) });
      p.V.setFollower(true) } catch(err){ console.error(err); toast('לא הצלחתי לפתוח חלון השוואה נוסף (WebGL)') } } }
// scenario contexts and changes for this render (null when compare is off); `mark(i)` = what pane i outlines
function cmpPrepare(c){ if (!S.cmp.on || !cmpEligible(c)) return null;
  const ids=cmpIds(c); if (ids.length<2){ const o=cmpDefaultOther(c,ids); if(!o){ S.cmp.on=false; return null } ids.push(o) }
  S.cmp.others=ids.slice(1);
  const ctxs=ids.map((id,i)=>i?homeCtx(id):c), list=cmpChanges(c,ctxs); S.cmpList=list;
  const mark=i=>S.cmp.hl?list.filter(ch=>ch.id&&(ch.kind==='remove'?i===0:ch.pane===i)).map(ch=>({id:ch.id,kind:ch.kind})):[];
  return {ids, ctxs, list, mark} }
function renderCompare(c, cmp){
  if (!cmp){ if (cmpGrid) cmpTeardown(); return }
  const {ids, ctxs, list, mark}=cmp; cmpLayout(ids.length);
  CMP_P.forEach((p,k)=>{ const i=k+1, ctx=ctxs[i]; p.scId=ids[i]; if(!p.V) return;
    p.V.setSky(isNight()?'night':'day'); if (p.V.view!==UI.view3d) p.V.setView(UI.view3d);
    const it=items3d(ctx,true);
    p.V.update({structure:ctx.structure, items:it.items, selected:S.sel, marks:mark(i), cut:UI.cut, doors:UI.doors!==false, finishes:effFinishes(ctx), wallFinishes:wallFaces(ctx), wallSel:null, doorOpenings:it.doorOpenings});
    p.V.setActive(true); p.V.setFollower(S.cmp.leader!==i) });
  V3.setFollower(S.cmp.leader!==0);
  // several WebGL views at once: fewer pixels each (2 panes 1.25×, 3–4 panes 1×)
  const pr=Math.min(window.devicePixelRatio||1, ids.length>2?1:1.25); if (S.cmp.pr!==pr){ S.cmp.pr=pr; [V3,...CMP_P.map(p=>p.V)].forEach(V=>V?.setPixelRatio(pr)) } else CMP_P.forEach(p=>{ if(p.V && !p.prSet){ p.prSet=true; p.V.setPixelRatio(pr) } });
  // labels: one scenario picker per pane
  const opt=(sel)=>c.scens.map(s=>`<option value="${esc(s.id)}" ${s.id===sel?'selected':''}>${esc(s.name)}</option>`).join('');
  [...cmpGrid.children].forEach((cell,i)=>{ let lb=cell.querySelector('.cmplabel'); if(!lb){ lb=document.createElement('div'); lb.className='card cmplabel'; cell.appendChild(lb) }
    const nCh=i?list.filter(ch=>ch.pane===i).length:0;
    lb.innerHTML=`<select data-cmpsc="${i}" aria-label="הצעה בחלון ${i+1}">${opt(ids[i])}</select>${i?`<span class="muted">${nCh?nCh+' שינויים':'זהה'}</span><button type="button" class="icon-btn" data-cmpx="${i}" aria-label="סגירת החלון" title="סגירת החלון">×</button>`:'<span class="muted">נוכחי · ניתן לעריכה</span>'}`;
    lb.querySelector('select').onchange=e=>{ const v=e.target.value; if(i===0){ if(S.cmp.others.includes(v)) S.cmp.others=S.cmp.others.map(o=>o===v?c.scen.id:o); UI.scenarioId=v; S.sel.clear() } else S.cmp.others[i-1]=v; render(); whenRendered(()=>cmpPush(S.cmp.leader)) };
    lb.querySelector('[data-cmpx]')?.addEventListener('click',()=>{ S.cmp.others.splice(i-1,1); if(!S.cmp.others.length) return stopCompare(); S.cmp.leader=0; render(); whenRendered(()=>cmpPush(0)) }) });
  renderCmpBar(c, ids, list);
  // new panes start where the leader is
  if (CMP_P.some(p=>!p.synced)){ CMP_P.forEach(p=>p.synced=true); whenRendered(()=>cmpPush(S.cmp.leader)) }
}
const CMP_KIND={add:'נוסף', remove:'הוסר', move:'הוזז', change:'שונה', finish:'גימור'};
function renderCmpBar(c, ids, list){ const curIdx=()=>S.cmp.last?list.findIndex(ch=>ch.id===S.cmp.last.id&&ch.roomId===S.cmp.last.roomId&&ch.kind===S.cmp.last.kind):-1;
  const step=d=>{ if(!list.length) return; const k=curIdx(); cmpFocus(list[((k<0?(d>0?-1:0):k)+d+list.length)%list.length]); renderCmpBar(c,ids,list) }; let bar=$('#cmpBar'); if(!bar){ bar=document.createElement('div'); bar.id='cmpBar'; bar.className='card cmpbar'; $('#app').appendChild(bar) }
  bar.innerHTML=`<b>השוואה</b>
    <div class="seg2" role="group" aria-label="סוג תצוגה"><button type="button" data-cv="overview" aria-pressed="${UI.view3d==='overview'}">מבט־על</button><button type="button" data-cv="walk" aria-pressed="${UI.view3d==='walk'}">הליכה</button></div>
    <span class="cmpnav"><button type="button" class="mini" id="cmpPrev" ${list.length>1?'':'disabled'} title="השינוי הקודם" aria-label="השינוי הקודם">›</button><button type="button" class="mini" id="cmpListBtn" aria-expanded="${S.cmp.list}" ${list.length?'':'disabled'}>${!list.length?'אין שינויים':curIdx()>=0?`שינוי ${curIdx()+1} מתוך ${list.length}`:`שינויים · ${list.length}`}</button><button type="button" class="mini" id="cmpNext" ${list.length>1?'':'disabled'} title="השינוי הבא" aria-label="השינוי הבא">‹</button></span>
    <button type="button" class="mini" id="cmpAll" ${list.length?'':'disabled'} title="זווית שרואה את רוב השינויים, בחדר שבו קרו הכי הרבה">מבט על השינויים</button>
    <label class="cmphl" title="ירוק נוסף · אדום הוסר · כתום הוזז או שונה"><input type="checkbox" id="cmpHl" ${S.cmp.hl?'checked':''}> סימון שינויים</label>
    ${ids.length<Math.min(CMP_MAX,c.scens.length)?'<button type="button" class="mini" id="cmpAdd">+ חלון</button>':''}
    <button type="button" class="mini" id="cmpClose">סגירה</button>`;
  bar.querySelectorAll('[data-cv]').forEach(b=>b.onclick=()=>{ const v=b.dataset.cv; if(v===UI.view3d) return; const prefer=V3?V3.heading().map(x=>-x):null, t=focusTarget();
    const last=!t && S.cmp.last && list.find(ch=>ch.id===S.cmp.last.id && ch.roomId===S.cmp.last.roomId);
    UI.view3d=v; saveUI(); [V3,...CMP_P.map(p=>p.V)].forEach(V=>V?.setView(v,{carry:!t&&!last})); cmpLead(0);
    // keep looking at the same thing: the selected item, else the change last jumped to
    whenRendered(()=>{ if(t){ focusSel(prefer); cmpPush(0) } else if(last) cmpFocus(last); else if(!cmpFrameChanges()) cmpPush(0) }) });
  $('#cmpListBtn').onclick=()=>{ S.cmp.list=!S.cmp.list; renderCmpBar(c,ids,list) };
  $('#cmpPrev').onclick=()=>step(-1); $('#cmpNext').onclick=()=>step(1);
  $('#cmpAll').onclick=()=>{ cmpFrameChanges(); renderCmpBar(c,ids,list) };
  $('#cmpHl').onchange=e=>{ S.cmp.hl=e.target.checked; render() };
  $('#cmpAdd')?.addEventListener('click',()=>{ const o=cmpDefaultOther(c,ids); if(o){ S.cmp.others.push(o); render() } });
  $('#cmpClose').onclick=stopCompare;
  let pl=$('#cmpChanges'); if(!S.cmp.list||!list.length){ pl?.remove(); return }
  if(!pl){ pl=document.createElement('div'); pl.id='cmpChanges'; pl.className='card cmpchanges'; $('#app').appendChild(pl) }
  const scName=i=>c.scens.find(s=>s.id===ids[i])?.name||'';
  pl.innerHTML=`<div class="muted" style="padding:2px 4px 6px">קליק מעמיד את המצלמה מול השינוי בכל החלונות</div>`+list.map((ch,k)=>`<button type="button" class="opt" data-ch="${k}"><span class="badge k-${ch.kind}">${CMP_KIND[ch.kind]}</span><span class="ttl">${esc(ch.name)}</span><span class="s">${esc(ch.room||'')}${ids.length>2?` · ${esc(scName(ch.kind==='remove'?1:ch.pane))}`:''}</span></button>`).join('');
  pl.querySelectorAll('[data-ch]').forEach(b=>b.onclick=()=>{ cmpFocus(list[+b.dataset.ch]); S.cmp.list=false; renderCmpBar(c,ids,list) }) }
function render3d(c){
  ensure3d(); drawMiniMap(c); if (!V3) return;
  V3.setSky(isNight()?'night':'day');
  if (V3.view!==UI.view3d) V3.setView(UI.view3d);
  // door products (product.doorOf = opening id) replace that opening's generated leaves and follow the "הצגת דלתות" toggle
  const {items, doorOpenings}=items3d(c, false);
  if (c.store) items.push(...storeLights(c)); else items.push(...modItems3d(c));
  if (V3.grab && !S.sel.size) V3.setGrab(false);
  const cmp=cmpPrepare(c);
  const sel3=MODSEL&&!c.store?new Set([...S.sel,`mod:${MODSEL.mod}:${MODSEL.id}`]):S.sel;
  V3.update({structure:c.structure, items, selected:sel3, marks:cmp?cmp.mark(0):[], cut:UI.cut, doors:UI.doors!==false, finishes:effFinishes(c), wallFinishes:wallFaces(c), wallSel:S.wallSel, doorOpenings});
  V3.setLights?.(c.store?{}:modLights(c)); V3.setActive(true); renderGrabChip(); renderCompare(c, cmp);
}
/* ---------- finishes: per scenario, per room (floor + walls) and per wall face, picked from the library ---------- */
const DEFAULT_FLOOR = { bathroom:'porcelain-60-light', utility:'porcelain-60-light', balcony:'deck', storage:'porcelain-60-light' };
function finishSpaces(c){ const g=c.structure.geometry; return [...g.rooms.map(r=>({...r,outdoor:false})),...g.outdoor.map(o=>({...o,type:'balcony',outdoor:true}))] }
function effFinishes(c){ const F=c.fin||{}, out={};
  for (const r of finishSpaces(c)){ const o=F[r.id]||{};
    out[r.id]={ floor: normFinish(o.floor ?? r.finish?.floor) || {tex:DEFAULT_FLOOR[r.type]||'oak-natural'},
                wall: normFinish(o.wall ?? r.finish?.wall) || null } }
  return out }
const wallFaces=c=>c.wallFin||{};
const finName=f=>{ if(!f) return 'צבע קיר רגיל'; const d=texDef(f.tex); const pn=(current().space?.palette||[]).find(p=>sameHex(p.color,f.color||d?.base)); if(pn) return `${pn.brand?pn.brand+' ':''}${pn.name}${pn.code?' '+pn.code:''}`+(d&&d.kind!=='paint'?` · ${d.name}`:''); return (d?.name||f.tex)+(f.color&&f.color!==d?.base?' · גוון מותאם':'') };
/* library grid + tint + rotate + reset; `slot` limits the groups (floor / wall) */
/* the home's named colors (paints and renders actually used); stored on the space row as `palette`, editable from chats */
const DEFAULT_PALETTE = [];
const paletteOf = () => current().space?.palette || DEFAULT_PALETTE;
const sameHex = (a,b) => (a||'').toLowerCase()===(b||'').toLowerCase();
function paletteHTML(cur){ const pal=paletteOf(); if(!pal.length) return '';
  const hit=pal.find(p=>sameHex(p.color,cur?.color||texDef(cur?.tex||'paint')?.base));
  return `<div class="pal"><div class="pal-h">צבעי הבית${hit?` · <b>${esc(hit.name)}</b>`:''}</div><div class="pal-row">${pal.map((p,i)=>`<div class="pal-it"><button type="button" class="pal-x${armed('pal:'+i)?' armed':''}" data-palx="${i}" title="מחיקת הגוון מצבעי הבית" aria-label="מחיקת ${esc(p.name)}">${armed('pal:'+i)?'למחוק?':'×'}</button><button type="button" class="pal-sw" data-pal="${i}" aria-pressed="${sameHex(p.color,cur?.color||texDef(cur?.tex||'paint')?.base)}" title="${esc(p.brand||'')} ${esc(p.code||'')} ${esc(p.name)}${p.note?' · '+esc(p.note):''}"><i style="background:${esc(p.color)}"></i><span>${esc(p.name)}</span><small>${esc(p.code||'')}</small></button></div>`).join('')}</div></div>` }
function libraryHTML(cur, own, slot, resetLabel){
  const groups=slot==='floor'?TEX_GROUPS.filter(([g])=>g!=='paint'):TEX_GROUPS.filter(([g])=>g!=='outdoor');
  return `<div class="fin-lib">${slot==='wall'?paletteHTML(cur):''}${groups.map(([gid,gname])=>`<div class="fin-g">${gname}</div><div class="fin-grid">${TEXLIB.filter(t=>t.group===gid).map(t=>`<button type="button" class="fin-chip" data-tex="${t.id}" aria-pressed="${cur?.tex===t.id}"><img alt="" src="${finishThumb({tex:t.id})}"><span>${esc(t.name)}</span></button>`).join('')}</div>`).join('')}
    <div class="fin-foot"><label>גוון <input type="color" class="finColor" value="${esc(cur?.color||texDef(cur?.tex||'paint')?.base||'#f2efe9')}"></label>
      <button type="button" class="mini finRot" title="סיבוב הטקסטורה ב־90°" aria-label="סיבוב 90 מעלות" ${!cur||texDef(cur.tex)?.kind==='paint'?'disabled':''}>⟳ 90°${cur?.rot?` <span class="n">(${cur.rot}°)</span>`:''}</button>
      ${own?`<button type="button" class="linkbtn finReset">${resetLabel}</button>`:''}</div></div>` }
function bindLibrary(root, cur, setF){
  root.querySelectorAll('[data-tex]').forEach(b=>b.onclick=()=>setF({tex:b.dataset.tex, ...(cur?.rot?{rot:cur.rot}:{})}));
  root.querySelector('.finColor')?.addEventListener('change',e=>setF({...(cur||{tex:'paint'}),color:e.target.value}));
  root.querySelectorAll('[data-pal]').forEach(b=>b.onclick=()=>{ const p=paletteOf()[+b.dataset.pal]; if(!p) return; setF({tex:p.tex||'paint', color:p.color}) });
  root.querySelectorAll('[data-palx]').forEach(b=>b.onclick=e=>{ e.stopPropagation(); const i=+b.dataset.palx; confirmClick('pal:'+i, async()=>{ const sp=current().space, pal=sp?.palette||[], p=pal[i]; if(!sp||!p) return;
    await tx('מחיקת גוון',()=>write('spaces',{...sp, palette:pal.filter((_,j)=>j!==i), updatedAt:nowIso()})); render(); toast(`"${p.name}" נמחק מצבעי הבית. קירות שצבועים בו נשארים כמו שהם.`, {label:'ביטול (⌘Z)', run:undo}) }, b, 'למחוק?') });
  root.querySelector('.finRot')?.addEventListener('click',()=>{ if(!cur) return; const r=((cur.rot||0)+90)%180; const n={...cur}; if(r) n.rot=r; else delete n.rot; setF(n) });
  root.querySelector('.finReset')?.addEventListener('click',()=>setF(undefined)) }
function finishesHTML(c){ if (c.store) return `<p class="muted">במחסן אין גימורים. הרצפה ניטרלית כדי לראות את הפריטים עצמם.</p>`; const eff=effFinishes(c), F=c.fin||{};
  return finishSpaces(c).map(r=>{ const e=eff[r.id];
    const sw=(slot,f,label)=>`<button type="button" class="fin-sw" data-fin="${esc(r.id)}|${slot}" aria-expanded="${UI.finOpen===r.id+'|'+slot}" title="${label}: ${esc(finName(f))}" style="${f?`background-image:url(${finishThumb(f)})`:'background:#f2efe9'}"><span>${label}</span></button>`;
    let lib='';
    if (UI.finOpen && UI.finOpen.startsWith(r.id+'|')){ const slot=UI.finOpen.split('|')[1]; lib=`<div data-libfor="${esc(r.id)}">${libraryHTML(e[slot], F[r.id]?.[slot]!==undefined, slot, 'חזרה לברירת המחדל')}</div>` }
    return `<div class="fin-row"><span class="nm">${esc(r.name)}</span>${sw('floor',e.floor,'רצפה')}${sw('wall',e.wall,'קירות')}</div>${lib}` }).join('')
    + `<p class="muted" style="margin-top:10px">הגימורים שייכים להדמיה הנוכחית. בתלת־ממד אפשר ללחוץ על קיר כדי לקבוע גימור לצד אחד שלו בלבד.</p>` }
function saveScen(c, patch, label){ const sc=c.scen; if(!sc) return; return tx(label,()=>write('scenarios',{...sc,...patch,updatedAt:nowIso()})) }
function bindFinishes(root,c){
  root.querySelectorAll('[data-fin]').forEach(b=>b.onclick=()=>{ UI.finOpen=UI.finOpen===b.dataset.fin?null:b.dataset.fin; render() });
  if (!UI.finOpen) return; const [roomId,slot]=UI.finOpen.split('|'); const host=root.querySelector(`[data-libfor="${CSS.escape(roomId)}"]`); if(!host) return;
  bindLibrary(host, effFinishes(c)[roomId]?.[slot], val=>{ const r={...((c.fin||{})[roomId]||{})};
    if (val===undefined) delete r[slot]; else r[slot]=val; return c.scen && tx('גימור',()=>setFinKeys(c.scen,'finishes',[[roomId, Object.keys(r).length?r:undefined]])) });
}
/* wall face picked in 3D: {wallId, side:'n'|'p', x, y} */
const SIDE_NAME=(w,side)=>{ const [x,y,ww,hh]=w.rect, horiz=ww>=hh;
  if (side==='a'||side==='b') return horiz?(side==='a'?'קצה מערבי':'קצה מזרחי'):(side==='a'?'קצה צפוני':'קצה דרומי');
  return horiz?(side==='n'?'הצד הצפוני':'הצד הדרומי'):(side==='n'?'הצד המערבי':'הצד המזרחי') };
function wallFaceInfo(c){ const ws=S.wallSel; if(!ws) return null; const w=c.structure.geometry.walls.find(w=>w.id===ws.wallId); if(!w) return null;
  const room=finishSpaces(c).find(r=>inPoly([ws.x,ws.y],r.polygon)); const base=ws.wallId+':'+ws.side+':'+(room?.id||'_');
  return {w, room, key: ws.split ? base+':'+ws.zone : base} }
function renderWallInspector(c, box){ const info=wallFaceInfo(c); if(!info){ S.wallSel=null; box.hidden=true; return }
  const {w,room,key}=info, own=wallFaces(c)[key], roomF=(S.wallSel.split&&wallFaces(c)[key.split(':').slice(0,3).join(':')])||(room?effFinishes(c)[room.id]?.wall:null), cur=own||roomF;
  box.hidden=false;
  box.innerHTML=`<div class="insp-head" data-dockh="insp" title="דאבל־קליק לכיווץ / הרחבה"><h3>קיר${room?' · '+esc(room.name):''}</h3><span class="meta-room">${SIDE_NAME(w,S.wallSel.side)}${S.wallSel.split?' · חלק מהקיר':''}</span>${dockBtn('insp')}</div>
    <div class="sec"><div class="sec-h"><span>גימור לצד הזה של הקיר</span>${own?'<span class="badge">מותאם</span>':''}</div>
      <p class="muted" style="margin:0 0 8px">${own?esc(finName(own)):`לפי החדר: ${esc(finName(roomF))}`}</p>
      <div id="wallLib">${libraryHTML(cur, !!own, 'wall', 'חזרה לגימור החדר')}</div></div>
    <div class="acts"><button class="mini" id="wallClose" type="button">סגירה</button></div>`;
  bindLibrary($('#wallLib'), cur, val=>c.scen && tx('גימור קיר',()=>setFinKeys(c.scen,'wallFinishes',[[key,val]])));
  $('#wallClose').onclick=()=>{ S.wallSel=null; render() } }
const side3Scroll=()=>$('#side .side-body')?.scrollTop||0;
function renderSide3d(c){
  const keep3=side3Scroll(); const side=$('#side'), rooms=V3?V3.rooms():[...c.structure.geometry.rooms.map(r=>({id:r.id,name:r.name})),...c.structure.geometry.outdoor.map(o=>({id:o.id,name:o.name,outdoor:true}))];
  side.innerHTML=`<div class="side-body">
    <div class="eyebrow">תצוגה</div>
    <div class="seg2" role="group" aria-label="סוג תצוגה"><button type="button" data-v3="overview" aria-pressed="${UI.view3d==='overview'}">מבט־על</button><button type="button" data-v3="walk" aria-pressed="${UI.view3d==='walk'}">הליכה</button></div>
    ${cmpEligible(c)?`<button type="button" class="cmpstart" id="cmpStart"><b>השוואה בין הצעות</b><span class="muted">שני חלונות או יותר, מצלמה אחת משותפת</span></button>`:''}
    <div style="margin-top:10px">${dressedHTML()}</div>
    ${blindsHTML(c)}
    <div class="toggles" style="margin-top:10px">${UI.view3d==='overview'?`<label><input type="checkbox" id="cutT" ${UI.cut?'checked':''}> חיתוך הקירות הקרובים (110 ס״מ)</label>`:''}<label><input type="checkbox" id="doorsT" ${UI.doors!==false?'checked':''}> הצגת דלתות</label></div>
    ${c.store?`<div style="margin-top:12px">${storeNoteHTML(c)}</div>`:''}
    <div id="modSlot"></div>
    <div class="eyebrow">מעבר לחדר</div>
    <div class="roomlist">${rooms.map(r=>`<button type="button" data-room3="${esc(r.id)}" class="${r.outdoor?'out':''}" aria-pressed="${!c.store&&UI.roomSel===r.id}">${esc(r.name)}</button>`).join('')}</div>
    <div class="eyebrow">גימורים</div>
    <div id="fin3">${finishesHTML(c)}</div>
    <div class="eyebrow">איך זה עובד <span id="fps3" style="font-weight:400;letter-spacing:0;margin-inline-start:6px"></span></div>
    <p class="muted">המודל נבנה מהתכנית: אותם קירות, פתחים ופריטים. כל שינוי בתכנית או בעיצוב מופיע כאן מיד. רהיטים מוצגים כדגמים פשוטים בצבע שלהם; חומרים ותמונות אמיתיות ייכנסו מהצילומים.</p>
    <p class="muted" style="margin-top:8px">קליק על פריט בוחר אותו ופותח את המאפיינים. במבט־על אפשר לגרור פריט נבחר על הרצפה.</p>
  </div>`;
  side.querySelectorAll('[data-v3]').forEach(b=>b.onclick=()=>switchView3d(b.dataset.v3));
  $('#cmpStart')?.addEventListener('click',()=>{ startCompare(); render() });
  $('#cutT')?.addEventListener('change',e=>{ UI.cut=e.target.checked; saveUI(); render() });
  $('#doorsT')?.addEventListener('change',e=>{ UI.doors=e.target.checked; saveUI(); render() }); bindDressed(side);
  side.querySelectorAll('[data-room3]').forEach(b=>b.onclick=()=>{ if(!c.store){ UI.roomSel=b.dataset.room3; saveUI() } V3?.jumpTo(b.dataset.room3); renderSide3d(current()); $('#view3d canvas')?.focus() });
  bindFinishes(side,c); bindStore(side); bindBlinds(side,c); const sb=side.querySelector('.side-body'); if(sb) sb.scrollTop=keep3;
}
let MM=null;
function drawMiniMap(c){
  const s=$('#mmSvg'), g=c.structure.geometry, b=c.structure.bounds, key=c.structure.id+':'+c.structure.updatedAt;
  $('#mmNote').textContent = UI.view3d==='walk' ? 'דאבל־קליק כאן או על הרצפה כדי לקפוץ' : 'דאבל־קליק כדי להיכנס לנקודה בהליכה';
  if (MM?.key===key) return;
  s.setAttribute('viewBox',`${b.x} ${b.y} ${b.w} ${b.h}`); s.replaceChildren();
  g.outdoor.forEach(o=>el('polygon',{class:'mm-out',points:pts(o.polygon)},s));
  g.rooms.forEach(r=>{ const p=el('polygon',{class:'mm-room',points:pts(r.polygon)},s); const t=document.createElementNS(NS,'title'); t.textContent=r.name; p.appendChild(t) });
  g.walls.forEach(w=>el('rect',{class:'mm-wall',x:w.rect[0],y:w.rect[1],width:w.rect[2],height:w.rect[3]},s));
  g.outdoor.forEach(o=>railRects(g,o).forEach(({kind,rect:[x,y,w,h]})=>el('rect',{class:kind==='glass'?'mm-glass':'mm-wall',x,y,width:w,height:h},s)));
  g.outdoor.forEach(o=>{ const t=el('text',{class:'mm-label',x:o.labelAt[0],y:o.labelAt[1]+10},s); t.textContent=o.name.split(' ')[0] });
  g.rooms.filter(r=>!r.compactLabel).forEach(r=>{ const t=el('text',{class:'mm-label',x:r.labelAt[0],y:r.labelAt[1]+10},s); t.textContent=r.name.split(' ')[0] });
  const cone=el('path',{class:'mm-cone',d:''},s), dot=el('circle',{class:'mm-cam',r:28,cx:-999,cy:-999},s);
  MM={key,cone,dot};
  const mmPt=e=>{ const pt=s.createSVGPoint(); pt.x=e.clientX; pt.y=e.clientY; return pt.matrixTransform(s.getScreenCTM().inverse()) };
  s.onclick=e=>{ if(e.detail>1) return; const q=mmPt(e); V3?.moveTo(q.x,q.y,{glide:true}) };
  // double-click: drop in there at eye level (street-view style), switching to walk if needed
  s.ondblclick=e=>{ const q=mmPt(e); if (UI.view3d!=='walk'){ UI.view3d='walk'; saveUI(); render(); requestAnimationFrame(()=>requestAnimationFrame(()=>V3?.moveTo(q.x,q.y))) } else V3?.moveTo(q.x,q.y) };
}
function drawMiniCam(cam){ if(!MM) return; MM.dot.setAttribute('cx',cam.x); MM.dot.setAttribute('cy',cam.y);
  if (cam.view==='walk'){ const L=170, a=.55, p1=[cam.x+Math.cos(cam.yaw-a)*L,cam.y+Math.sin(cam.yaw-a)*L], p2=[cam.x+Math.cos(cam.yaw+a)*L,cam.y+Math.sin(cam.yaw+a)*L];
    MM.cone.setAttribute('d',`M${cam.x},${cam.y} L${p1} L${p2} Z`) } else MM.cone.setAttribute('d','') }

/* ---------- render loop ---------- */
let raf=0, postRender=[]; const render=()=>{ cancelAnimationFrame(raf); raf=requestAnimationFrame(doRender) };
// run after the next (batched) render has been applied, e.g. to aim the 3D camera at items that render just built
const whenRendered=fn=>{ postRender.push(fn); render() };
function doRender(){
  const c=current(); renderHeader(c);
  const ready=TABLES.every(t=>S.loaded.has(t)), ld=$('#loading');
  const empty=(t,b)=>{ ld.hidden=false; ld.innerHTML=`<div><b>${esc(t)}</b>${esc(b||'')}</div>`; svg.replaceChildren(); $('#side').innerHTML=''; $('#insp').hidden=true };
  if (!S.repo) return;
  if (!ready) return empty('טוען את החלל…');
  if (!c.space) return showWelcome();
  if (!c.structure) return empty('לחלל הזה אין עדיין תכנית בסיס');
  ld.hidden=true; ld.dataset.welcome='';
  if (HASH_FOCUS){ HASH_FOCUS=false; if (HASH_ITEM && c.placements.some(p=>p.id===HASH_ITEM)) S.sel=new Set([HASH_ITEM]); if (UI.mode==='3d') S.pendingFocus={prefer:null} }
  for (const id of [...S.sel]) if (!c.placements.some(p=>p.id===id)) S.sel.delete(id);
  if (S.sel.size) MODSEL=null;
  const is3d=UI.mode==='3d'; svg.style.display=is3d?'none':''; $('#view3d').hidden=!is3d; $('#app').classList.toggle('is3d',is3d);
  // fit only while the SVG is laid out: a hidden SVG (3D) measures 0×0 and would leave a zero-size view box (NaN% zoom)
  if (!HOME || HOME.key!==c.structure.id || !(HOME.w>0) || !(VB?.w>0) || (!is3d && HOME.approx)){ HOME=fitHome(c.structure); VB={...HOME} }
  if (is3d){ render3d(c) } else { if(cmpGrid) cmpTeardown(); if(V3?.grab) V3.setGrab(false); $('#grabChip')?.remove(); V3?.setActive(false); applyVB(false); renderPlan(c); renderGuides() }
  renderSide(c); renderInspector(c); placeCards(); if(popKind) renderPop(); saveUI();
  if (postRender.length){ const q=postRender; postRender=[]; for (const f of q) try { f() } catch(err){ console.error(err) } }
}

/* ---------- zoom / pan / select / drag / marquee ---------- */
function applyVB(guides=true){ if(!VB)return; svg.setAttribute('viewBox',`${VB.x} ${VB.y} ${VB.w} ${VB.h}`); $('#z-lvl').textContent=Math.round(HOME.w/VB.w*100)+'%'; if(guides) renderGuides() }
/* the canvas is full-bleed; fit the plan into the area not covered by the side column (start edge = right in RTL) */
function effBounds(st){ const b=st.bounds, u=st.underlay; if(!u||UI.view.underlay===false) return b; const x0=Math.min(b.x,u.x), y0=Math.min(b.y,u.y), x1=Math.max(b.x+b.w,u.x+u.w), y1=Math.max(b.y+b.h,u.y+u.h); return {x:x0,y:y0,w:x1-x0,h:y1-y0} }
function fitHome(structure){ const b=effBounds(structure), r0=svg.getBoundingClientRect(), r=r0.width>0&&r0.height>0?r0:{width:window.innerWidth,height:window.innerHeight};
  const wide=window.innerWidth>820, side=wide?(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--col'))||318)+28:0, pad=24;
  const fw=Math.max(200,r.width-side-pad*2), fh=Math.max(200,r.height-pad*2), s=Math.max(b.w/fw,b.h/fh);
  const w=r.width*s, h=r.height*s, left=pad*s+(fw*s-b.w)/2, top=pad*s+(fh*s-b.h)/2;
  return {key:structure.id+(structure.underlay?':u':''), x:b.x-left, y:b.y-top, w, h, approx:r!==r0} }
function scale(){ const r=svg.getBoundingClientRect(); return Math.max(VB.w/r.width,VB.h/r.height) }
function toPlan(cx,cy){ const r=svg.getBoundingClientRect(),s=scale(); return [VB.x+(cx-r.left)*s-(r.width*s-VB.w)/2, VB.y+(cy-r.top)*s-(r.height*s-VB.h)/2] }
function zoomAt(f,cx,cy){ const z=HOME.w/(VB.w/f); if(z<0.5||z>14)return; const [px,py]=toPlan(cx,cy); VB.x=px-(px-VB.x)/f; VB.y=py-(py-VB.y)/f; VB.w/=f; VB.h/=f; applyVB() }
const centerPt=()=>{const r=svg.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]};
svg.addEventListener('wheel',e=>{ if(!VB)return; e.preventDefault(); zoomAt(Math.exp(-e.deltaY*(e.ctrlKey?0.01:0.0018)),e.clientX,e.clientY) },{passive:false});
const ptrs=new Map(); let last=null, pinch=null, down=null;
svg.addEventListener('mousedown',e=>{ if(e.button===1) e.preventDefault() });
svg.addEventListener('pointerdown',e=>{
  if(!VB||(e.button!==0&&e.button!==1))return; e.preventDefault(); closePop();
  svg.setPointerCapture(e.pointerId); ptrs.set(e.pointerId,[e.clientX,e.clientY]);
  const design=UI.mode==='design', pid = e.button===0 && design ? e.target.closest?.('.pl')?.dataset.pid : null;
  down={x:e.clientX,y:e.clientY,pid,moved:false,mod:isMod(e)||e.shiftKey};
  if (e.detail<=1) S.dblArm = pid ? {pid, was:S.sel.has(pid)} : null; // a double-click widens only if the item was already selected
  if (ptrs.size===1 && e.button===0 && design && !pid && isMod(e)){ const [px,py]=toPlan(e.clientX,e.clientY); S.marquee={x0:px,y0:py,x1:px,y1:py,base:new Set(S.sel)}; return }
  if (pid && ptrs.size===1 && !down.mod){
    if (!S.sel.has(pid)) S.sel=new Set([pid]);
    const c=current(), sel=selPlacements(c).filter(p=>!layerLocked(p.layer));
    if (sel.length && sel.some(p=>p.id===pid)){ const [px,py]=toPlan(e.clientX,e.clientY), top=topLevel(c,sel);
      S.drag={px,py,items:new Map(top.map(p=>[p.id,{x:p.x,y:p.y,sx:p.x,sy:p.y}])),follow:[...new Set(top.flatMap(p=>[p.id,...descendants(c,p.id)]))],
        bb:union(sel.map(p=>aabb(p,resolve(p).product))),moved:false};
      svg.classList.add('dragging'); render(); return }
    render();
  }
  if(ptrs.size===1){ last=[e.clientX,e.clientY]; svg.classList.add('panning') }
  if(ptrs.size===2){ const [a,b]=[...ptrs.values()]; pinch={d:Math.hypot(a[0]-b[0],a[1]-b[1])}; S.drag=null; S.marquee=null; down=null } });
svg.addEventListener('pointermove',e=>{ if(!ptrs.has(e.pointerId))return; ptrs.set(e.pointerId,[e.clientX,e.clientY]);
  if (down && Math.hypot(e.clientX-down.x,e.clientY-down.y)>4) down.moved=true;
  if(ptrs.size===2&&pinch){ const [a,b]=[...ptrs.values()],d=Math.hypot(a[0]-b[0],a[1]-b[1]); zoomAt(d/pinch.d,(a[0]+b[0])/2,(a[1]+b[1])/2); pinch.d=d; return }
  if (S.marquee){ const [px,py]=toPlan(e.clientX,e.clientY); const m=S.marquee; m.x1=px; m.y1=py;
    const r={x0:Math.min(m.x0,m.x1),x1:Math.max(m.x0,m.x1),y0:Math.min(m.y0,m.y1),y1:Math.max(m.y0,m.y1)}; const next=new Set(m.base);
    for (const p of current().placements){ if(!shown(p)||layerLocked(p.layer)) continue; const b=aabb(p,resolve(p).product); if(b.x1>r.x0&&b.x0<r.x1&&b.y1>r.y0&&b.y0<r.y1) next.add(p.id) }
    S.sel=next; renderGuides(); return }
  if (S.drag){ const [px,py]=toPlan(e.clientX,e.clientY); let dx=px-S.drag.px, dy=py-S.drag.py; S.drag.moved=true;
    if (e.shiftKey){ const g=10; dx=Math.round((S.drag.bb.x0+dx)/g)*g-S.drag.bb.x0; dy=Math.round((S.drag.bb.y0+dy)/g)*g-S.drag.bb.y0; S.snapLines=[] }
    else if (UI.snap && !e.altKey){ [dx,dy]=snapDelta(current(),S.drag.bb,dx,dy,new Set(S.drag.items.keys())) }
    else S.snapLines=[];
    dx=Math.round(dx*10)/10; dy=Math.round(dy*10)/10;
    for (const [id,d] of S.drag.items){ d.x=Math.round((d.sx+dx)*10)/10; d.y=Math.round((d.sy+dy)*10)/10 }
    const cc=current();
    for (const id of S.drag.follow){ const g=svg.querySelector(`.pl[data-pid="${id}"]`), pl=cc.byId.get(id);
      if (g&&pl) g.setAttribute('transform',`translate(${pl.x} ${pl.y}) rotate(${pl.rotation||0})${pl.mirror?' scale(-1 1)':''}`) }
    S.drag.hint=null; if (S.drag.items.size===1){ const [id,d]=[...S.drag.items][0], p=cc.byId.get(id), pd=p&&dropPlan(cc,p,d.x,d.y,e.altKey);
      if (pd?.from) S.drag.hint={x:d.x,y:d.y,text:`ינותק מ${resolve(pd.from).name}`}; else if (pd?.to) S.drag.hint={x:d.x,y:d.y,text:`יוצמד ל${resolve(pd.to).name}`} }
    svg.querySelector('.plabels')?.setAttribute('opacity','.25'); renderGuides(); return }
  if(last){ const s=scale(); VB.x-=(e.clientX-last[0])*s; VB.y-=(e.clientY-last[1])*s; last=[e.clientX,e.clientY]; applyVB() } });
// a plain click on a room's floor selects it; a second click on the same room deselects (after clearing an item selection, the click only selects)
function clickRoom(e,hadItems){ const c=current(); if(c.store) return; const r=roomOf(c,toPlan(e.clientX,e.clientY)); if(!r){ if(!hadItems) UI.roomSel=null; saveUI(); return }
  UI.roomSel = UI.roomSel===r.id && !hadItems ? null : r.id; saveUI() }
const endPtr=async e=>{ ptrs.delete(e.pointerId); if(ptrs.size<2) pinch=null; if(ptrs.size===1) last=[...ptrs.values()][0];
  if (ptrs.size) return;
  last=null; svg.classList.remove('panning','dragging'); S.snapLines=[];
  if (S.marquee){ const m=S.marquee; S.marquee=null; if (!down?.moved){ /* plain mod-click on empty: keep selection */ } render(); down=null; return }
  const d=S.drag; S.drag=null;
  if (d){ if (d.moved){ const c=current(); await tx(d.items.size>1?`הזזת ${d.items.size} פריטים`:'הזזה',async()=>{ for (const [id,v] of d.items){ const p=c.byId.get(id); if(p&&(v.x!==v.sx||v.y!==v.sy)) await dropPl({...p,x:v.sx,y:v.sy},v.x,v.y,e.altKey) } }) }
    render(); down=null; return }
  if (down && !down.moved && !down.mod) MODSEL=null;
  if (down && !down.moved && UI.mode==='design'){ const hit=down.pid, had=S.sel.size>0;
    if (down.mod && hit){ S.sel.has(hit)?S.sel.delete(hit):S.sel.add(hit) } else S.sel=hit?new Set([hit]):new Set();
    if (!hit && !down.mod) clickRoom(e,had);
    render() }
  else if (down && !down.moved && UI.mode==='plan' && !down.mod){ clickRoom(e,false); render() }
  down=null };
svg.addEventListener('pointerup',endPtr); svg.addEventListener('pointercancel',endPtr);
const resetView=()=>{ if(!HOME)return; const c=current(); if(c.structure) HOME=fitHome(c.structure); VB={...HOME}; applyVB() };
svg.addEventListener('dblclick',e=>{ const pid=e.target.closest?.('.pl')?.dataset.pid; if(!pid){ resetView(); return }
  if (UI.mode==='design' && S.dblArm?.pid===pid && S.dblArm.was) widen(pid) });
// zoom buttons zoom around the selection when there is one, otherwise around the view center
function zoomPivot(){ const c=current(), sel=UI.mode==='design'?selPlacements(c):[]; if(!sel.length) return centerPt();
  const u=union(sel.map(p=>aabb(p,resolve(p).product))), r=svg.getBoundingClientRect(), s=scale();
  return [r.left+(u.cx-VB.x+(r.width*s-VB.w)/2)/s, r.top+(u.cy-VB.y+(r.height*s-VB.h)/2)/s] }
function zoomBtn(f){ const c=current(), sel=UI.mode==='design'?selPlacements(c):[];
  if (sel.length){ const u=union(sel.map(p=>aabb(p,resolve(p).product))); VB.w/=f; VB.h/=f; if(HOME.w/VB.w>14||HOME.w/VB.w<0.5){ VB.w*=f; VB.h*=f; return } VB.x=u.cx-VB.w/2; VB.y=u.cy-VB.h/2; applyVB() }
  else zoomAt(f,...centerPt()) }
$('#z-reset').onclick=resetView; $('#z-in').onclick=()=>zoomBtn(1.4); $('#z-out').onclick=()=>zoomBtn(1/1.4);
$('#storeBtn').onclick=()=>setStore(!UI.store);
$('#snapBtn').onclick=()=>{ UI.snap=!UI.snap; saveUI(); render(); toast(UI.snap?'הצמדה לקירות ולפריטים פעילה':'הצמדה כבויה') };

document.addEventListener('keydown',async e=>{
  if (e.key==='Escape'){ if(popKind){ closePop(); return }
    if (S.widen && S.sel.size>1 && [...S.sel].sort().join()===S.widen.key){ S.sel=new Set([S.widen.id]); S.widen=null; render(); return }
    if(V3?.grab){ setGrab(false); return }
    if(MODSEL){ MODSEL=null; render(); return }
    if(S.sel.size){ S.sel.clear(); render(); return }
    if(UI.roomSel && !current().store){ UI.roomSel=null; saveUI(); render() } return }
  if (UI.mode==='3d' && isLetter(e,'g') && !isMod(e) && !e.altKey && !e.target.closest('input,textarea,select')){ e.preventDefault(); setGrab(!V3?.grab); return }
  if (isMod(e) && !e.altKey && (isLetter(e,'z')||isLetter(e,'y')) && !e.target.closest('input,textarea,select')){
    e.preventDefault(); if (S.drag) return;
    if (isLetter(e,'y') || e.shiftKey) redo(); else undo(); return }
  if (MODSEL && !e.target.closest('input,textarea,select') && await modKey(e)) return;
  if (UI.mode==='plan'||e.target.closest('input,textarea,select')) return;
  if (isMod(e)&&!e.shiftKey&&!e.altKey&&isLetter(e,'a')){ e.preventDefault(); S.sel=new Set(current().placements.filter(p=>shown(p)&&!layerLocked(p.layer)).map(p=>p.id)); render(); return }
  const sel=selPlacements(current()); if(!sel.length) return;
  const step=e.shiftKey?10:1, mv={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]}[e.key];
  if (mv){ e.preventDefault(); if(!editable(sel)) return; await tx('הזזה',async()=>{ for(const p of topLevel(current(),sel)) await updatePlacement(p.id,{x:p.x+mv[0],y:p.y+mv[1]}) }); return }
  if (isLetter(e,'r')&&!isMod(e)){ e.preventDefault(); rotateSel(e.shiftKey?-90:90); return }
  if (e.key==='Delete'||e.key==='Backspace'){ e.preventDefault(); if (current().store) $('#a-del')?.click(); else unplaceSel(); return }
  if (isMod(e)&&!e.shiftKey&&!e.altKey&&isLetter(e,'d')){ e.preventDefault(); duplicateSel() }
});

/* ---------- top-level wiring ---------- */
$('#spaceBtn').onclick=e=>{ e.stopPropagation(); popKind==='space'?closePop():openPop('space',$('#spaceBtn')) };
$('#scenBtn').onclick=e=>{ e.stopPropagation(); popKind==='scen'?closePop():openPop('scen',$('#scenBtn')) };
$('#moreBtn').onclick=e=>{ e.stopPropagation(); popKind==='more'?closePop():openPop('more',$('#moreBtn')) };
document.addEventListener('pointerdown',e=>{ if(popKind && !e.target.closest('#pop,#spaceBtn,#scenBtn,#moreBtn')) closePop() });
document.querySelectorAll('.seg button[data-mode]').forEach(b=>b.onclick=()=>setMode(b.dataset.mode));
// the selection (item or room) survives mode changes; entering 3D puts the camera on it
function setMode(to){ const from=UI.mode; if(from===to) return; UI.mode=to; if(to==='plan') S.sel.clear(); if(from==='3d') setGrab(false,true);
  if(to==='3d') whenRendered(()=>focusSel(null)); else if(to==='design' && S.sel.size) whenRendered(revealSel); else render() }
const afterPaint=fn=>requestAnimationFrame(()=>requestAnimationFrame(fn));
$('#themeBtn').onclick=toggleTheme; applyTheme();
/* ---------- floating cards: the hint drags freely; the inspector and the mini-map live in the dock ---------- */
UI.pos ||= {}; UI.dock ||= {insp:false, minimap:!!UI.mmMin};
const dockBtn = k => `<button type="button" class="mm-min" data-dockbtn="${k}" aria-label="${UI.dock[k]?'הרחבה':'כיווץ'}" title="${UI.dock[k]?'הרחבה':'כיווץ'} (או דאבל־קליק על הכותרת)">${UI.dock[k]?'+':'–'}</button>`
  + `<button type="button" class="mm-min" data-dockclose="${k}" aria-label="${k==='insp'?'סגירה (Esc)':'הסתרת המפה'}" title="${k==='insp'?'סגירה (Esc)':'הסתרת המפה'}">×</button>`;
// the mini-map's header lives in the shell (index.html); its close button is added here so the shell stays unchanged
function initDockClose(){ const h=$('#minimap .mm-h'); if(h && !h.querySelector('[data-dockclose]')) h.insertAdjacentHTML('beforeend', `<button type="button" class="mm-min" data-dockclose="minimap" aria-label="הסתרת המפה" title="הסתרת המפה">×</button>`) }
function mmShowBtn(show){ let b=$('#mmShow'); if(!b){ if(!show) return; b=document.createElement('button'); b.type='button'; b.id='mmShow'; b.className='card mm-show'; b.textContent='מפה'; b.title='הצגת המפה';
    b.onclick=()=>{ UI.dock.mmHidden=false; saveUI(); render() }; $('#dock')?.appendChild(b) } b.hidden=!show }
function closeDock(k){ if (k==='minimap'){ UI.dock.mmHidden=true; saveUI(); render(); return }
  S.sel.clear(); S.wallSel=null; MODSEL=null; render() }
const CARDS={hint:'#hint'};
function placeCards(){ const app=$('#app').getBoundingClientRect();
  for (const [k,sel] of Object.entries(CARDS)){ const el=$(sel); if(!el) continue; const p=UI.pos[k];
    if (p){ const w=el.offsetWidth||200; const x=Math.max(0,Math.min(app.width-Math.min(w,80),p.x)), y=Math.max(0,Math.min(app.height-30,p.y));
      Object.assign(el.style,{inset:'auto',left:x+'px',top:y+'px'}) }
    else { el.style.inset=''; el.style.left=''; el.style.top='' } }
  for (const k of ['insp','minimap']){ const el=$('#'+k); el.classList.toggle('collapsed',!!UI.dock[k]);
    el.querySelectorAll(`[data-dockbtn="${k}"]`).forEach(b=>{ b.textContent=UI.dock[k]?'+':'–'; b.setAttribute('aria-label',UI.dock[k]?'הרחבה':'כיווץ') }) } }
const toggleDock = k => { UI.dock[k]=!UI.dock[k]; saveUI(); placeCards() };
(()=>{ let drag=null;
  document.addEventListener('pointerdown',e=>{ const h=e.target.closest('[data-drag]'); if(!h || e.button!==0 || e.target.closest('button,input,select,textarea,a')) return;
    const k=h.dataset.drag, el=$(CARDS[k]); if(!el) return; const app=$('#app').getBoundingClientRect(), r=el.getBoundingClientRect();
    drag={k,el,dx:e.clientX-r.left,dy:e.clientY-r.top,app,moved:false}; h.setPointerCapture?.(e.pointerId) });
  document.addEventListener('pointermove',e=>{ if(!drag) return; if(!drag.moved){ drag.moved=true; drag.el.classList.add('dragging-card') }
    UI.pos[drag.k]={x:Math.round(e.clientX-drag.app.left-drag.dx), y:Math.round(e.clientY-drag.app.top-drag.dy)}; placeCards() });
  document.addEventListener('pointerup',()=>{ if(!drag) return; drag.el.classList.remove('dragging-card'); if(drag.moved) saveUI(); drag=null });
  document.addEventListener('dblclick',e=>{ if(e.target.closest('button,input,select,textarea')) return;
    const d=e.target.closest('[data-dockh]'); if (d){ toggleDock(d.dataset.dockh); window.getSelection?.()?.removeAllRanges(); return }
    const h=e.target.closest('[data-drag]'); if(!h) return; delete UI.pos[h.dataset.drag]; saveUI(); placeCards() });
  document.addEventListener('click',e=>{ const b=e.target.closest('[data-dockbtn]'); if (b) toggleDock(b.dataset.dockbtn); const x=e.target.closest('[data-dockclose]'); if (x) closeDock(x.dataset.dockclose) });
  initDockClose();
  window.addEventListener('resize',placeCards) })();

window.addEventListener('resize',()=>applyVB());


/* ---------- plan underlay: a scanned / photographed plan behind the 2D plan, scaled by one known measurement ----------
   structure.underlay = { asset | url, x, y, w, h (cm, top-left, before rotation), rot (deg about the centre), opacity (0–1), note? }
   Calibration (plan mode, side panel): click both ends of a known length, type the real length in cm; the image is scaled about the first point. */
const CAL = { mode:null, a:null, b:null, drag:null, bar:null };
function underlayPanel(u){ const on=UI.view.underlay!==false;
  return `<div class="eyebrow">תכנית מקור</div>
    <div class="toggles"><label><input type="checkbox" data-view="underlay" ${on?'checked':''}> הצגת התמונה מתחת לתכנית</label></div>
    <div class="ul-ctl"><label>שקיפות <input type="range" id="ulOp" min="10" max="100" value="${Math.round((u.opacity??0.5)*100)}"></label>
      <div class="ul-btns"><button class="pbtn" id="ulCal">כיול סקייל</button><button class="pbtn" id="ulMove">הזזה וסיבוב</button></div>
      <div class="ul-info">${Math.round(u.w)} × ${Math.round(u.h)} ס״מ${u.rot?` · סיבוב ${u.rot}°`:''}</div></div>` }
function wireUnderlayPanel(side){ const op=side.querySelector('#ulOp'); if(!op) return;
  op.onchange=()=>saveUnderlay({opacity:op.value/100},'שקיפות תכנית מקור');
  side.querySelector('#ulCal').onclick=()=>calStart('cal'); side.querySelector('#ulMove').onclick=()=>calStart('move') }
async function saveUnderlay(patch,label){ const c=homeCtx(); const st=c.structure; if(!st?.underlay) return;
  await tx(label||'תכנית מקור', ()=>write('structures',{...st, underlay:{...st.underlay,...patch}, updatedAt:nowIso()})) }
function calBar(html){ if(!CAL.bar){ CAL.bar=document.createElement('div'); CAL.bar.className='card calbar'; document.body.appendChild(CAL.bar) } CAL.bar.hidden=!html; CAL.bar.innerHTML=html||'' }
function calStop(){ CAL.mode=null; CAL.a=CAL.b=CAL.drag=null; calBar(''); svg.style.cursor=''; document.querySelectorAll('.calmarks').forEach(n=>n.remove()) }
function calStart(mode){ if(!homeCtx().structure?.underlay) return; CAL.mode=mode; CAL.a=CAL.b=CAL.drag=null; svg.style.cursor='crosshair'; calUi() }
function calUi(){
  if (CAL.mode==='cal'){
    if(!CAL.a) calBar(`<b>כיול סקייל</b> לחצו על קצה אחד של מידה ידועה בתמונה (למשל רוחב ספה או קו מידה בתכנית) <button class="pbtn" id="calX">ביטול</button>`);
    else if(!CAL.b) calBar(`<b>כיול סקייל</b> עכשיו על הקצה השני <button class="pbtn" id="calX">ביטול</button>`);
    else { const d=Math.hypot(CAL.b[0]-CAL.a[0],CAL.b[1]-CAL.a[1]);
      calBar(`<b>כיול סקייל</b> המרחק בין הנקודות שסומנו הוא כרגע ${Math.round(d)} ס״מ. מה המרחק האמיתי? <input id="calReal" type="number" min="1" step="any" placeholder="ס״מ" dir="ltr"> <button class="pbtn pri" id="calOk">החלה</button> <button class="pbtn" id="calX">ביטול</button>`);
      const inp=document.getElementById('calReal'); inp?.focus(); if(inp) inp.onkeydown=e=>{ if(e.key==='Enter') document.getElementById('calOk').click(); if(e.key==='Escape') calStop() } }
  } else if (CAL.mode==='move'){
    calBar(`<b>הזזה וסיבוב</b> גררו את הרקע על הקנבס <button class="pbtn" id="calRl">↺ 0.5°</button><button class="pbtn" id="calRr">↻ 0.5°</button> <button class="pbtn pri" id="calX">סיום</button>`) }
  const q=id=>document.getElementById(id);
  if(q('calX')) q('calX').onclick=calStop;
  if(q('calOk')) q('calOk').onclick=async()=>{ const real=parseFloat(q('calReal').value); const d=Math.hypot(CAL.b[0]-CAL.a[0],CAL.b[1]-CAL.a[1]);
    if(!(real>0)||!(d>0)){ toast('צריך מספר חיובי'); return }
    const f=real/d, u=homeCtx().structure.underlay, cx=u.x+u.w/2, cy=u.y+u.h/2, ncx=CAL.a[0]+(cx-CAL.a[0])*f, ncy=CAL.a[1]+(cy-CAL.a[1])*f, w=u.w*f, h=u.h*f;
    calStop(); await saveUnderlay({x:ncx-w/2,y:ncy-h/2,w,h},'כיול סקייל'); toast(`הסקייל עודכן (×${f.toFixed(3)})`) }
  if(q('calRl')) q('calRl').onclick=()=>saveUnderlay({rot:Math.round(((homeCtx().structure.underlay.rot||0)-0.5)*10)/10},'סיבוב תכנית מקור');
  if(q('calRr')) q('calRr').onclick=()=>saveUnderlay({rot:Math.round(((homeCtx().structure.underlay.rot||0)+0.5)*10)/10},'סיבוב תכנית מקור') }
function calMarks(){ document.querySelectorAll('.calmarks').forEach(n=>n.remove()); if(CAL.mode!=='cal'||!CAL.a) return;
  const g=el('g',{class:'calmarks'},svg), dot=(p)=>{ el('circle',{cx:p[0],cy:p[1],r:6,fill:'#c2541f',stroke:'#fff','stroke-width':2},g) };
  dot(CAL.a); if(CAL.b){ dot(CAL.b); el('line',{x1:CAL.a[0],y1:CAL.a[1],x2:CAL.b[0],y2:CAL.b[1],stroke:'#c2541f','stroke-width':3,'stroke-dasharray':'8 5'},g) } }
svg.addEventListener('pointerdown',e=>{ if(!CAL.mode) return; e.stopImmediatePropagation(); e.preventDefault();
  const pt=toPlan(e.clientX,e.clientY);
  if (CAL.mode==='cal'){ if(!CAL.a) CAL.a=pt; else if(!CAL.b) CAL.b=pt; else return; calMarks(); calUi() }
  else if (CAL.mode==='move'){ const u=homeCtx().structure?.underlay; if(!u) return; CAL.drag={from:pt,x:u.x,y:u.y,el:svg.querySelector('.underlay image'),u}; svg.setPointerCapture?.(e.pointerId) } },true);
svg.addEventListener('pointermove',e=>{ if(CAL.mode!=='move'||!CAL.drag) return; e.stopImmediatePropagation(); const pt=toPlan(e.clientX,e.clientY), d=CAL.drag, nx=d.x+pt[0]-d.from[0], ny=d.y+pt[1]-d.from[1]; d.nx=nx; d.ny=ny;
  if(d.el){ d.el.setAttribute('x',nx); d.el.setAttribute('y',ny); if(d.u.rot) d.el.setAttribute('transform',`rotate(${d.u.rot} ${nx+d.u.w/2} ${ny+d.u.h/2})`) } },true);
svg.addEventListener('pointerup',e=>{ if(CAL.mode!=='move'||!CAL.drag) return; e.stopImmediatePropagation(); const d=CAL.drag; CAL.drag=null; if(d.nx!=null) saveUnderlay({x:Math.round(d.nx*10)/10,y:Math.round(d.ny*10)/10},'הזזת תכנית מקור') },true);
document.addEventListener('keydown',e=>{ if(e.key==='Escape'&&CAL.mode) calStop() });

/* the installed engine version, read from the Home's manifest.json (shown at the end of the ⋯ menu) */
let ENGINE_VER=null;
async function loadEngineVer(){ try{ const r=await fetch(new URL('../manifest.json',ENGINE_BASE)); if(r.ok){ const m=await r.json(); ENGINE_VER=m.engine||''; return ENGINE_VER } }catch{} ENGINE_VER=''; return '' }

/* delete a whole space with its structures, scenarios, placements and items (products stay in the shared catalog) */
async function deleteSpace(spId){ const scs=all('scenarios').filter(x=>x.spaceId===spId).map(x=>x.id), scSet=new Set(scs);
  for (const t of ['placements']) for (const r of all(t)) if (scSet.has(r.scenarioId)) await del(t,r.id);
  for (const id of scs) await del('scenarios',id);
  for (const r of all('structures')) if (r.spaceId===spId) await del('structures',r.id);
  for (const r of all('items')) if (r.homeSpaceId===spId) await del('items',r.id);
  await del('spaces',spId); UI.spaceId=null; UI.scenarioId=null; S.sel.clear(); HOME=null }

/* a new empty space (structure + current scenario) inside this Home; the same Home holds all of a household's spaces */
async function createEmptySpace(name,type,subtitle=''){ const t0=nowIso(), spId=newId('sp'), stId=newId('st'), scId=newId('sc'), base={schemaVersion:SCHEMA_VERSION,createdAt:t0,updatedAt:t0};
  const n=Math.max(0,...all('spaces').map(x=>x.sortOrder||0))+1;
  await S.repo.put('structures',{...base,id:stId,spaceId:spId,name:'מבנה בסיס',units:'cm',origin:'inner face of west wall × inner face of north wall; +x east, +y south',bounds:{x:-100,y:-100,w:1200,h:900},northAngle:0,geometry:{walls:[],openings:[],rooms:[],outdoor:[],annotations:{dimensions:[]}},sources:[]});
  await S.repo.put('scenarios',{...base,id:scId,spaceId:spId,structureId:stId,parentId:null,kind:'current',name:'מצב נוכחי',notes:null,finishes:{},wallFinishes:{}});
  await S.repo.put('spaces',{...base,id:spId,name,subtitle,type:type==='office'?'office':'home',activeStructureId:stId,sortOrder:n});
  UI.spaceId=spId; UI.scenarioId=null; S.sel.clear(); HOME=null; return spId }

/* ---------- first run: an empty Home offers a new space or the demo ---------- */
function showWelcome(){ const ld=$('#loading'); ld.hidden=false; svg.replaceChildren(); $('#side').innerHTML=''; $('#insp').hidden=true;
  if (ld.dataset.welcome==='1') return; ld.dataset.welcome='1';
  ld.innerHTML=`<div class="welcome"><b>הבית שלך ריק, ואפשר להתחיל</b>
    <p>הדרך הקלה: פתחו שיחה חדשה בפרויקט של הבית, שלחו תכנית או תמונה של הדירה וכתבו "בוא נתחיל". Claude יעבור איתכם על הסקייל, הקירות והריהוט.</p>
    <p>אפשר גם להתחיל כאן:</p>
    <div class="wbtns"><input id="wName" placeholder="שם הבית (למשל: הדירה שלנו)" maxlength="60"><button class="pbtn pri" id="wNew">יצירת בית ריק</button><button class="pbtn" id="wDemo">לנסות בית לדוגמה</button></div>
    <div class="wmsg" id="wMsg"></div></div>`;
  const msg=t=>{ $('#wMsg').textContent=t||'' }, t0=nowIso();
  $('#wNew').onclick=async()=>{ try{ msg('יוצר…'); await createEmptySpace(($('#wName').value||'').trim()||'הבית שלי','home') }catch(e){ msg('היצירה נכשלה: '+(e?.message||e)) } };
  $('#wDemo').onclick=async()=>{ try{ msg('טוען דוגמה…'); const r=await fetch(new URL('seed/demo.json',ENGINE_BASE)); if(!r.ok) throw new Error('HTTP '+r.status); const b=await r.json();
      for (const t of ['structures','scenarios','products','items','placements','spaces']) for (const row of (b.tables[t]||[])) await S.repo.put(t,row);
    }catch(e){ msg('הטעינה נכשלה: '+(e?.message||e)) } } }

/* ---------- mods: local extensions that belong to one Home ----------
   home/mods.json = {"mods":[{"id":"switches","name":"מתגים","src":"home/mods/switches.js","enabled":true}]}
   Each src is an ES module of this Home whose default export receives an api (below) and returns hooks:
     plan(g,c,h)                      draw into an SVG group in plan units (cm); h = {el, scale, toPlan}
     panel {title, modes, html(c), bind(root,c)}   a section in the side panel (modes: plan / design / 3d)
     inspector {html(c,id), bind(box,c,id)}        the inspector card while one of its things is selected
     items3d(c) → [{id,x,y,rotation,elev,product,footprint}]   extra scene-only objects in 3D (built like products)
     lights(c) → {placementId: true|false}   turn light fixtures on / off in 3D (others follow day / night)
     pick(id)                         a click on one of its 3D objects (default: select it)
     key(e,id) → true when handled    keys while one of its things is selected
   A mod keeps its rows in its own collection "mod_<id>"; updates never touch home/ files or mod collections.
   Every hook runs inside try/catch: a broken mod is reported once and the rest of the app keeps working. */
const MODS=[]; let MODSEL=null; // {mod, id}
const MOD_ID=/^[a-z][a-z0-9-]{1,30}$/, modTable=id=>'mod_'+id.replace(/-/g,'_');
function modCall(m, hook, fn, fallback){ try { return fn() } catch(err){ console.error(`mod ${m.id}.${hook}`, err);
  const k=hook; if(!(m.failed||=new Set()).has(k)){ m.failed.add(k); toast(`תקלה בתוסף "${m.name}" (${hook}): ${err?.message||err}`) } return fallback } }
function modApi(m){ const table=modTable(m.id);
  const stamp=row=>{ const t=nowIso(); return {schemaVersion:SCHEMA_VERSION, createdAt:row.createdAt||t, ...row, updatedAt:t} };
  return Object.freeze({
    id:m.id, table, version:()=>ENGINE_VER,
    ctx:()=>current(), home:()=>homeCtx(),
    ui:()=>({mode:UI.mode, night:isNight(), store:!!current().store, view3d:UI.view3d, roomSel:UI.roomSel||null}),
    rows:()=>[...(S.rows[table]?.values()||[])], row:id=>S.rows[table]?.get(id)||null,
    put:row=>write(table, stamp(row)), remove:id=>del(table,id), tx:(label,fn)=>tx(label,fn),
    resolve:pl=>resolve(pl), roomOf:pt=>roomOf(current(),pt), footprint:pl=>footprint(pl,resolve(pl).product),
    select:id=>{ MODSEL=id?{mod:m.id,id}:null; if(id){ S.sel.clear(); S.wallSel=null } render() },
    selected:()=>MODSEL?.mod===m.id?MODSEL.id:null,
    focus3d:target=>{ if(!target) return; if(target.view && UI.view3d!==target.view){ if(UI.mode==='3d' && V3) switchView3d(target.view); else { UI.view3d=target.view; saveUI() } } if(UI.mode!=='3d') setMode('3d'); let n=0; const go=()=>{ if(V3){ V3.frameSpot(target); return } if(n++<40) setTimeout(go,250) }; whenRendered(go) },
    goto:mode=>setMode(mode),
    plan:{ el:(t,a,p)=>el(t,a,p), scale:()=>scale(), toPlan:(x,y)=>toPlan(x,y), svg },
    esc, toast, render, newId, nowIso, dockButtons:()=>dockBtn('insp'),
    setting:(k,v)=>{ const st=UI.mods||(UI.mods={}), o=st[m.id]||(st[m.id]={}); if(v===undefined) return o[k]; o[k]=v; saveUI(); render() },
  }) }
function modPlanLayers(c, L){ if (c.store) return; for (const m of MODS) if (m.hooks.plan){ const g=L('mod mod-'+m.id); modCall(m,'plan',()=>m.hooks.plan(g,c,{el:(t,a,p)=>el(t,a,p),scale,toPlan})) } }
function modPanels(c, side){ if (c.store) return; const body=side.querySelector('#modSlot')||side.querySelector('#sideBody')||side.querySelector('.side-body'); if(!body) return;
  for (const m of MODS){ const P=m.hooks.panel; if(!P || !(P.modes||['plan']).includes(UI.mode)) continue;
    const sec=document.createElement('section'); sec.className='modpanel'; sec.dataset.mod=m.id;
    sec.innerHTML=`<div class="eyebrow">${esc(P.title||m.name)}</div>`+modCall(m,'panel',()=>P.html(c),'');
    body.appendChild(sec); modCall(m,'panel',()=>P.bind?.(sec,c)) } }
function modInspector(c, box){ const m=MODS.find(x=>x.id===MODSEL.mod), I2=m?.hooks.inspector; if(!I2){ MODSEL=null; return false }
  const a=document.activeElement, fid=a?.closest?.('#insp')?a.id:null, s0=fid&&'selectionStart' in a?a.selectionStart:null;
  const html=modCall(m,'inspector',()=>I2.html(c,MODSEL.id),null); if(html==null){ MODSEL=null; return false }
  box.hidden=false; box.innerHTML=html; modCall(m,'inspector',()=>I2.bind?.(box,c,MODSEL.id));
  if (fid){ const f=document.getElementById(fid); if(f){ f.focus(); if(s0!=null) try { f.setSelectionRange(s0,s0) } catch {} } }
  return true }
function modItems3d(c){ const out=[]; for (const m of MODS) if (m.hooks.items3d){
    for (const it of modCall(m,'items3d',()=>m.hooks.items3d(c),[])||[]) if (it?.product) out.push({layer:'builtin', ...it, id:`mod:${m.id}:${it.id}`, locked:true, footprint:it.footprint||it.product.footprint}) }
  return out }
function modLights(c){ const out={}; for (const m of MODS) if (m.hooks.lights) Object.assign(out, modCall(m,'lights',()=>m.hooks.lights(c),{})||{}); return out }
function modPick(id){ if(typeof id!=='string' || !id.startsWith('mod:')) return false; const [,mid,...rest]=id.split(':'), m=MODS.find(x=>x.id===mid); if(!m) return true;
  const rid=rest.join(':'); if (m.hooks.pick) modCall(m,'pick',()=>m.hooks.pick(rid)); else { MODSEL={mod:m.id,id:rid}; S.sel.clear(); S.wallSel=null; render() } return true }
async function modKey(e){ const m=MODS.find(x=>x.id===MODSEL?.mod); if(!m?.hooks.key) return false; return !!(await modCall(m,'key',()=>m.hooks.key(e,MODSEL.id),false)) }
async function loadMods(){ let list=[];
  const root=new URL('../',ENGINE_BASE).href;
  try { const r=await fetch(new URL('home/mods.json',root),{cache:'no-store'}); if(r.ok){ const j=await r.json(); list=(Array.isArray(j?.mods)?j.mods:[]).filter(d=>d && MOD_ID.test(d.id||'') && typeof d.src==='string' && d.enabled!==false) } } catch {}
  for (const d of list){ const m={id:d.id, name:d.name||d.id, src:d.src, hooks:{}};
    try { const url=new URL(d.src, root); if(!url.href.startsWith(root+'home/mods/')) throw new Error('קובץ מחוץ לתיקיית התוספים');
      const table=modTable(m.id); S.rows[table]||=new Map();
      const mod=await import(url.href); m.hooks=(await mod.default(modApi(m)))||{}; MODS.push(m);
      S.repo.watch(table, rows=>{ S.rows[table]=new Map(rows.map(r=>[r.id,r])); if(!S.drag) render() }, ()=>{});
    } catch(err){ console.error('mod', d.id, err); toast(`התוסף "${m.name}" לא נטען: ${err?.message||err}`) } }
  if (MODS.length) render() }
function connect(repo){
  S.repo=repo;
  // saved views (shared) + "__go": a focus request a chat can write to steer the open page
  repo.watch('views', rows=>{ S.rows.views=new Map(rows.map(r=>[r.id,r])); S.views=rows.filter(r=>r.id!=='__go').sort((a,b)=>(b.createdAt||'').localeCompare(a.createdAt||'')); const go=rows.find(r=>r.id==='__go');
    if (go && go.at && go.at>S.loadedAt && go.at!==S.goAt){ S.goAt=go.at; openView(go, true) } if(popKind==='more') renderPop() }, ()=>{});
  TABLES.forEach(t=>repo.watch(t, rows=>{ S.rows[t]=new Map(rows.map(r=>[r.id,r])); S.loaded.add(t); if(!S.drag) render() },
    ()=>{ const ld=$('#loading'); ld.hidden=false; ld.innerHTML='<div><b>החיבור לנתונים נקטע</b>רענן את הדף כדי לנסות שוב.</div>' }));
  render();
}
/* ---------- "there is a new version" banner, for the Home's owner only ---------- */
// The page cannot reach GitHub, so each release is also published as a CSS-only npm package (tools/build-release-package.py).
const RELEASE_CSS='https://cdn.jsdelivr.net/npm/spaces-home-version@latest/release.css';
const newer=(a,b)=>a.localeCompare(b,undefined,{numeric:true})>0;
async function checkRelease(){
  const user=await window.claude?.use?.('user'); if (!(await user?.isOwner())) return;
  const installed=(await (await fetch('manifest.json',{cache:'no-store'})).json()).engine;
  const link=document.createElement('link'); link.rel='stylesheet'; link.href=`${RELEASE_CSS}?d=${new Date().toISOString().slice(0,10)}`;
  await new Promise((ok,no)=>{ link.onload=ok; link.onerror=no; document.head.append(link) });
  const raw=getComputedStyle(document.documentElement).getPropertyValue('--spaces-release').trim().replace(/^"|"$/g,'');
  const fresh=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(raw),c=>c.charCodeAt(0)))).filter(r=>newer(r.version,installed));
  let later; try { later=localStorage.getItem('spaces.later') } catch {}
  if (fresh.length && later!==fresh[0].version) releaseBanner(fresh);
}
function releaseBanner(fresh){
  const el=(tag,cls,text)=>{ const n=document.createElement(tag); if(cls) n.className=cls; if(text) n.textContent=text; return n };
  const box=el('section','card release'), more=el('details'), acts=el('div','release-acts'), later=el('button','mini','אחר כך');
  box.setAttribute('aria-label','עדכון זמין');
  more.append(el('summary','','מה חדש'));
  for (const r of fresh){ const ul=el('ul'); for (const d of r.details||[]) ul.append(el('li','',d)); more.append(el('b','',r.summary),ul) }
  later.type='button'; later.onclick=()=>{ try { localStorage.setItem('spaces.later',fresh[0].version) } catch {} box.remove() };
  acts.append(el('span','','לעדכון, כתבו ל-Claude: "תעדכן את הבית"'), later);
  box.append(el('b','release-t','יש גרסה חדשה'), el('p','',fresh.slice(0,2).map(r=>r.summary).join(' · ')+(fresh.length>2?` · ועוד ${fresh.length-2}`:'')), more, acts);
  $('#app').append(box);
}

(async()=>{
  if (window.__SPACES_SEED){ connect(new MemoryAdapter(window.__SPACES_SEED)); loadMods(); return }
  const db = window.claude?.use ? await window.claude.use('db') : null;
  if (!db){ $('#loading').innerHTML='<div><b>אין גישה לנתונים בתצוגה הזו</b>Spaces צריך מנוי Claude בתשלום, והדף נפתח מחשבון Claude שלך. אם זה המצב, בקשו מ-Claude לבדוק את ההרשאות של הדף (db).</div>'; return }
  connect(new ArtifactDbAdapter(db));
  loadMods();
  S.downloads = await window.claude.use('downloads');
  checkRelease().catch(()=>{}); // no package, offline, blocked: just no banner
})();
