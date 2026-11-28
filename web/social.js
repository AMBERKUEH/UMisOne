const palette = {orange:'#ff6500', blue:'#268bc0', green:'#288365', black:'#394454', purple:'#874fd8'};
const freeGear = {suit:['orange','blue','green','black'], hat:['cap','none'], back:['none']};
const titles = {avatar:'Avatar studio', rewards:'Driver rewards', community:'Driver plaza'};

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function field(title, input) {
  const label = el('label', title);
  label.append(input);
  return label;
}
function option(value, title) {
  const node = el('option', title);
  node.value = value;
  return node;
}
function section(title) {
  const node = el('section', null, 'soc-card');
  node.append(el('h2', title));
  return node;
}
function button(title, action, cls) {
  const node = el('button', title, cls);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}
function pair(tag, first, second, cls) {
  const node = el(tag, null, cls);
  node.append(first, second);
  return node;
}

// A depth-sorted orthographic avatar. Each part turns with the driver as one model.
function portrait(driver) {
  const canvas = el('canvas', null, 'soc-portrait');
  canvas.width = 600; canvas.height = 400;
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label','Driver avatar preview. Drag or use the arrow keys to rotate.');
  const g = canvas.getContext('2d');
  let angle = -.5, lastX = null;
  function draw() {
    if (!g) return;
    const faces = [];
    const suit = palette[driver.suit] || palette.orange;
    const coords = (x,y,z) => {
      const depth = z*Math.cos(angle) - x*Math.sin(angle);
      return [300+55*(x*Math.cos(angle)+z*Math.sin(angle)), 336-55*(y-.19*depth), depth+.19*y];
    };
    function block(x,y,z,w,h,d,color) {
      const pts = [[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]]
        .map(([a,b,c])=>coords(x+(a-.5)*w,y+b*h,z+(c-.5)*d));
      const planes = [[0,1,2,3],[4,7,6,5],[0,3,7,4],[1,5,6,2],[3,2,6,7],[0,4,5,1]];
      planes.forEach((indices,i)=>{
        const points = indices.map(k=>pts[k]);
        const tint = [.72,.95,.78,.84,1,.56][i];
        const rgb = [1,3,5].map(start=>Math.round(parseInt(color.slice(start,start+2),16)*tint));
        faces.push({points,depth:points.reduce((n,p)=>n+p[2],0)/4,color:'rgb('+rgb.join(',')+')'});
      });
    }
    block(-.43,0,.08,.67,.36,.94,'#202724'); block(.43,0,.08,.67,.36,.94,'#202724');
    block(-.43,.32,0,.58,1.06,.64,'#3d4847'); block(.43,.32,0,.58,1.06,.64,'#3d4847');
    block(0,1.36,0,1.55,1.45,.8,suit);
    block(0,1.37,.415,.08,1.35,.035,'#242b28');
    block(.42,2.31,.43,.36,.13,.034,'#fff3d5');
    for(const side of [-1,1]) {
      block(side*.97,1.55,0,.4,1.09,.63,suit);
      block(side*.97,1.28,0,.36,.31,.51,'#dba879');
    }
    if(driver.back==='pack') {
      for(const side of [-1,1]) block(side*.39,1.32,-.58,.55,1.55,.55,'#efb34b');
    }
    block(0,2.78,0,1.27,1.17,1.0,'#dfae83');
    for(const side of [-1,1]) block(side*.32,3.4,.53,.13,.15,.05,'#202724');
    block(0,3.11,.53,.36,.06,.04,'#87553c');
    if(driver.hat==='cap') {
      block(0,3.83,0,1.4,.29,1.1,'#292c28'); block(0,3.81,.52,1.45,.09,.71,suit);
    } else if(driver.hat==='crown') {
      block(0,3.82,0,1.42,.24,1.14,'#ffc74c');
      for(const x of [-.55,0,.55]) block(x,4.03,.36,.18,.24,.2,'#ffc74c');
    } else if(driver.hat==='visor') {
      block(0,3.35,.07,1.41,.27,1.04,'#273a49'); block(0,3.38,.62,1.18,.20,.06,'#62e0e6');
    }
    g.clearRect(0,0,canvas.width,canvas.height);
    g.fillStyle='rgba(80,56,27,.12)'; g.beginPath(); g.ellipse(300,337,85,16,0,0,Math.PI*2); g.fill();
    faces.sort((a,b)=>a.depth-b.depth).forEach(({points,color})=>{
      g.beginPath(); points.forEach(([x,y],i)=>i ? g.lineTo(x,y) : g.moveTo(x,y));
      g.closePath(); g.fillStyle=color; g.fill();
    });
  }
  canvas.onpointerdown=e=>{lastX=e.clientX;canvas.setPointerCapture(e.pointerId);};
  canvas.onpointermove=e=>{if(lastX!==null){angle+=(e.clientX-lastX)*.014;lastX=e.clientX;draw();}};
  canvas.onlostpointercapture=()=>{lastX=null;};
  canvas.onkeydown=e=>{
    if(['ArrowRight','ArrowLeft'].includes(e.key)){e.preventDefault();angle+=e.key==='ArrowRight'?.18:-.18;draw();}
  };
  draw();
  return {canvas,draw};
}

async function shrinkPhoto(file) {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type)) throw new Error('Choose a JPEG, PNG or WebP photo.');
  if (file.size>12*1024*1024) throw new Error('Choose a photo smaller than 12 MB.');
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = el('canvas');
    let size=768;
    for(let round=0; round<7; round++) {
      const ratio=Math.min(1,size/Math.max(bitmap.width,bitmap.height));
      canvas.width=Math.max(1,Math.round(bitmap.width*ratio));
      canvas.height=Math.max(1,Math.round(bitmap.height*ratio));
      const g=canvas.getContext('2d');
      g.fillStyle='#fff';g.fillRect(0,0,canvas.width,canvas.height);g.drawImage(bitmap,0,0,canvas.width,canvas.height);
      const photo=canvas.toDataURL('image/jpeg',.78).split(',')[1];
      if(photo.length<=56000) return photo;
      size=Math.floor(size*.75);
    }
    throw new Error('This image could not be resized. Choose another photo.');
  } finally { bitmap.close(); }
}

export async function mount(root, ctx) {
  const {api,go,page,params,signal}=ctx;
  const shell=el('div',null,'soc');
  const heading=el('h1',titles[page]);
  const notice=el('p',null,'soc-notice');notice.setAttribute('role','status');
  const body=el('div',null,'soc-layout');
  shell.append(heading,notice,body);root.replaceChildren(shell);
  let state=await api('/social/me');
  let locked=false;
  function message(text, error=false) {notice.textContent=text;notice.classList.toggle('error',error);}
  async function run(node, fn) {
    if(locked||signal.aborted) return;
    locked=true;node.disabled=true;message('');
    try {await fn();}
    catch(error){if(!signal.aborted) message(error.message,true);}
    finally {locked=false;node.disabled=false;}
  }

  function avatar() {
    body.replaceChildren();
    const driver={...state.avatar};
    const preview=section('Driver preview');preview.classList.add('soc-stage');
    const view=portrait(driver);
    const previewName=el('strong',driver.handle,'soc-name');
    const bubble=el('p',driver.speech,'soc-bubble');
    preview.append(view.canvas,previewName,bubble,el('small','Drag to rotate, or use the arrow keys.'));
    const form=el('form',null,'soc-card soc-form');
    form.append(el('h2','Customize your driver'));
    const handle=el('input');handle.value=driver.handle;handle.required=true;handle.maxLength=24;
    handle.oninput=()=>{previewName.textContent=handle.value;};
    form.append(field('Driver handle',handle));
    for(const [slot,label] of [['suit','Suit color'],['hat','Headgear'],['back','Back gear']]) {
      const select=el('select');
      freeGear[slot].forEach(v=>select.append(option(v,v[0].toUpperCase()+v.slice(1))));
      state.gear.filter(item=>item.owned&&item.slot===slot).forEach(item=>select.append(option(item.value,item.label)));
      select.value=driver[slot];select.onchange=()=>{driver[slot]=select.value;view.draw();};
      form.append(field(label,select));
    }
    const speech=el('input');speech.maxLength=90;speech.value=driver.speech;
    speech.placeholder='Share a short driving tip';speech.oninput=()=>{bubble.textContent=speech.value;};
    const save=el('button','Save avatar','primary');save.type='submit';
    form.append(field('Speech bubble',speech),save,button('Visit the gear shop',()=>go('rewards',params)));
    form.onsubmit=e=>{e.preventDefault();run(save,async()=>{
      state=await api('/social/avatar',{method:'PATCH',body:{...driver,handle:handle.value.trim(),speech:speech.value.trim()}});
      avatar();message('Avatar saved.');
    });};
    body.append(preview,form);
  }

  function rewards() {
    body.replaceChildren();
    const balance=section('Your wallet');balance.classList.add('soc-wallet');
    balance.append(el('strong',state.balance.toLocaleString()+' coins','soc-balance'),
      el('p',state.activity.confirmed+' confirmed rentals · '+state.activity.visits+' destinations explored'),
      button('Reservation history',()=>go('rentals')));
    const missions=section('Missions');
    state.missions.forEach(mission=>{
      const label=pair('div',el('strong',mission.label),el('small','+'+mission.amount+' coins'));
      const claim=button(mission.claimed?'Claimed':mission.eligible?'Claim coins':'In progress',()=>run(claim,async()=>{
        state=await api('/social/claims/'+mission.id,{method:'PUT'});rewards();message('Mission coins added to your wallet.');
      }));
      claim.disabled=mission.claimed||!mission.eligible;
      missions.append(pair('div',label,claim,'soc-row'));
    });
    const shop=section('Avatar gear');shop.classList.add('soc-wide');
    const cards=el('div',null,'soc-shop');
    for(const item of state.gear) {
      const card=el('article',null,'soc-gear');
      const display=portrait({...state.avatar,[item.slot]:item.value});
      display.canvas.tabIndex=-1;
      const action=button(item.equipped?'Equipped':item.owned?'Equip gear':'Unlock for '+item.price+' coins',()=>run(action,async()=>{
        if(!item.owned) state=await api('/social/gear/'+encodeURIComponent(item.id)+'?expected_price='+item.price,{method:'PUT'});
        state=await api('/social/avatar',{method:'PATCH',body:{[item.slot]:item.value}});
        rewards();message(item.label+' equipped.');
      }),'primary');
      action.disabled=item.equipped||(!item.owned&&state.balance<item.price);
      card.append(display.canvas,el('h3',item.label),el('p',item.owned?'In your wardrobe':item.price+' coins'),action);
      cards.append(card);
    }
    shop.append(cards);body.append(balance,missions,shop);
  }

  async function community() {
    let destinationId=params.destinationId||'';
    const destinations=[], trips=[];
    let morePlaces=true,moreTrips=true;
    async function loadPage(path,rows) {
      const next=await api(path+'?limit=100&offset='+rows.length);rows.push(...next);return next.length===100;
    }
    const [hasPlaces,hasTrips,chosenPlace,chosenTrip]=await Promise.all([
      loadPage('/destinations',destinations),loadPage('/trips',trips),
      destinationId?api('/destinations/'+encodeURIComponent(destinationId)):null,
      params.tripId?api('/trips/'+encodeURIComponent(params.tripId)):null
    ]);
    morePlaces=hasPlaces;moreTrips=hasTrips;
    const composer=section('Share a story');composer.classList.add('soc-composer');
    const form=el('form',null,'soc-form');
    const place=el('select'),filter=el('select'),trip=el('select');
    place.required=true;
    const placesButton=button('Load more destinations',()=>run(placesButton,async()=>{
      morePlaces=await loadPage('/destinations',destinations);refreshChoices();
    }));
    const tripsButton=button('Load more trips',()=>run(tripsButton,async()=>{
      moreTrips=await loadPage('/trips',trips);refreshChoices();
    }));
    function refreshChoices() {
      const savedPlace=place.value,savedFilter=filter.value,savedTrip=trip.value;
      place.replaceChildren(option('','Select destination'));filter.replaceChildren(option('','All destinations'));
      trip.replaceChildren(option('','No trip details'));
      const allPlaces=[...new Map([...destinations,...(chosenPlace?[chosenPlace]:[])].map(d=>[d.id,d])).values()];
      allPlaces.forEach(d=>{const title=d.name+', '+d.country;place.append(option(d.id,title));filter.append(option(d.id,title));});
      const allTrips=[...new Map([...trips,...(chosenTrip?[chosenTrip]:[])].map(t=>[t.id,t])).values()];
      allTrips.filter(t=>t.destination_id).forEach(t=>{
        const d=allPlaces.find(d=>d.id===t.destination_id);
        trip.append(option(t.id,[t.origin||'Saved trip',d?.name||'Saved destination',t.updated_at.slice(0,10)].join(' · ')));
      });
      place.value=savedPlace;filter.value=savedFilter;trip.value=savedTrip;
      placesButton.hidden=!morePlaces;tripsButton.hidden=!moreTrips;
    }
    refreshChoices();place.value=destinationId;filter.value=destinationId;
    const summary=el('p',null,'soc-help');
    async function selectTrip() {
      summary.textContent='';place.disabled=false;
      if(!trip.value) return;
      const t=trips.find(item=>item.id===trip.value)||chosenTrip;
      if(!t) return;
      if(![...place.options].some(opt=>opt.value===t.destination_id)) {
        const found=await api('/destinations/'+encodeURIComponent(t.destination_id));place.append(option(found.id,found.name+', '+found.country));
      }
      place.value=t.destination_id;place.disabled=true;
      summary.textContent='This post will share your departure ('+(t.origin||'unspecified')+') and group size ('+(t.party_size??'unspecified')+').';
    }
    trip.onchange=()=>selectTrip().catch(e=>message(e.message,true));
    if(chosenTrip?.destination_id){trip.value=chosenTrip.id;await selectTrip();}
    const caption=el('textarea');caption.maxLength=600;caption.required=true;caption.rows=4;
    caption.placeholder='What would another driver want to know?';
    const upload=el('input');upload.type='file';upload.accept='image/jpeg,image/png,image/webp';
    const preview=el('img',null,'soc-photo');preview.alt='Photo preview';preview.hidden=true;
    let photo=null,photoJob=0;
    const publish=el('button','Publish story','primary');publish.type='submit';
    const removePhoto=button('Remove photo',()=>{upload.value='';upload.onchange();});removePhoto.hidden=true;
    upload.onchange=async()=>{
      const ticket=++photoJob;photo=null;preview.hidden=true;removePhoto.hidden=true;
      const file=upload.files[0];publish.disabled=Boolean(file);
      if(!file) return;
      try{
        const result=await shrinkPhoto(file);
        if(ticket===photoJob){photo=result;preview.src='data:image/jpeg;base64,'+result;preview.hidden=removePhoto.hidden=false;}
      }catch(e){if(ticket===photoJob){upload.value='';message(e.message,true);}}
      finally{if(ticket===photoJob) publish.disabled=false;}
    };
    form.append(field('Include a saved trip',trip),tripsButton,summary,field('Destination',place),placesButton,
      field('Your story',caption),field('Photo (optional)',upload),preview,removePhoto,publish);
    composer.append(form);
    const stories=section('Destination stories');
    const list=el('div',null,'soc-feed');
    const older=button('Load older stories',()=>run(older,()=>loadStories(true)));
    stories.append(field('Show stories from',filter),list,older);
    body.replaceChildren(composer,stories);
    let last=null,feedSeq=0;
    function storyCard(s) {
      const card=el('article',null,'soc-story');card.dataset.storyId=String(s.id);
      const head=el('div',null,'soc-story-head');
      head.append(el('strong',s.handle),el('small',new Date(s.created_at).toLocaleDateString()));
      card.append(head,el('h3',s.destination_name+', '+s.country),el('p',s.caption,'soc-caption'));
      if(s.trip_summary) card.append(el('small','Shared trip · From '+(s.trip_summary.origin||'unspecified')+' · Party of '+(s.trip_summary.party_size??'unspecified')));
      if(s.has_photo) {
        const img=el('img',null,'soc-photo');img.alt='Trip photo from '+s.handle;img.hidden=true;
        const show=button('View trip photo',()=>run(show,async()=>{
          img.src=(await api('/social/stories/'+s.id+'/photo')).data_url;img.hidden=false;show.hidden=true;
        }));
        card.append(show,img);
      }
      const controls=el('div',null,'soc-actions');
      const vote=button((s.voted?'Voted':'Vote')+' · '+s.votes,()=>run(vote,async()=>{
        const updated=await api('/social/stories/'+s.id+'/vote',{method:'PUT',body:{value:!s.voted}});
        card.replaceWith(storyCard(updated));
      }));
      vote.disabled=s.mine;vote.setAttribute('aria-pressed',String(s.voted));
      controls.append(vote,button('Enter plaza',()=>go('explorer',{destinationId:s.destination_id,tripId:params.tripId,plaza:true})));
      if(s.trip_summary) {
        const requestId=crypto.randomUUID();
        const match=button('Match this trip',()=>run(match,async()=>{
          const own=await api('/social/stories/'+s.id+'/match',{method:'POST',body:{request_id:requestId}});
          go('rentals',{tripId:own.id,destinationId:own.destination_id});
        }),'primary');
        controls.append(match);
      }
      if(s.mine||ctx.user.role==='admin') {
        const remove=button('Delete',()=>{if(window.confirm('Delete this published story and its photo?'))run(remove,async()=>{
          await api('/social/stories/'+s.id,{method:'DELETE'});await loadStories();message('Story deleted.');
        });});controls.append(remove);
      }
      card.append(controls);return card;
    }
    async function loadStories(append=false) {
      const ticket=++feedSeq,query=new URLSearchParams({limit:'15'});
      if(filter.value)query.set('destination_id',filter.value);
      if(append&&last)query.set('before',last);
      const rows=await api('/social/stories?'+query);
      if(ticket!==feedSeq||signal.aborted)return;
      if(!append)list.replaceChildren();
      if(!append&&!rows.length)list.append(el('p','No stories here yet.','soc-help'));
      list.append(...rows.map(storyCard));last=rows.at(-1)?.id||null;older.hidden=rows.length<15;
    }
    filter.onchange=()=>loadStories().catch(e=>message(e.message,true));
    let requestId=crypto.randomUUID();
    form.oninput=()=>{requestId=crypto.randomUUID();};
    form.onsubmit=e=>{e.preventDefault();run(publish,async()=>{
      const data={destination_id:place.value,caption:caption.value.trim(),request_id:requestId,photo,trip_id:trip.value||null};
      await api('/social/stories',{method:'POST',body:data});
      requestId=crypto.randomUUID();caption.value='';upload.value='';upload.onchange();
      if([...filter.options].some(o=>o.value===place.value))filter.value=place.value;else filter.value='';
      await loadStories();message('Your story is published.');
    });};
    await loadStories();
    if(params.storyId&&/^\d+$/.test(params.storyId)){
      let selected=list.querySelector('[data-story-id="'+params.storyId+'"]');
      if(!selected) {
        try {
          const story=await api('/social/stories/'+params.storyId);
          selected=storyCard(story);list.prepend(selected);
        } catch(e) {message(e.message,true);}
      }
      if(selected&&!signal.aborted) {
        selected.classList.add('soc-selected');selected.tabIndex=-1;selected.focus({preventScroll:true});
        selected.scrollIntoView({block:'nearest'});
      }
    }
  }
  if(page==='avatar') avatar();
  else if(page==='rewards') rewards();
  else await community();
}
