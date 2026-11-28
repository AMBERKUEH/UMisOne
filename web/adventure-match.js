/* Adventure Match lives inside the existing AI Book modal. All state is local. */
(()=>{
 'use strict';
 const A=window.AdventureEngine,modal=document.getElementById('ai-booking-modal');
 if(!A||!modal)return;
 const assets=new URL('.',document.currentScript.src),sheet=document.createElement('link');
 sheet.rel='stylesheet';sheet.href=new URL('adventure-match.css',assets).href;document.head.append(sheet);
 const shell=modal.firstElementChild,oldNodes=[...shell.children];oldNodes.forEach(n=>{n.hidden=true;n.style.display='none';});
 shell.classList.add('sam-shell');
 const host=document.createElement('div');host.className='sam';shell.append(host);
 const key='sixt.adventure.chapters.v2',money=n=>'€'+n;
 const M=window.MysteryDiscovery, mysteryUI=M.ui({el,add,button});
 let prefs=M.defaults(),session=null,version=null,query='',rawFacts={};
 function choices(){return session?M.routes(facts,prefs):A.options(facts);}
 let wallet=A.newWallet(),facts={},selected=null,trips=[],tab='trips',filter='active',note='',celebration=null,waypoint=2,storageOK=true,opener=null;
 try{
   const s=JSON.parse(localStorage.getItem(key)||'null');
   if(s?.version===2&&s.wallet&&Array.isArray(s.wallet.completed)&&Array.isArray(s.wallet.owned)&&Number.isFinite(s.wallet.coins)&&Number.isFinite(s.wallet.xp)){
     wallet=s.wallet;facts=s.facts||{};rawFacts=s.rawFacts||{...facts};
     query=s.query||'';prefs={...M.defaults(),...s.prefs};session=s.session||null;version=s.versionChoice||null;
     selected=s.selected ? M.materialize(choices(),version||{id:s.selected}) : null;
     trips=Array.isArray(s.trips)?s.trips.filter(t=>t.route?.id&&Array.isArray(t.tasks)&&t.tasks.length===3):[];
   }
 }catch{storageOK=false;}
 function save(){try{localStorage.setItem(key,JSON.stringify({version:2,wallet,facts,selected:selected?.id,trips,prefs,session,versionChoice:version,query,rawFacts}));}catch{storageOK=false;}}
 function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}
 function add(n,...children){n.append(...children.filter(Boolean));return n;}
 function button(text,fn,cls='',disabled=false){const b=el('button',cls,text);b.type='button';b.disabled=disabled;b.onclick=fn;return b;}
 const paths={
  compass:'<circle cx="12" cy="12" r="9"/><path d="m16 8-2.5 5.5L8 16l2.5-5.5Z"/>',
  flag:'<path d="M5 21V4m0 0c5-5 9 5 14 0v10c-5 5-9-5-14 0"/>',
  user:'<circle cx="12" cy="8" r="3.5"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>',
  arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',pin:'<path d="M19 9c0 6-7 12-7 12S5 15 5 9a7 7 0 0 1 14 0Z"/><circle cx="12" cy="9" r="2"/>',
  check:'<path d="m5 12 4 4L19 6"/>',coin:'<circle cx="12" cy="12" r="9"/><path d="m12 6 4 6-4 6-4-6Z"/>',
  mountain:'<path d="m2 20 8-16 4 8 3-5 5 13ZM7 10l3 3 2-3"/>',
  waves:'<path d="M2 7c3-4 5 4 8 0s5 4 8 0 4 0 4 0M2 13c3-4 5 4 8 0s5 4 8 0 4 0 4 0M2 19c3-4 5 4 8 0s5 4 8 0 4 0 4 0"/>',
  stamp:'<path d="M5 15h14v5H5Zm4 0v-3c0-2-2-3-2-6a5 5 0 0 1 10 0c0 3-2 4-2 6v3M3 23h18"/>',
  search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>'
 };
 function icon(name){const n=el('span');n.innerHTML=`<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]||paths.compass}</svg>`;return n.firstChild;}
 function iconButton(name,label,fn,cls){const b=button('',fn,cls);b.setAttribute('aria-label',label);b.append(icon(name));return b;}
 function svg(markup,cls,label){const n=el('div',cls);n.innerHTML=markup;if(label){n.setAttribute('role','img');n.setAttribute('aria-label',label);}return n;}
 function avatar(mini=false){
   const visor=wallet.equipped==='visor',pack=wallet.equipped==='pack';
   return svg(`<svg viewBox="0 0 100 118" width="100%" height="100%" aria-hidden="true"><ellipse cx="50" cy="111" rx="32" ry="5" fill="#e6e7e9"/>${pack?'<rect x="16" y="64" width="68" height="43" rx="15" fill="#546a52"/>':''}<path d="M22 107V85Q22 61 50 61T78 85v22" fill="#FF5F00"/><path d="M37 64 50 80 63 64" fill="#e85600"/><path d="M42 58v12q8 9 16 0V58" fill="#e2a77c"/><ellipse cx="50" cy="37" rx="25" ry="29" fill="#f0be93"/><path d="M25 34Q19 5 48 5Q76 4 76 32L64 22Q42 33 27 22" fill="#242c32"/><circle cx="41" cy="39" r="2" fill="#29313a"/><circle cx="60" cy="39" r="2" fill="#29313a"/><path d="M43 51q7 6 14-1" fill="none" stroke="#905b40" stroke-width="2" stroke-linecap="round"/>${visor?'<rect x="23" y="30" width="55" height="17" rx="7" fill="#253641"/><path d="M28 33h43v10H28Z" fill="#67b6c4"/><path d="m34 33 12 10m8-10 12 10" stroke="#b6e5e7" stroke-width="3"/>':''}${pack?'<path d="M33 70v32m34-32v32" stroke="#354c39" stroke-width="7"/><path d="M33 88h34" stroke="#354c39" stroke-width="3"/>':''}<path d="M29 107v-18m42 18V89" stroke="#d64f00" stroke-width="2"/><text x="50" y="97" fill="white" text-anchor="middle" font-size="10" font-family="Arial" font-weight="900" font-style="italic">SIXT</text></svg>`,mini?'sam-mini-avatar':'sam-avatar',wallet.equipped==='visor'?'Avatar wearing Explorer Visor':pack?'Avatar wearing Trail Backpack':'Explorer avatar');
 }
 function photo(type,alt){const im=el('img');im.src=new URL('travel-images/'+type+'.jpg',assets).href;im.alt=alt;im.decoding='async';return im;}
 const kind=r=>r?.id.split(':')[1]||'lake';
 const level=()=>1+Math.floor(wallet.xp/300);
 function newTrip(){prefs=M.defaults();session=null;version=null;query='';rawFacts={};facts={};selected=null;tab='trips';filter='active';note='';celebration=null;save();render();}
 function switchTab(next){tab=next;note='';celebration=null;render();}
 function start(text){
   prefs={...M.defaults(),scope:/\bper person\b|\beach\b/i.test(text)?'person':'group'};
   query=text;rawFacts=A.parse(text,rawFacts);facts={...rawFacts};
   if(prefs.scope==='person' && facts.budget && facts.people) facts.budget=Math.round(facts.budget*facts.people*100)/100;
   facts.preferences={...prefs};session=null;version=null;selected=null;tab='trips';filter='active';celebration=null;
   if(!facts.city)note='Where are you starting? Choose Zurich, Munich or Berlin.';
   else if(!facts.people)note='How many are in your crew? Try “3 people”.';
   else if(facts.people<1||facts.people>7)note='Choose a crew of 1–7 people for these chapters.';
   else if(!facts.budget||facts.budget<=0)note='What is your group budget in euros? Try “budget €300”.';
   else if(facts.city==='Zurich'){
     const routes=M.routes(facts,prefs);
     if(routes.length){session=M.start(routes);note='';}
     else note='No chapters fit that budget yet. Try a larger budget or a smaller crew.';
   }
   else if(prefs.mode==='one'||prefs.domestic)note='These Swiss trip boundaries require a Zurich departure.';
   else{const routes=A.options(facts);selected=routes[0]||null;note=routes.length?'':'No chapters fit that budget yet. Try a larger budget or a smaller crew.';}
   save();render();
 }
 function credits(){
   const box=el('details','sam-credits');box.append(el('summary','','Photography credits'));
   for(const [label,file,license,url]of [
     ['Lake Zurich — Eluveitie','Lake_Zurich,_Switzerland.JPG','CC BY-SA 3.0','https://creativecommons.org/licenses/by-sa/3.0/'],
     ['Furka Pass — Eric T Gunther','Furka_Pass_Switzerland.JPG','CC BY-SA 3.0','https://creativecommons.org/licenses/by-sa/3.0/'],
     ['Rhine Falls — Einaz80','Rhine_Falls_Rheinfall.jpg','CC BY-SA 4.0','https://creativecommons.org/licenses/by-sa/4.0/']]){
      const a=el('a','',label),l=el('a','',license);a.href='https://commons.wikimedia.org/wiki/File:'+file;l.href=url;a.target=l.target='_blank';a.rel=l.rel='noopener';box.append(add(el('p'),a,document.createTextNode(' · '),l));
   }
   return box;
 }
 function empty(){
   const section=el('section','sam-hero'),collage=el('div','sam-collage');
   ['lake','mountain','falls'].forEach((k,i)=>collage.append(add(el('div','sam-photo'),photo(k,['Lake Zurich, Switzerland','Furka Pass in the Swiss Alps','Rhine Falls, Switzerland'][i]))));
   collage.append(add(el('span','sam-compass'),icon('compass')));
   const title=el('h1');add(title,document.createTextNode('Where to '),el('em','','next?'));
   add(section,collage,title,el('p','','Tell us your crew, city, and budget to unlock your road trip chapter.'));
   const form=el('form'),input=el('input');input.id='sam-request';input.placeholder=M.sample;input.maxLength=250;input.required=true;input.setAttribute('aria-label','City, crew and budget');
   input.value=query || (rawFacts.city ? [rawFacts.people+' people','in '+rawFacts.city,'budget €'+rawFacts.budget].join(', ') : M.sample);
   const submit=el('button','sam-send');submit.type='submit';submit.setAttribute('aria-label','Start your adventure');submit.append(icon('arrow'));
   form.append(add(el('div','sam-input'),icon('search'),input,submit));
   form.onsubmit=e=>{e.preventDefault();start(input.value);};
   section.append(form);
   return section;
 }
 function editTrip(){session=null;version=null;selected=null;note='';celebration=null;save();render();}
 function mystery(){
   return mysteryUI.selection({prefs,session,choices:choices(),
     update(i){save();render();host.querySelector('[data-box="'+i+'"]')?.focus();},
     explore(v){version=v;selected=M.materialize(choices(),v);waypoint=2;note='';celebration=null;save();render();}
   });
 }
 function routeStops(r){return [facts.city,r.stop || (kind(r)==='falls'?'Riverside Viewpoint':kind(r)==='mountain'?'Foothill Lookout':'Lakeside Promenade'),r.destination];}
 function map(r){
   const names=routeStops(r),k=kind(r),points=k==='falls'?[[85,202],[245,153],[365,82]]:k==='mountain'?[[85,90],[245,145],[390,192]]:[[85,100],[225,154],[385,188]];
   const [p,q,z]=points;
   const container=el('div','sam-map');
   const art=svg(`<svg viewBox="0 0 480 310" role="img" aria-label="${names.join(' to ')}"><defs><pattern id="sam-buildings" width="42" height="36" patternUnits="userSpaceOnUse"><rect x="8" y="8" width="13" height="8" rx="2" fill="#d5dbd0"/><rect x="28" y="21" width="8" height="10" rx="2" fill="#dce1d6"/></pattern></defs><rect width="480" height="310" fill="#edf0e8"/><path d="M-20 30Q90-10 125 55T280 25L340 0H0Z M310 150Q370 100 500 150V310H370Q420 240 310 150" fill="#dce6d3"/><path d="M140-10Q195 40 171 100T235 195Q255 240 280 320" fill="none" stroke="#c0dce3" stroke-width="33"/><path d="M-20 94Q90 85 160 120T500 90M-20 235Q100 200 160 215T500 240M90-10Q115 90 80 170T110 320M380-10Q330 65 390 160T370 310" fill="none" stroke="white" stroke-width="8"/><path d="M-20 94Q90 85 160 120T500 90M-20 235Q100 200 160 215T500 240" fill="none" stroke="#e3dfcd" stroke-width="2"/><rect x="20" y="45" width="100" height="210" fill="url(#sam-buildings)"/><rect x="295" y="38" width="140" height="190" fill="url(#sam-buildings)"/><text x="190" y="270" fill="#92b4c0" font-size="11" font-family="Arial" font-style="italic" transform="rotate(22 190 270)">SWITZERLAND</text><path class="sam-route-path" d="M${p[0]} ${p[1]} C${p[0]+65} ${p[1]-55},${q[0]-40} ${q[1]+30},${q[0]} ${q[1]} S${z[0]-50} ${z[1]-20},${z[0]} ${z[1]}" fill="none" stroke="#FF5F00" stroke-width="5" stroke-linecap="round"/>${points.map(([x,y],i)=>`<g class="sam-waypoint" data-stop="${i}" role="button" tabindex="0" aria-label="${names[i]}"><circle class="sam-pin-halo" cx="${x}" cy="${y}" r="17" fill="#FF5F0025"/><circle cx="${x}" cy="${y}" r="8" fill="${i===0?'#111827':'#FF5F00'}" stroke="white" stroke-width="3"/><rect x="${x-52}" y="${y-35}" width="104" height="18" rx="9" fill="#ffffffeb"/><text x="${x}" y="${y-23}" text-anchor="middle" font-family="Arial" font-size="9" font-weight="700" fill="#3e4a3c">${names[i]}</text></g>`).join('')}</svg>`);
   const caption=el('div','sam-map-stop');
   function update(){caption.replaceChildren(add(el('div'),el('div','sam-eyebrow','STOP '+(waypoint+1)+' OF 3'),el('strong','',names[waypoint])),el('span','sam-coins',waypoint===2?'Your next chapter':'Make a little detour'));}
   art.querySelectorAll('[data-stop]').forEach(n=>{const choose=()=>{waypoint=Number(n.dataset.stop);update();};n.addEventListener('click',choose);n.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();choose();}});});update();
   add(container,art,add(el('div','sam-map-label'),icon('compass'),document.createTextNode('YOUR ROAD TRIP')),caption);return container;
 }
 function car(r){
   const isSUV=kind(r)==='mountain'||r.car.seats>5;
   return svg(`<svg viewBox="0 0 350 120" width="100%" height="100%" aria-hidden="true"><defs><linearGradient id="sam-car-paint" x2="0" y2="1"><stop stop-color="#e5e9eb"/><stop offset=".5" stop-color="#acb4bc"/><stop offset="1" stop-color="#7d8993"/></linearGradient></defs><ellipse cx="174" cy="101" rx="139" ry="8" fill="#1118270d"/><path d="M35 78q2-16 25-20l35-${isSUV?31:25}q6-8 25-8h${isSUV?111:99}q14 0 24 11l29 29 31 5q13 3 13 17v9H32Z" fill="url(#sam-car-paint)" stroke="#64727d" stroke-width="1.5"/><path d="m103 35-29 25h77V35Zm56 0v25h94l-26-25Z" fill="#344b5a"/><path d="m108 39-18 16h57V39Zm57 0v16h75l-16-16Z" fill="#678593"/><path d="M37 74h278M155 35v53M260 63v25" fill="none" stroke="#7c8a95"/><rect x="164" y="67" width="14" height="3" rx="1.5" fill="#53636d"/><rect x="110" y="67" width="14" height="3" rx="1.5" fill="#53636d"/><path d="M33 78h17v9H33m275-16h17v10h-17" fill="#fff9dd"/><path d="M40 91h275" stroke="#37444c" stroke-width="5"/><circle cx="87" cy="91" r="20" fill="#222e38"/><circle cx="87" cy="91" r="11" fill="#b5bec7"/><circle cx="267" cy="91" r="20" fill="#222e38"/><circle cx="267" cy="91" r="11" fill="#b5bec7"/><circle cx="87" cy="91" r="4" fill="#5b6975"/><circle cx="267" cy="91" r="4" fill="#5b6975"/><text x="205" y="83" font-size="14" font-family="Arial" font-weight="900" font-style="italic" fill="#111827">SIXT</text></svg>`,'sam-car',r.car.name);
 }
 function lockChapter(){
   if(!selected)return;
   const before=wallet.coins,credited=A.lock(wallet,selected);
   if(!trips.some(t=>t.route.id===selected.id))trips.push({route:selected,facts:{...facts},tasks:[false,false,false],claimedAt:new Date().toISOString()});
   save();celebration=credited?{before,amount:selected.reward}:null;note=credited?'': 'This chapter is already in your passport.';render();
 }
 function kit(r){
   const locked=wallet.completed.includes(r.id),box=el('section','sam-card sam-kit');
   add(box,add(el('div','sam-kit-header'),el('span','sam-eyebrow','YOUR TRIP KIT'),el('span','sam-tag',r.car.seats+' seats · Automatic')),car(r),el('h3','',r.car.name.replace(/\b\w/g,c=>c.toUpperCase())),el('p','sam-reason',r.car.reason));
   for(const [label,value] of [['Rental',r.rental],['Fuel / Parking',r.travel],['Activities',r.activities]])add(box,add(el('div','sam-price-line'),el('span','',label),el('b','',money(value))));
   if(r.discount)add(box,add(el('div','sam-price-line'),el('span','','Chapter discount'),el('b','','−'+money(r.discount))));
   add(box,add(el('div','sam-total'),add(el('div'),el('p','sam-sub','Your chapter total'),el('span','sam-budget',money(facts.budget-r.total)+' under budget')),el('strong','',money(r.total))));
   add(box,add(el('div','sam-reward'),icon('stamp'),add(el('div'),el('strong','',locked?'A new chapter in your passport':'A little adventure. A lasting reward.'),el('span','',`+${r.reward} Coins · ${r.title.replace(/\b\w/g,c=>c.toUpperCase())} stamp`))));
   const cta=button(locked?'Chapter locked · Explore quests':'Lock In Chapter & Claim Rewards',()=>locked?switchTab('quests'):lockChapter(),'sam-primary full');cta.append(icon(locked?'check':'arrow'));box.append(cta);
   return box;
 }
 function reveal(){
   const wrap=el('section'),r=selected;
   if(session)wrap.append(button('← Back to Mystery Boxes',()=>{selected=null;version=null;celebration=null;note='';save();render();},'sam-link mb-back'));
   add(wrap,add(el('div','sam-title'),add(el('div'),el('div','sam-eyebrow','A LITTLE FURTHER. A LITTLE FREER.'),el('h2','',r.name),el('p','sam-sub',`${facts.city} · ${facts.people} travelers · ${money(facts.budget)} budget`)),button('Edit trip',editTrip,'sam-link')));
   const layout=el('div','sam-layout'),left=el('div');
   add(left,map(r),add(el('div','sam-map-caption'),icon('pin'),document.createTextNode(`${facts.city} → ${routeStops(r)[1]} → ${r.destination}`)),add(el('div','sam-section-title'),document.createTextNode('Pick your chapter'),el('span','','Swipe to explore')));
   const list=el('div','sam-chapters');list.setAttribute('aria-label','Adventure chapters');
   choices().forEach(route=>{
     const b=button('',()=>{version=null;selected=route;waypoint=2;note='';celebration=null;save();render();},'sam-chapter');b.dataset.route=route.id;b.setAttribute('aria-pressed',String(route.id===r.id));
     add(b,photo(kind(route),route.destination),add(el('div','sam-chapter-content'),el('strong','',route.name),el('div','sam-sub',route.car.name.replace(/\b\w/g,c=>c.toUpperCase())),add(el('div','sam-chapter-price'),el('span','',money(route.total)),el('span','sam-coins','+'+route.reward+' Coins'))));list.append(b);
   });add(left,list);add(layout,left,kit(r));wrap.append(layout);return wrap;
 }
 function stamp(t){return add(el('div','sam-stamp'),el('span','','SIXT WORLD'),icon(kind(t.route)==='mountain'?'mountain':'waves'),el('strong','',t.route.title.toUpperCase()),el('small','',t.route.destination+' · '+new Date(t.claimedAt).toLocaleDateString('en-GB',{day:'numeric',month:'short'})));}
 function emptyPanel(title,text,action){const box=el('div','sam-empty');add(box,icon('compass'),el('h3','',title),el('p','',text),button(action||'Find your next chapter',newTrip,'sam-primary full'));return box;}
 function past(){
   const wrap=el('section');add(wrap,add(el('div','sam-title'),add(el('div'),el('div','sam-eyebrow','YOUR GROWING COLLECTION'),el('h2','','Chapters collected'),el('p','sam-sub','Every stamp holds a little story.'))));
   if(!trips.length)return add(wrap,emptyPanel('Your story starts here','Choose a chapter to collect your first passport stamp.'));
   [...trips].reverse().forEach(t=>add(wrap,add(el('article','sam-card sam-past'),photo(kind(t.route),t.route.destination),add(el('div'),el('h3','',t.route.name),el('p','',t.facts.city+' → '+t.route.destination),el('p','',t.tasks.every(Boolean)?'All quests completed':'Chapter unlocked'),el('span','sam-coins','✓ '+t.route.title+' · +'+t.route.reward+' Coins')))));
   wrap.append(button('Open Passport & Gear',()=>switchTab('passport'),'sam-primary full'));return wrap;
 }
 function quests(){
   const wrap=el('section');add(wrap,add(el('div','sam-title'),add(el('div'),el('div','sam-eyebrow','GO BEYOND THE DESTINATION'),el('h2','','Small stops. Big stories.'),el('p','sam-sub','Make your chapter yours, one discovery at a time.'))));
   if(!trips.length)return add(wrap,emptyPanel('An adventure is waiting','Lock in a chapter to unlock your journey quests.'));
   [...trips].reverse().forEach(t=>{
     add(wrap,add(el('div','sam-section-title'),document.createTextNode(t.route.name),el('span','',t.tasks.filter(Boolean).length+' / 3 discoveries')));
     t.route.tasks.forEach((task,i)=>{
       const check=button('',()=>{t.tasks[i]=!t.tasks[i];save();render();},'sam-quest-check');check.setAttribute('aria-label',(t.tasks[i]?'Unmark ':'Complete ')+task);check.setAttribute('aria-pressed',String(t.tasks[i]));check.append(icon(t.tasks[i]?'check':'plus'));
       add(wrap,add(el('div','sam-card sam-quest'),check,add(el('div'),el('h4','',task),el('p','',t.tasks[i]?'Memory made. On to the next.':'Take your time. Enjoy the discovery.'))));
     });
   });return wrap;
 }
 function gearArt(id){return svg(id==='visor'?'<svg viewBox="0 0 120 70" width="95" height="65" aria-hidden="true"><path d="M12 25H3v22h12m96-22h8v22h-8" fill="#484f56"/><rect x="10" y="15" width="100" height="43" rx="16" fill="#263b47"/><rect x="17" y="22" width="86" height="29" rx="10" fill="#76b9c7"/><path d="m32 22 24 29m15-29 24 29" stroke="#b4e0e5" stroke-width="8"/><path d="M50 54q10-16 20 0" fill="#263b47"/></svg>':'<svg viewBox="0 0 100 100" width="64" height="70" aria-hidden="true"><path d="M37 20V12h26v8" fill="none" stroke="#384d3d" stroke-width="7"/><rect x="18" y="16" width="64" height="76" rx="18" fill="#789078"/><rect x="18" y="16" width="64" height="24" rx="12" fill="#546e55"/><rect x="29" y="54" width="42" height="27" rx="7" fill="#a2b29b"/><path d="M32 34v20m36-20v20" stroke="#344a36" stroke-width="6"/><rect x="45" y="60" width="10" height="12" rx="2" fill="#FF5F00"/></svg>','sam-gear-art');}
 function passport(){
   const wrap=el('section');add(wrap,add(el('div','sam-title'),add(el('div'),el('div','sam-eyebrow','COLLECT MOMENTS. MAKE YOUR MARK.'),el('h2','','Your explorer passport'))));
   const layout=el('div','sam-passport-layout'),left=el('div'),right=el('div'),profile=el('section','sam-card sam-profile');
   add(profile,avatar(),el('span','sam-level','LEVEL '+level()+' EXPLORER'),el('h3','','Ready for more.'),el('p','sam-sub',wallet.equipped?A.gear.find(g=>g.id===wallet.equipped)?.name:'Your journey looks good on you.'));
   const track=el('div','sam-xp'),bar=el('span');bar.style.width=(wallet.xp%300)/3+'%';track.append(bar);add(profile,track,el('p','sam-sub',`${wallet.xp%300} / 300 XP to Level ${level()+1}`));
   const stats=el('div','sam-stats');for(const [n,label]of [[wallet.coins,'Coins'],[wallet.completed.length,'Stamps'],[wallet.owned.length,'Gear']])stats.append(add(el('div'),el('strong','',n),el('span','',label)));profile.append(stats);left.append(profile);
   add(right,add(el('div','sam-section-title'),document.createTextNode('Passport stamps'),el('span','',trips.length+' collected')));
   const grid=el('div','sam-passport-grid');trips.forEach(t=>grid.append(stamp(t)));
   if(!trips.length)add(grid,el('p','sam-sub','Your first chapter is waiting to be stamped.'));right.append(grid);
   add(right,add(el('div','sam-section-title'),document.createTextNode('A little more you'),el('span','','GEAR SHOP')));
   const shop=el('div','sam-shop');
   A.gear.forEach(g=>{
     const owned=wallet.owned.includes(g.id),equipped=wallet.equipped===g.id,card=el('article','sam-card sam-gear');
     add(card,gearArt(g.id),el('h4','',g.name.replace(/\b\w/g,c=>c.toUpperCase())),el('p','',g.price+' Coins'));
     const b=button(equipped?'✓ Equipped':owned?'Equip':wallet.coins<g.price?`${g.price-wallet.coins} more Coins`:'Unlock',()=>{A.purchase(wallet,g.id);save();celebration={gear:true};render();},equipped?'equipped':'',equipped||(!owned&&wallet.coins<g.price));b.setAttribute('aria-label',(equipped?'Equipped ':owned?'Equip ':'Unlock ')+g.name);card.append(b);shop.append(card);
   });right.append(shop);add(layout,left,right);wrap.append(layout);wrap.append(credits());return wrap;
 }
 let animationFrame=null,confettiTimer=null;
 function render(){
   if(animationFrame)cancelAnimationFrame(animationFrame);if(confettiTimer)clearTimeout(confettiTimer);
   const scrollBefore=host.querySelector('.sam-scroll')?.scrollTop||0;
   host.replaceChildren();
   const top=el('div','sam-top'),seg=el('div','sam-segment');seg.setAttribute('role','tablist');seg.setAttribute('aria-label','Trip history');
   for(const [id,label] of [['active','Active'],['past','Past']]){const b=button(label,()=>{filter=id;tab='trips';celebration=null;render();});b.setAttribute('role','tab');b.setAttribute('aria-selected',String(filter===id&&tab==='trips'));seg.append(b);}
   const actions=el('div','sam-actions'),pill=button('',()=>switchTab('passport'),'sam-pill'+(celebration?' pop':''));pill.setAttribute('aria-label','Open avatar and coins');
   const pillText=el('span','',`Lv.${level()} · ${wallet.coins} Coins`);pillText.dataset.coins=String(wallet.coins);pillText.setAttribute('aria-live','polite');add(pill,avatar(true),pillText);
   add(actions,pill,iconButton('plus','Start a new trip',newTrip,'sam-round'),iconButton('close','Close Adventure Match',close,'sam-round sam-close'));add(top,seg,actions);host.append(top);
   const content=el('div','sam-scroll'),brand=el('div','sam-brand'),word=el('span','sam-wordmark');add(word,el('b','','/ '),document.createTextNode('SIXT'));add(brand,word,el('span','sam-eyebrow','ADVENTURE MATCH'));content.append(brand);
   if(note)content.append(el('p','sam-note',note));
   if(!storageOK)content.append(el('p','sam-note','Enable browser storage to keep your chapters on this device.'));
   if(celebration&&!celebration.gear){const s=add(el('div','sam-success'),icon('check'),el('span','',`Chapter unlocked. +${celebration.amount} Coins & a new passport stamp!`),button('View passport',()=>switchTab('passport'),'sam-link'));s.setAttribute('role','status');content.append(s);}
   content.append(tab==='passport'?passport():tab==='quests'?quests():filter==='past'?past():selected?reveal():session?mystery():empty());host.append(content);
   const nav=el('nav','sam-nav');nav.setAttribute('aria-label','Adventure navigation');
   for(const [id,label,glyph] of [['trips','Trips','compass'],['quests','Quests','flag'],['passport','Passport & Gear','user']]){
     const b=button('',()=>switchTab(id));b.setAttribute('role','tab');b.setAttribute('aria-selected',String(tab===id));add(b,icon(glyph),el('span','',label));nav.append(b);
   }
   add(host,add(el('div','sam-nav-wrap'),nav));
   if(celebration){
     const c=el('div','sam-confetti');c.setAttribute('aria-hidden','true');
     for(let i=0;i<28;i++){const bit=el('i');bit.style.setProperty('--x',(i*37%100)+'%');bit.style.setProperty('--c',['#FF5F00','#ffd09a','#89ac95','#d5dce2'][i%4]);bit.style.setProperty('--delay',(i%7)*.04+'s');c.append(bit);}host.append(c);
     confettiTimer=setTimeout(()=>c.remove(),2000);
     if(!celebration.gear&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
       const from=celebration.before,to=wallet.coins,start=performance.now();
       const animate=now=>{const pct=Math.min((now-start)/700,1);pillText.textContent=`Lv.${level()} · ${Math.round(from+(to-from)*(1-Math.pow(1-pct,3)))} Coins`;if(pct<1)animationFrame=requestAnimationFrame(animate);};animationFrame=requestAnimationFrame(animate);
     }
   }
   if(tab==='passport'&&celebration?.gear)content.scrollTop=scrollBefore;
 }
 function close(){modal.classList.add('hidden');modal.style.display='none';opener?.focus();}
 window.openAiBookingModal=()=>{opener=document.activeElement;modal.classList.remove('hidden');modal.style.display='flex';modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');modal.setAttribute('aria-label','SIXT Adventure Match');render();host.querySelector('button')?.focus();};
 window.closeAiBookingModal=close;
 window.runAiTripMatch=()=>{const input=document.getElementById('sam-request');if(input)start(input.value);};
 modal.addEventListener('keydown',e=>{
   if(e.key==='Escape'){e.preventDefault();close();}
   if(e.key==='Tab'){const items=[...host.querySelectorAll('button:not(:disabled),input,a,summary,[tabindex="0"]')].filter(n=>n.getClientRects().length);const first=items[0],last=items.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}
 });
 render();
})();
