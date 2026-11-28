// Land mask sampled at two-degree intervals from Natural Earth's public-domain 1:110m land polygons.
// https://www.naturalearthdata.com/downloads/110m-physical-vectors/110m-land/
const LAND = '/9//z///8ef/D//0/3/4B/7/P+B94P//HwCEgf///wcAQAD8//8fAAAIAKDP/w8AAAAAACDAewAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABgAAAAAAAAAAAAAAAAYAAAAAAAAAAAAAAADAAAAAAAAAAAAAAAAAAAAHAAAAAAAAAAAAAAAAAAAHAAAAAAAAAAAAAAAAAABwAAAAAAAAAAAAAAYAAAAA4AAAAAAAAAAAACCAAAAAAAAcAAAAAAAAAAAAIAABAAAAAPgAAAAAAAAAAAAAABAAAAAAAH4AAAAAAAAAAADAAwAAAAAAAPwAAAAAAAAAAICAHwAAAAAAAMA/AAAA8AAAAADg4Q8AAAAAAADAfwAAAOADAAAAwP8/AAAAAAAAAP4HAAAAPwAAAAD4/wcAAAAAAAAA/wEAAMA/AAAAAPz/BwAAAAAAAAD+BwAAgP8wAAAA8P8/AAAAAAAAAOD/AQAA8B8GAAAA/v8HAAAAAAAAAPj/AQAA/A8HAAAA/P8DAAAAAAAAAPD/AwAA+D8MAAAAwP8DAAAAAAAAAMD/HwAAwP/nAAAAAPg7AAAAAAAAAAD//wMAAPj/EQAAAAA+BgAAAAAAAADA//8BAAD8fwgAAAAAOAEAAAAAAAAA4P//AQAA/H8AAAAAAAACAAAAAAAAAMD//w8AAPj/AQAAAAAAaAAAAAAAAAAA//8/AADA/wcAAADwAPAhAAAAAAAAAPz//wAAAP8/AAAAQICABwAAAAAAAADA//8DAAD4/wMAAADmRh0AAAAAAAAAAPz/BwAAwP9/AAAAMB4YAAAAAAAAAADA/x8AAAD4/w8AAIDhBQAAAAAAAAAAAPj/AQAAgP//AQAAKBwAAAAAAAAAAACA/wcAABb//z8AAKCBAQAAAAAAAAAAAPwHAAD4////AQABBEAAAAAAAAAAAAD4HwAA8P///w8AAgAAAAAAAAAAAAAABAcAAOD///8zAAyAAwEAAAAAAAAAAAwAAADw////BQAO0IMBAAAAAAAAAMAHAAAA+P//fweAA/wgAAAAAAAAAAA/AAAAAP////cDeOAHBAAAAAACAAA8AwIAAPj//98/4IdfAAAAAAAAAAB4hAEAAPD//99/wJ+/AAAAAAAAAAA8IAAAAPj//+c/+P//BQAAAAAAAMAHAAAAAP7/f3/B//9fAAAAAAAAQD8QAAAA+P//fv7//z8AAAAAAACAPwgAAAD4///f////HwAAAAAAAPr/AAAAgP9z/////38AAAAAAAD8/wMAAAD/Afz///8/BAAAAACA//8BAADAH4D/////0QMAAAAA/v8HAADAMeD/////JwIAAAAA//8HAADwQP3///8/QgAAAAD4/38AAICj7/7///8HAAAAAPz/PwAA4NGD/////xgAAADA//8LAAC+r/////8DAAAA8P+/CADA//f///8/AAAAgP//EwDA//////8fAAAA/P//AAD+//////8AAAD8//4AQP3/////DwEA4P/3AwAD/////4EBAPh/PAAg5v///x8EYPg/PAAA5////wcB/v/DIADc////P4P//yAGgP3///+//v87hsH2////5/+fOQDf////+JeKD3Dg//8BGMcHgPp/ADDHB0D8AQA8PgBwBAD2A4AAAHsEAAB+gADQAAAAAAA=';
const TAU = Math.PI * 2;
const RAD = Math.PI / 180;
const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
const palette = {orange:'#ff6509',blue:'#4389da',green:'#579563',black:'#373842',purple:'#9469c6'};
const mapped = p => Number.isFinite(p?.latitude) && Number.isFinite(p?.longitude);
const vector = (lat, lon) => [Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD), Math.cos(lat * RAD) * Math.cos(lon * RAD)];

function landPoints() {
  const bytes = atob(LAND), result = [];
  let bit = 0;
  for (let lat = -89; lat < 90; lat += 2) {
    const count = Math.max(1, Math.round(180 * Math.cos(lat * RAD)));
    for (let col = 0; col < count; col++, bit++) {
      if (bytes.charCodeAt(bit >> 3) & (1 << (bit % 8))) {
        result.push(vector(lat, -180 + 360 * (col + .5) / count));
      }
    }
  }
  return result;
}
const land = landPoints();

function drawScene(canvas, model, actions, signal) {
  const g = canvas.getContext('2d');
  let lon = 12, lat = 27, zoom = 1, width = 0, height = 0, frame = 0;
  let pointer = null, hits = [], target = null, jumpStart = null, previous = 0;
  let position = [0, 1.2], keys = new Set(), plazaProjection;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const observe = new ResizeObserver(() => invalidate());
  observe.observe(canvas);

  function invalidate() {
    if (!frame && !signal.aborted) frame = requestAnimationFrame(paint);
  }
  function on(type, fn, options = {}) {
    canvas.addEventListener(type, fn, {...options, signal});
  }
  function dot(x,y,r,color) {
    g.fillStyle=color; g.beginPath(); g.arc(x,y,r,0,TAU); g.fill();
  }
  function polygon(points, color) {
    g.beginPath(); points.forEach(([x,y], i) => i ? g.lineTo(x,y) : g.moveTo(x,y));
    g.closePath(); g.fillStyle = color; g.fill();
  }
  function label(x,y,text, dark=false) {
    g.font = 'bold 12px system-ui'; const max = Math.max(90, Math.min(220, width - 42));
    let display = text;
    while (display.length > 1 && g.measureText(display+'…').width > max - 20) display = display.slice(0,-1);
    if (display !== text) display += '…';
    const w = g.measureText(display).width + 20;
    const bx = clamp(x-w/2, 6, width-w-6);
    const by = clamp(y-28, 45, height-65);
    g.fillStyle = dark ? '#232323' : '#fffef9';
    g.beginPath(); g.roundRect(bx, by, w, 25, 6); g.fill();
    g.fillStyle = dark ? '#fff' : '#252922'; g.textAlign='center'; g.fillText(display,bx+w/2,by+17);
    return {x:bx,y:by,w,h:25};
  }
  function avatar(x,y,s,person) {
    const suit = palette[person?.suit] || palette.orange;
    g.save(); g.translate(x,y); g.scale(s,s);
    g.fillStyle='#171b21'; g.fillRect(-6,-5,5,5); g.fillRect(1,-5,5,5);
    if (person?.back === 'pack') { g.fillStyle='#63747c'; g.fillRect(-11,-18,7,11); }
    g.fillStyle=suit; g.beginPath(); g.roundRect(-8,-22,16,18,5); g.fill();
    dot(0,-28,7.5,'#e7b68b');
    if (person?.hat === 'crown') polygon([[-8,-32],[-8,-40],[-4,-36],[0,-42],[4,-36],[8,-40],[7,-32]],'#ebac2a');
    else if (person?.hat !== 'none') {
      if (person?.hat !== 'visor') { g.beginPath(); g.arc(0,-30,8,Math.PI,TAU); g.fillStyle=suit; g.fill(); }
      g.fillStyle=suit; g.fillRect(-8,-32,19,3);
    }
    dot(4,-28,1,'#38312b'); g.restore();
  }

  function globe() {
    const night=model.night, x=width/2, y=height*.51;
    const r=Math.min(width*.335,height*.345)*zoom;
    const sl=Math.sin(lon*RAD), cl=Math.cos(lon*RAD), st=Math.sin(lat*RAD), ct=Math.cos(lat*RAD);
    function project([a,b,c]) {
      const z=a*sl+c*cl;
      return [x+r*(a*cl-c*sl), y-r*(b*ct-z*st), b*st+z*ct];
    }
    const shadow = g.createRadialGradient(x,y+r*1.16,0,x,y+r*1.16,r);
    shadow.addColorStop(0,night?'#0a101c80':'#85512e32'); shadow.addColorStop(1,'#00000000');
    g.save(); g.translate(0,y+r*1.16); g.scale(1,.11); g.translate(0,-(y+r*1.16));
    g.fillStyle=shadow; g.fillRect(x-r,y+r*.16,r*2,r*2); g.restore();
    function orbit(front) {
      g.save(); g.translate(x,y); g.rotate(-.31); g.scale(1,.29);
      g.beginPath(); g.arc(0,0,r*1.34,front?0:Math.PI,front?Math.PI:TAU);
      g.lineWidth=front?3.5:2; g.strokeStyle=night?'#fa996e99':'#e97a3f95'; g.stroke(); g.restore();
    }
    orbit(false);
    const sea=g.createRadialGradient(x-r*.42,y-r*.45,r*.04,x-r*.03,y-r*.02,r*1.07);
    [[0,night?'#3a4b64':'#fffef6'],[.65,night?'#253349':'#ffefcb'],[.88,night?'#172536':'#e9cda3'],[1,night?'#101a2c':'#cea67d']].forEach(([t,c])=>sea.addColorStop(t,c));
    g.beginPath(); g.arc(x,y,r,0,TAU); g.fillStyle=sea; g.fill();
    g.save(); g.clip();
    function line(points) {
      g.beginPath(); let visible=false;
      for (const p of points) {
        const [px,py,z]=project(p);
        if (z>=0) { if (visible) g.lineTo(px,py); else g.moveTo(px,py); }
        visible=z>=0;
      }
      g.stroke();
    }
    g.lineWidth=.7; g.strokeStyle=night?'#b4bbc134':'#8c724d3d';
    for (let a=-60;a<=60;a+=30) line(Array.from({length:91},(_,i)=>vector(a,i*4-180)));
    for (let a=-180;a<180;a+=30) line(Array.from({length:61},(_,i)=>vector(i*3-90,a)));
    g.fillStyle=night?'#f0ae74':'#af642f';
    g.beginPath();
    for (const p of land) {
      const [px,py,z]=project(p);
      if (z<=0) continue;
      const size=Math.max(.52,r*.0105), thin=size*(.23+.77*z);
      const angle=Math.atan2(py-y,px-x);
      g.moveTo(px+thin*Math.cos(angle),py+thin*Math.sin(angle));
      g.ellipse(px,py,thin,size,angle,0,TAU); g.closePath();
    }
    g.fill(); g.restore();
    orbit(true);
    const places=model.places.filter(mapped).map(place=>({place,p:project(vector(place.latitude,place.longitude))}))
      .filter(o=>o.p[2]>.015).sort((a,b)=>a.p[2]-b.p[2]);
    const selected=model.place;
    for (const {place,p:[px,py]} of places) {
      if(place.id===selected?.id) continue;
      dot(px,py,5,'#fffdf8'); dot(px,py,3.5,'#f25d00'); hits.push({x:px-7,y:py-7,w:14,h:14,place});
    }
    if (mapped(selected)) {
      const [px,py,z]=project(vector(selected.latitude,selected.longitude));
      if (z>.015) {
        const pad = (dy,scale) => Array.from({length:6},(_,i)=>[px+Math.cos(i*TAU/6)*12*scale,py+dy+Math.sin(i*TAU/6)*5*scale]);
        polygon(pad(2,1),'#b77740');polygon(pad(0,1),'#efbd83');polygon(pad(-1,.82),'#80a26d');
        avatar(px,py-2,.69,model.avatar);
        const box=label(px,py-31,selected.name,true);
        if(model.avatar?.speech) label(px,py-62,model.avatar.speech);
        hits.push({...box,place:selected},{x:px-11,y:py-27,w:22,h:36,place:selected});
      }
    }
  }

  // Orthographic 3D island. Both pointer picking and avatar movement use its ground plane.
  function plaza(time, dt) {
    const s=Math.min(width*.073,height*.11), cx=width/2, cy=height*.61;
    function proj(x,z,h=0) {return [cx+(x-z)*s,cy+(x+z)*s*.47-h*s];}
    plazaProjection = {s,cx,cy};
    const dx=Number(keys.has('arrowright')||keys.has('d'))-Number(keys.has('arrowleft')||keys.has('a'));
    const dz=Number(keys.has('arrowdown')||keys.has('s'))-Number(keys.has('arrowup')||keys.has('w'));
    if (dx||dz) {
      target=null;
      position=[clamp(position[0]+(dx+dz)*dt*2.7,-2.65,2.65),clamp(position[1]+(dz-dx)*dt*2.7,-2.65,2.65)];
    } else if (target) {
      const a=target[0]-position[0], b=target[1]-position[1], distance=Math.hypot(a,b);
      const travel=Math.min(dt*4,distance);
      if(distance<.02) target=null;
      else position=[position[0]+a/distance*travel,position[1]+b/distance*travel];
    }
    const jumpTime = jumpStart==null ? 1 : (time-jumpStart)/650;
    const jumpY=jumpTime<=1 ? Math.sin(Math.PI*jumpTime)*.88 : 0;
    if(jumpTime>=1) jumpStart=null;
    function box(x,z,h,a,b,c,colors) {
      const top=[proj(x,z,h+c),proj(x+a,z,h+c),proj(x+a,z+b,h+c),proj(x,z+b,h+c)];
      polygon([top[1],proj(x+a,z,h),proj(x+a,z+b,h),top[2]],colors[1]);
      polygon([top[2],proj(x+a,z+b,h),proj(x,z+b,h),top[3]],colors[2]);
      polygon(top,colors[0]);
    }
    const earth=['#94ac75','#ad7349','#cb9463'], tile=['#e7d3b4','#b6875e','#c89f77'];
    box(-3.2,-3.2,-.55,6.4,6.4,.55,earth);
    box(-2.9,-.6,.01,5.8,1.2,.04,tile); box(-.55,-2.9,.01,1.1,5.8,.04,tile);
    const objects=[];
    function item(x,z,draw) {objects.push({depth:x+z,draw});}
    function tree(x,z,scale) {
      item(x,z,()=>{
        box(x-.09,z-.09,0,.18,.18,.62,['#ad754c','#875e42','#a07755']);
        const [px,py]=proj(x,z,.46), h=s*scale;
        polygon([[px-h*.46,py],[px,py-h*1.39],[px+h*.46,py],[px,py+h*.16]],'#43836a');
        polygon([[px,py-h*1.39],[px+h*.46,py],[px,py+h*.16]],'#346955');
      });
    }
    tree(-2.6,1.3,1.03); tree(-2.6,-2.6,1.17); tree(2.55,-2.55,1.06); tree(2.65,1.7,.8);
    item(-1.35,-1.45,()=>{
      box(-2.2,-1.95,0,1.72,1.08,.9,['#f5eee1','#c8b8a4','#ead8c3']);
      box(-2.31,-2.05,.89,1.94,1.28,.18,['#ff8d40','#d04b13','#f7610c']);
      box(-1.82,-.85,.03,.85,.04,.67,['#adc9cd','#6b8790','#62818b']);
      const [px,py]=proj(-1.43,-1.42,1.29);
      hits.push({...label(px,py,'Rentals',true),route:'rentals'});
    });
    item(1.6,-1.5,()=>{
      box(.87,-1.7,0,.12,.12,.82,['#a77950','#7b5638','#a27350']);
      box(2.17,-1.7,0,.12,.12,.82,['#a77950','#7b5638','#a27350']);
      box(.77,-1.76,.42,1.64,.16,.75,['#f2e8cf','#a8845b','#d7b482']);
      for(let i=0;i<3;i++) box(.91+i*.43,-1.56,.64,.27,.02,.34,['#fff4d6','#dac9ae','#fff4d6']);
      const [px,py]=proj(1.57,-1.66,1.4);
      hits.push({...label(px,py,'Community',true),route:'community'});
    });
    item(-1.6,.65,()=>{
      const x=-2.38,z=.26;
      const tire=['#424846','#171c1b','#242a29'];
      for(const wheel of [.16,1.20]) box(x+wheel,z-.04,.03,.27,.7,.26,tire);
      box(x,z,.20,1.68,.68,.31,['#ff8e3b','#d75615','#ec651b']);
      box(x+.43,z+.06,.50,.82,.56,.27,['#758f96','#384f57','#4b6972']);
      box(x+.38,z+.02,.76,.91,.64,.08,['#ff9250','#d5591e','#f47b37']);
      box(x+1.68,z+.08,.31,.02,.15,.1,['#fff7cc','#fff3bd','#f3c37e']);
      const [px,py]=proj(x+.82,z+.34,.15);
      hits.push({x:px-s*.85,y:py-s*.62,w:s*1.7,h:s*.94,route:'rentals'});
    });
    const visible=model.stories.slice(0,4);
    visible.forEach((story,i)=>{
      const x=.98+(i%2)*.72, z=.87+Math.floor(i/2)*.8;
      item(x,z,()=>{
        const [px,py]=proj(x,z);
        avatar(px,py,s/44,story);
        hits.push({x:px-10,y:py-s,w:23,h:s,story});
      });
    });
    item(...position,()=>{
      const [px,py]=proj(...position);
      g.fillStyle='#30282039'; g.beginPath(); g.ellipse(px,py+2,s*.24,s*.10,0,0,TAU); g.fill();
      avatar(px,py-jumpY*s,s/37,model.avatar);
      if(model.avatar?.speech) label(px,py-(jumpY+1.10)*s,model.avatar.speech);
    });
    objects.sort((a,b)=>a.depth-b.depth).forEach(i=>i.draw());
    if(target || jumpStart!=null || dx || dz) invalidate();
  }

  function paint(time) {
    frame=0; if(signal.aborted||!g) return;
    width=canvas.clientWidth; height=canvas.clientHeight;
    if(!width||!height) return;
    const ratio=Math.min(devicePixelRatio||1,2);
    if(canvas.width!==Math.round(width*ratio)||canvas.height!==Math.round(height*ratio)) {
      canvas.width=Math.round(width*ratio); canvas.height=Math.round(height*ratio);
    }
    g.setTransform(ratio,0,0,ratio,0,0); g.clearRect(0,0,width,height); hits=[];
    if(model.plaza) plaza(time,Math.min((time-previous)/1000,.055));
    else globe();
    previous=time;
  }
  function local(e) {const b=canvas.getBoundingClientRect(); return [e.clientX-b.left,e.clientY-b.top];}
  function jump() {if(model.plaza&&jumpStart==null) {jumpStart=performance.now(); invalidate();}}
  function focus(place) {
    if(mapped(place)) {lon=place.longitude; lat=clamp(place.latitude-8,-82,82);}
    invalidate();
  }
  function stepZoom(amount) {zoom=clamp(zoom+amount,.7,1.65); invalidate();}
  on('pointerdown', e=>{
    if(pointer || e.button!==0) return;
    const [x,y]=local(e); pointer={id:e.pointerId,x,y,lon,lat,moved:false};
    canvas.setPointerCapture(e.pointerId); canvas.focus({preventScroll:true});
  });
  on('pointermove', e=>{
    if(!pointer || e.pointerId!==pointer.id) return;
    const [x,y]=local(e), a=x-pointer.x, b=y-pointer.y;
    if(Math.hypot(a,b)>5) pointer.moved=true;
    if(!model.plaza&&pointer.moved) {lon=pointer.lon-a*.34; lat=clamp(pointer.lat+b*.31,-88,88); invalidate();}
  });
  on('pointerup', e=>{
    if(e.pointerId!==pointer?.id) return;
    const moved=pointer.moved; pointer=null;
    if(moved) return;
    const [x,y]=local(e);
    const hit=hits.slice().reverse().find(h=>x>=h.x&&x<=h.x+h.w&&y>=h.y&&y<=h.y+h.h);
    if(hit?.place) actions.select(hit.place);
    else if(hit?.route) actions.route(hit.route);
    else if(hit?.story) actions.story(hit.story);
    else if(model.plaza && plazaProjection) {
      const {s,cx,cy}=plazaProjection, a=(x-cx)/s, b=(y-cy)/(s*.47);
      target=[clamp((a+b)/2,-2.65,2.65),clamp((b-a)/2,-2.65,2.65)];
      if(reduceMotion) {position=target;target=null;} invalidate();
    }
  });
  on('pointercancel',()=>{pointer=null;});
  on('keydown',e=>{
    const k=e.key.toLowerCase();
    if(model.plaza && ['arrowleft','arrowright','arrowup','arrowdown','w','a','s','d',' '].includes(k)) {
      e.preventDefault(); if(k===' ') jump(); else keys.add(k); invalidate();
    } else if(!model.plaza && ['arrowleft','arrowright','arrowup','arrowdown','+','-'].includes(k)) {
      e.preventDefault();
      if(k==='+'||k==='-') stepZoom(k==='+'?.1:-.1);
      else {lon+=(k==='arrowright'?12:k==='arrowleft'?-12:0); lat=clamp(lat+(k==='arrowup'?10:k==='arrowdown'?-10:0),-88,88);invalidate();}
    }
  });
  on('keyup',e=>keys.delete(e.key.toLowerCase())); on('blur',()=>keys.clear());
  signal.addEventListener('abort',()=>{observe.disconnect(); cancelAnimationFrame(frame);},{once:true});
  return {invalidate,focus,stepZoom,jump,resetPlaza(){position=[0,1.2];target=null;jumpStart=null;keys.clear();invalidate();}};
}
function tripTitle(t) {
  const date = new Date(t.created_at);
  const stamp = Number.isNaN(date.valueOf()) ? '' : ' · ' + date.toLocaleDateString(undefined,{month:'short',day:'numeric'});
  return (t.origin ? 'From ' + t.origin : 'Untitled trip') + (t.party_size ? ' · '+t.party_size+' traveling' : '') + stamp;
}
function option(item, label, selected) {
  return '<option value="'+esc(item.id)+'"'+(item.id===selected?' selected':'')+'>'+esc(label)+'</option>';
}
function act(key,title,primary=false) {
  return '<button type="button" data-act="'+key+'"'+(primary?' class="primary"':'')+'>'+title+'</button>';
}

export async function mount(root,ctx) {
  const {api,params,signal}=ctx;
  const path = id => '/trips/'+encodeURIComponent(id);
  const [places,trips,me] = await Promise.all([
    api('/destinations?limit=100'), api('/trips?limit=100'), api('/social/me')
  ]);
  const tripId=params.tripId||trips[0]?.id;
  let trip=tripId ? await api(path(tripId)) : null;
  const placeId=params.destinationId || trip?.destination_id;
  let place=places.find(p=>p.id===placeId) || trip?.suggestions.find(p=>p.id===placeId);
  if(!place && placeId) place=await api('/destinations/'+encodeURIComponent(placeId));
  if(trip?.destination_id && trip.destination_id!==place?.id && !places.some(p=>p.id===trip.destination_id)) {
    places.push(await api('/destinations/'+encodeURIComponent(trip.destination_id)));
  }
  if(signal.aborted) return;
  let morePlaces=places.length>=100, placeOffset=Math.min(100,places.length);
  let moreTrips=trips.length===100, tripOffset=trips.length;
  let olderMessages=trip?.messages.length===100, pendingMessage=null, busy=false, changingPlaza=0;
  let formOpen=false;
  const model={places,place:place||places[0]||null,avatar:me.avatar,stories:[],plaza:false,night:false};
  try {model.night=localStorage.getItem('sixt.world.globeTheme')==='night';} catch {}
  function addPlace(p) {if(p && !places.some(d=>d.id===p.id)) places.push(p);}
  function includeTrip(t) {if(t && !trips.some(entry=>entry.id===t.id)) trips.unshift(t);}
  addPlace(place); includeTrip(trip);
  root.className='ex-world';
  root.innerHTML=[
    '<header class="ex-title"><div><h1>World explorer</h1><p>Pick a place on the globe or plan a trip from your starting city.</p></div>',
    '<button type="button" data-act="gotoPlanner" class="ex-shortcut">Trip planner ↓</button></header>',
    '<div class="ex-layout"><section class="ex-left" aria-label="Destination explorer">',
    '<div class="ex-map"><div class="ex-hud"><div class="ex-map-mode"><i></i><span></span></div>',
    '<button type="button" data-act="theme" class="ex-theme"></button></div>',
    '<canvas tabindex="0" aria-label="Interactive globe. Drag or use arrow keys to rotate. Use the destination list to select a place."></canvas>',
    '<div class="ex-map-foot"><small class="ex-hint"></small><div class="ex-map-buttons"></div></div></div>',
    '<div class="ex-dock"><div class="ex-line"><h2>Destination dock</h2><button type="button" class="ex-mini" data-act="dock" aria-expanded="true">Collapse</button></div><div class="ex-dock-body"></div></div>',
    '</section><aside class="ex-plan" aria-label="Trip planner"><div class="ex-line"><h2>Trip planner</h2>',
    act('newTrip','+ New trip')+'</div><div class="ex-history"></div><div class="ex-plan-body"></div></aside></div>',
    '<dialog class="ex-rental-dialog" aria-labelledby="ex-rental-title"><h2 id="ex-rental-title">Trip for this rental</h2><div class="ex-rental-body"></div></dialog>',
    '<div class="ex-notice" role="status" aria-live="polite"></div>'
  ].join('');
  const q=s=>root.querySelector(s);
  const map=q('.ex-map'), notice=q('.ex-notice'), planner=q('.ex-plan');
  let timer=0;
  function announce(text,error=false) {
    if(signal.aborted) return;
    clearTimeout(timer); notice.textContent=text; notice.classList.toggle('ex-error',error);
    if(!error) timer=setTimeout(()=>{notice.textContent='';},5200);
  }
  function navigate(page, extra={}) {
    const shareTrip=page!=='community'||trip?.destination_id===model.place?.id;
    ctx.go(page,{tripId:shareTrip?trip?.id:undefined,destinationId:model.place?.id,...extra});
  }
  function startRental() {
    if(trip && trip.destination_id===model.place?.id) {navigate('rentals');return;}
    const d=model.place;if(!d)return;
    const dialog=q('.ex-rental-dialog');
    const available=trip && d.nearby_origins.some(origin=>origin.toLowerCase()===trip.origin?.toLowerCase());
    q('.ex-rental-body').innerHTML='<p>Find a rental for your visit to <strong>'+esc(d.name)+'</strong>.</p>'+
      (available ? act('rentalCurrent','Save to current trip from '+esc(trip.origin)+' &amp; find rentals'):'')+
      '<form data-form="rentalTrip"><label>Starting city<input name="origin" maxlength="160" required value="'+esc(d.nearby_origins[0]||'')+'"></label>'+
      '<label>Travelers<input name="party_size" type="number" required min="1" max="1000"></label>'+
      '<p class="ex-dialog-issue" role="alert"></p><div class="ex-actions"><button class="primary">Create trip &amp; find rentals</button>'+act('closeRental','Close')+'</div></form>';
    dialog.showModal();
  }
  const scene=drawScene(q('canvas'),model,{
    select:p=>selectPlace(p,false), route:page=>page==='rentals'?startRental():navigate(page),
    story:story=>navigate('community',{storyId:story.id})
  },signal);
  function worldUI() {
    map.classList.toggle('ex-night',model.night);
    q('.ex-map-mode span').textContent=model.plaza ? (model.place?.name+' plaza') : '3D globe';
    q('.ex-theme').textContent=model.night?'☀ Day':'☾ Night';
    q('.ex-theme').setAttribute('aria-label',model.night?'Switch globe to day':'Switch globe to night');
    q('.ex-hint').textContent=model.plaza?'Click to walk · WASD to move':'Drag to rotate · Arrow keys to turn';
    q('canvas').setAttribute('aria-label',model.plaza?'Destination plaza. Click to walk, use WASD or arrow keys to move and Space to jump.':'Interactive globe. Drag or use arrow keys to rotate. Use the destination list to select a place.');
    q('.ex-map-buttons').innerHTML=model.plaza ? act('globe','← Globe') + act('jump','Jump ↑') :
      '<button type="button" data-act="out" aria-label="Zoom out">−</button><button type="button" data-act="in" aria-label="Zoom in">+</button>';
    scene.invalidate();
  }
  function dock() {
    const d=model.place;
    const location=d ? '<div class="ex-selected"><div class="ex-coords">'+
      esc(d.country)+(mapped(d)?' &nbsp; / &nbsp; '+esc(d.latitude.toFixed(2))+'°, '+esc(d.longitude.toFixed(2))+'°':'')+
      '</div><h3>'+esc(d.name)+'</h3><p>'+esc(d.description)+'</p>'+
      (d.nearby_origins.length?'<div class="ex-nearby">Starting cities · '+esc(d.nearby_origins.join(' / '))+'</div>':'')+'</div>' : '';
    q('.ex-dock-body').innerHTML=(places.length ?
      '<label>Browse destinations<select name="place">'+places.map(p=>option(p,p.name+' · '+p.country,d?.id)).join('')+'</select></label>' :
      '<p class="ex-muted">There are no destinations in the catalog yet.</p>')+
      (morePlaces?act('morePlaces','Load more destinations'):'')+location+
      (d ? '<div class="ex-actions">'+(model.plaza?act('community','Read &amp; post stories',true)+act('rentals','Find rentals') :
        act('plaza','Enter plaza ↗',true)+act('choose',trip?.destination_id===d.id?'Destination saved ✓':trip?'Choose for this trip':'Plan a trip here')+act('community','Photos &amp; stories'))+'</div>':'');
    const choose=q('[data-act="choose"]');
    if(choose && trip?.destination_id===d?.id) choose.disabled=true;
    if(model.plaza) {
      const panel=document.createElement('div'); panel.className='ex-plaza-panel';
      panel.innerHTML='<div class="ex-line"><h3>Plaza stories</h3>'+act('community','Open community ↗')+'</div>'+
      (model.stories.length ? model.stories.slice(0,4).map(s=>'<button class="ex-story" type="button" data-story="'+esc(s.id)+'"><strong>'+esc(s.handle)+'</strong><span>'+esc(s.caption)+'</span></button>').join(''):'<p class="ex-muted">No stories here yet.</p>')+
      '<form data-form="speech"><label>Your avatar’s speech bubble<input maxlength="90" name="speech" value="'+esc(model.avatar.speech)+'"></label><button>Save bubble</button></form>';
      q('.ex-dock-body').append(panel);
    }
  }
  function selectPlace(p,focus=true) {
    if(!p) return;
    changingPlaza++; model.place=p; model.plaza=false;model.stories=[];addPlace(p);
    if(focus) scene.focus(p); worldUI();dock();
  }
  function history() {
    const opts=trips.map(t=>option(t,tripTitle(t),trip?.id)).join('');
    q('.ex-history').innerHTML=(trips.length ? '<label>Your trips<select name="trip">'+
      (!trip?'<option value="">New trip</option>':'')+opts+'</select></label>':'')+(moreTrips?act('moreTrips','Load earlier trips'):'');
  }
  function factsForm() {
    const origins=Array.from(new Set(places.flatMap(p=>p.nearby_origins)));
    return '<form data-form="facts"><div class="ex-facts"><label>Starting city<input name="origin" list="ex-origins" maxlength="160" value="'+
      esc(trip?.origin||'')+'" autocomplete="off"></label><label>Travelers<input name="party_size" type="number" min="1" max="1000" step="1" value="'+esc(trip?.party_size||'')+'"></label></div>'+
      '<datalist id="ex-origins">'+origins.map(o=>'<option value="'+esc(o)+'"></option>').join('')+'</datalist>'+
      '<label>Trip preferences <small>(optional)</small><textarea name="preferences" rows="2" maxlength="1200">'+esc(trip?.preferences||'')+'</textarea></label>'+
      '<button class="primary">'+(trip?'Save trip details':'Create trip')+'</button></form>';
  }
  function plannerUI() {
    const key=trip?.id||'';
    const previous=q('[name="content"]');
    const draft=previous?.dataset.trip===key ? previous.value : '';
    history();
    const selected=trip?.destination_id && (places.find(p=>p.id===trip.destination_id)||trip.suggestions.find(p=>p.id===trip.destination_id));
    const facts=!trip?'': '<div class="ex-summary"><div><strong>'+esc(trip.origin||'Starting city pending')+'</strong><span>'+
      (trip.party_size?esc(trip.party_size)+' traveler'+(trip.party_size===1?'':'s'):'Group size pending')+
      (trip.preferences?' · '+esc(trip.preferences):'')+'</span></div>'+act('editFacts',formOpen?'Close':'Edit')+'</div>';
    const messages=trip?.messages||[];
    const chat='<section class="ex-chat"><h3>Conversation</h3>'+
      (olderMessages?act('older','Earlier messages'):'')+
      '<div class="ex-messages" role="log">'+(messages.length?messages.map(m=>'<article class="ex-msg '+(m.role==='user'?'ex-you':'')+'"><strong>'+
        (m.role==='user'?'You':'Trip assistant')+'</strong><p>'+esc(m.content)+'</p></article>').join('') :
        '<p class="ex-muted">Tell the assistant where you’re starting, who’s coming and what you’d like to do.</p>')+'</div>'+
      '<form data-form="message"><label for="ex-message">Message the trip assistant</label><textarea id="ex-message" name="content" required maxlength="3000" rows="3"></textarea><button class="primary">Send message ↗</button></form></section>';
    const suggestions=trip?.suggestions||[];
    q('.ex-plan-body').innerHTML=facts+chat+
      (!trip ? '<div class="ex-manual">'+act('editFacts',formOpen?'Close trip details':'Enter trip details manually')+'</div>' : '')+
      (formOpen?factsForm():'')+
      (trip ? (selected ? '<div class="ex-chosen"><small>Saved destination</small><strong>'+esc(selected.name)+'</strong>'+act('rentals','Find rentals →',true)+'</div>':'')+
        (suggestions.length?'<section class="ex-suggest"><h3>Nearby suggestions</h3>'+suggestions.map(p=>'<div class="ex-option"><div><strong>'+esc(p.name)+'</strong><small>'+
          esc(p.country)+'</small></div><button data-place="'+esc(p.id)+'" type="button">Explore</button>'+
          '<button data-save="'+esc(p.id)+'" type="button"'+(p.id===trip.destination_id?' disabled':'')+'>'+(p.id===trip.destination_id?'Saved ✓':'Choose')+'</button></div>').join('')+'</section>':'') : '');
    const composer=q('[name="content"]'); composer.dataset.trip=key; composer.value=draft;
    const log=q('.ex-messages'); if(log) log.scrollTop=log.scrollHeight;
  }
  async function setTrip(t,focus=false) {
    if(signal.aborted) return;
    trip=t; includeTrip(t);
    const i=trips.findIndex(item=>item.id===t.id); trips[i]=t;
    olderMessages=t.messages.length===100;
    if(t.destination_id) {
      const saved=places.find(p=>p.id===t.destination_id)||t.suggestions.find(p=>p.id===t.destination_id)||await api('/destinations/'+encodeURIComponent(t.destination_id));
      addPlace(saved); if(focus) selectPlace(saved);
    }
    formOpen=false;plannerUI();dock();
  }
  async function enterPlaza() {
    const d=model.place; if(!d) return;
    const epoch=++changingPlaza;
    const [stories]=await Promise.all([api('/social/stories?destination_id='+encodeURIComponent(d.id)),api('/social/visits/'+encodeURIComponent(d.id),{method:'POST'})]);
    if(epoch!==changingPlaza||signal.aborted) return;
    model.stories=stories;model.plaza=true;scene.resetPlaza();worldUI();dock();
    map.scrollIntoView({block:'nearest'});q('canvas').focus({preventScroll:true});
  }
  function goPlanner() {planner.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'});}
  async function choose(p) {
    if(!p) return;
    if(!trip) {
      formOpen=true;plannerUI();goPlanner(); const field=q('[name="origin"]');
      if(field&&!field.value && p.nearby_origins.length) field.value=p.nearby_origins[0];
      field?.focus({preventScroll:true}); return;
    }
    const updated=await api(path(trip.id),{method:'PATCH',body:{destination_id:p.id,expected_revision:trip.revision}});
    selectPlace(p);await setTrip(updated);announce(p.name+' saved to your trip.');
  }
  async function command(action) {
    switch(action) {
      case 'theme':
        model.night=!model.night;
        try{localStorage.setItem('sixt.world.globeTheme',model.night?'night':'day');}catch{}
        worldUI();break;
      case 'dock': {
        const body=q('.ex-dock-body'), button=q('[data-act="dock"]');body.hidden=!body.hidden;
        button.textContent=body.hidden?'Expand':'Collapse';button.setAttribute('aria-expanded',String(!body.hidden));break;
      }
      case 'in':scene.stepZoom(.17);break;
      case 'out':scene.stepZoom(-.17);break;
      case 'plaza':await enterPlaza();break;
      case 'jump':scene.jump();break;
      case 'globe':changingPlaza++;model.plaza=false;worldUI();dock();break;
      case 'community':navigate('community');break;
      case 'rentals':if(model.plaza) startRental();else navigate('rentals',{destinationId:trip?.destination_id||model.place?.id});break;
      case 'rentalCurrent':
        await choose(model.place);q('.ex-rental-dialog').close();navigate('rentals');break;
      case 'closeRental':q('.ex-rental-dialog').close();break;
      case 'gotoPlanner':goPlanner();break;
      case 'choose':await choose(model.place);break;
      case 'editFacts':formOpen=!formOpen;plannerUI();break;
      case 'newTrip':
        trip=null;formOpen=false;pendingMessage=null;olderMessages=false;plannerUI();dock();goPlanner();q('[name="content"]')?.focus();break;
      case 'morePlaces':{
        const next=await api('/destinations?limit=100&offset='+placeOffset);next.forEach(addPlace);
        placeOffset+=next.length;morePlaces=next.length===100;dock();scene.invalidate();break;
      }
      case 'moreTrips':{
        const next=await api('/trips?limit=100&offset='+tripOffset);
        next.forEach(t=>{if(!trips.some(i=>i.id===t.id))trips.push(t);});tripOffset+=next.length;moreTrips=next.length===100;history();break;
      }
      case 'older': {
        const currentLog=q('.ex-messages'), oldHeight=currentLog.scrollHeight;
        const page=await api(path(trip.id)+'/messages?limit=100&before='+trip.messages[0].id);
        trip.messages=page.concat(trip.messages);olderMessages=page.length===100;plannerUI();
        const log=q('.ex-messages');log.scrollTop=log.scrollHeight-oldHeight;break;
      }
    }
  }
  async function run(fn,control) {
    if(busy||signal.aborted)return;
    busy=true;notice.textContent='';
    const dialogIssue=q('.ex-dialog-issue');if(dialogIssue)dialogIssue.textContent='';
    const originText=control?.textContent;
    const composer=control?.form?.dataset.form==='message' ? control.form.elements.content : null;
    if(composer) composer.readOnly=true;
    if(control?.tagName==='BUTTON'){control.disabled=true;control.textContent='Working…';}
    root.setAttribute('aria-busy','true');
    try { await fn(); }
    catch(e){
      if(signal.aborted)return;
      announce(e.message||'The request could not be completed.',true);
      if(dialogIssue)dialogIssue.textContent=e.message;
      if(e.status===409 && trip) {
        try {
          const draft=q('[name="content"]')?.value || '';
          await setTrip(await api(path(trip.id)));
          q('[name="content"]').value=draft;
          announce(e.message+' The latest trip details are now displayed.',true);
        } catch {}
      }
      if(control?.name==='trip') control.value=trip?.id||'';
    } finally {
      busy=false; root.removeAttribute('aria-busy');
      if(composer?.isConnected)composer.readOnly=false;
      if(control?.isConnected && control.tagName==='BUTTON') {
        control.disabled=false;if(control.textContent==='Working…') control.textContent=originText;
      }
    }
  }
  root.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b||b.disabled)return;
    if(b.dataset.story){navigate('community',{storyId:b.dataset.story});return;}
    if(b.dataset.place){selectPlace(trip?.suggestions.find(p=>p.id===b.dataset.place));map.scrollIntoView({block:'nearest'});return;}
    if(b.dataset.save){run(()=>choose(trip?.suggestions.find(p=>p.id===b.dataset.save)),b);return;}
    if(b.dataset.act)run(()=>command(b.dataset.act),b);
  },{signal});
  root.addEventListener('change',e=>{
    const el=e.target;
    if(el.name==='place')selectPlace(places.find(p=>p.id===el.value));
    if(el.name==='trip' && el.value) {
      if(busy) {el.value=trip?.id||'';return;}
      run(async()=>{const t=await api(path(el.value));pendingMessage=null;await setTrip(t,true);},el);
    }
  },{signal});
  root.addEventListener('submit',e=>{
    e.preventDefault();
    const form=e.target, data=new FormData(form);
    run(async()=>{
      if(form.dataset.form==='rentalTrip') {
        const d=model.place,origin=String(data.get('origin')).trim();
        const eligible=d.nearby_origins.some(city=>city.toLowerCase()===origin.toLowerCase());
        if(d.nearby_origins.length && !eligible) {
          const input=form.elements.origin;
          input.setCustomValidity('Choose a starting city listed for this destination: '+d.nearby_origins.join(', '));
          input.reportValidity();input.addEventListener('input',()=>input.setCustomValidity(''),{once:true});return;
        }
        if(!form.dataset.createdTrip) {
          const result=await api('/trips',{method:'POST',body:{origin,party_size:Number(data.get('party_size'))}});
          form.dataset.createdTrip=result.id;
          form.elements.origin.readOnly=true;form.elements.party_size.readOnly=true;
          await setTrip(result);
        }
        if(eligible) await choose(d);
        q('.ex-rental-dialog').close();navigate('rentals');
      } else if(form.dataset.form==='facts') {
        const body={origin:String(data.get('origin')).trim()||null,party_size:data.get('party_size')?Number(data.get('party_size')):null,preferences:String(data.get('preferences')).trim()};
        if(trip) body.expected_revision=trip.revision;
        const result=await api(trip?path(trip.id):'/trips',{method:trip?'PATCH':'POST',body});
        await setTrip(result);announce('Trip details saved.');
      } else if(form.dataset.form==='message') {
        const content=String(data.get('content')).trim();
        if(!content) {announce('Enter a message before sending.',true);return;}
        if(!trip) {
          trip=await api('/trips',{method:'POST',body:{}});
          form.elements.content.dataset.trip=trip.id;
          includeTrip(trip); history();dock();
        }
        if(!pendingMessage || pendingMessage.content!==content || pendingMessage.trip!==trip.id)
          pendingMessage={content,trip:trip.id,id:crypto.randomUUID()};
        const result=await api(path(trip.id)+'/messages',{method:'POST',body:{content,expected_revision:trip.revision,request_id:pendingMessage.id}});
        pendingMessage=null;form.elements.content.value='';
        await setTrip(result);q('[name="content"]')?.focus({preventScroll:true});
      } else if(form.dataset.form==='speech') {
        const profile=await api('/social/avatar',{method:'PATCH',body:{speech:String(data.get('speech')).trim()}});
        model.avatar=profile.avatar;scene.invalidate();dock();announce('Speech bubble saved.');
      }
    },form.querySelector('button[type="submit"],button:not([type])'));
  },{signal});
  root.addEventListener('keydown',e=>{
    if(e.target.name==='content' && e.key==='Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();e.target.form.requestSubmit();
    }
  },{signal});
  worldUI();dock();plannerUI();scene.focus(model.place);
  if(params.plaza==='true' && model.place) await run(enterPlaza);
  return ()=>clearTimeout(timer);
}
