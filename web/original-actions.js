/* Data bindings for the original SIXT globe's dialogs and action buttons. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const put = (id, text) => { if ($(id)) $(id).textContent=text ?? ''; };
  const setLabel = (node,text) => { if(node) node.textContent=text; };
  const ctl = name => document.querySelector('[onclick="'+name+'()"]');
  const api = (path, options) => window.OriginalAPI.api(path,options);
  const send = (path, method, body) => api(path,{method,...(body!==undefined?{body}:{})});
  const enc = encodeURIComponent;
  const busy=new Set();
  async function action(key,fn,auth=true) {
    if(busy.has(key)) return;
    busy.add(key);
    try {
      if(auth) await OriginalAPI.ensureAuth();
      return await fn();
    } catch(e) { showToast(e.message || 'The request could not be completed.'); }
    finally { busy.delete(key); }
  }
  function node(tag,cls,...children) {
    const el=document.createElement(tag);
    if(cls) el.className=cls;
    el.append(...children.filter(c=>c!=null));return el;
  }
  function button(label,callback,cls,disabled=false) {
    const b=node('button',cls,label);b.type='button';b.disabled=disabled;b.onclick=callback;return b;
  }
  const orange='bg-[#FF5F00] hover:bg-[#E05300] text-white shadow';
  const chip='text-[11px] px-2.5 py-1 rounded-full bg-orange-50 hover:bg-orange-100 text-[#FF5F00] border border-orange-200 font-bold transition';
  const muted='bg-slate-500/15 opacity-55';
  const blank=text=>node('div','theme-card rounded-2xl p-3 text-xs opacity-75',text);
  const scenePlace=()=>islandsData[state.activeIslandIndex];
  const route=(params={})=>{showToast(params.tripId?'Opening station and date selection…':'Opening your saved bookings…');location.assign(OriginalAPI.base+'/application#rentals'+(Object.keys(params).length?'?'+new URLSearchParams(params):''));};
  let trip=null, loadedTrip=false, request=null, upload=null, photoTicket=0, photoRequest=null;
  let concierge=null, conciergeHistory=[];
  const conciergeWelcome=facts=>({facts,message:'Tell me where and when you need a car, and I’ll find live SIXT options.',offers:[]});
  function renderConciergeHistory(){
    const card=$('ai-match-result');
    let history=card.querySelector('[data-concierge-history]');
    if(!history){
      history=node('div','space-y-2 overflow-y-auto text-xs');
      history.dataset.conciergeHistory='true';
      history.style.maxHeight='220px';
      card.insertBefore(history,$('ai-res-reason'));
      card.parentElement.style.maxHeight='min(90vh, 850px)';
      card.parentElement.style.overflowY='auto';
    }
    history.replaceChildren(...conciergeHistory.map(turn=>{
      let content=turn.content;
      if(turn.role==='assistant'){
        try{content=JSON.parse(content).message || '';}catch{}
      }
      const bubble=node('div',turn.role==='user'
        ? 'rounded-xl bg-white/75 border border-orange-200 p-2 ml-5'
        : 'rounded-xl bg-orange-100/75 p-2 mr-5',content);
      bubble.style.whiteSpace='pre-line';
      return bubble;
    }));
    history.hidden=!conciergeHistory.length;
    history.scrollTop=history.scrollHeight;
  }
  const matches=new Map();
  function remember(t) {
    trip=t;state.currentTrip=t;loadedTrip=true;
    for(const d of t?.suggestions || []) {
      if(!islandsData.some(p=>p.id===d.id)) islandsData.push({...d,shortName:d.name,code:d.country,
        icon:'📍',chassis:'sedan',color:'#FF5F00',carName:d.name,position:null});
    }
    return t;
  }
  async function latest() {
    if(loadedTrip) return trip;
    const [t]=await api('/trips?limit=1');
    return remember(t ? await api('/trips/'+enc(t.id)) : null);
  }
  async function destinationTrip(place) {
    await latest();
    if(!place || trip?.destination_id===place.id) return trip;
    let offset=0;
    for (;;) {
      const rows=await api('/trips?limit=100&offset='+offset);
      const found=rows.find(t=>t.destination_id===place.id);
      if(found) return await api('/trips/'+enc(found.id));
      if(rows.length<100) return null;
      offset+=rows.length;
    }
  }
  function displayAI(message) {
    if(concierge) {
      const result=concierge;
      renderConciergeHistory();
      put('ai-res-badge',result.booking_id?'Vehicle selected':'Rental concierge');
      put('ai-res-car',result.booking_id?'Review your rental':result.facts?.pickup || 'How can I help?');
      put('ai-res-station',[result.facts?.pickup_date,result.facts?.return_date].filter(Boolean).join(' → '));
      put('ai-res-price','');
      setLabel($('ai-res-price').nextElementSibling,'');
      const last=conciergeHistory.at(-1);
      let lastReply='';
      if(last?.role==='assistant'){try{lastReply=JSON.parse(last.content).message;}catch{}}
      put('ai-res-reason',message || (lastReply===result.message?'':result.message));
      $('ai-res-reason').style.whiteSpace='pre-line';
      const choices=(result.offers || []).map(offer=>{
        const price=offer.total;
        const amount=price?.value != null ? ' · '+price.value+' '+(price.currency_code || '') : '';
        return button('• '+offer.name+(offer.seats?' · '+offer.seats+' seats':'')+amount,
          ()=>chooseConciergeOffer(offer.id),chip);
      });
      choices.push(button('WHAT YOUR AGENT CAN DO',()=>askConcierge('What can you do?'),chip));
      choices.push(button('New trip',()=>{remember(null);concierge=conciergeWelcome({});conciergeHistory=[];request=null;displayAI();},chip));
      $('ai-quick-chips').replaceChildren(...choices);
      const book=ctl('confirmAiBooking');
      const canReview=Boolean(result.booking_id || result.search_id);
      book.disabled=!canReview;
      book.hidden=!canReview;
      setLabel(book,result.booking_id?'Review booking details →':'Review filled rental form →');
      return;
    }
    const suggestions=trip?.suggestions || [];
    if(message) {
      put('ai-res-badge','Trip planner');
      put('ai-res-car','Trip request');
      put('ai-res-station','');
      put('ai-res-reason',message);
      ctl('confirmAiBooking').disabled=true;
      const reset=trip ? button('New trip',()=>{remember(null);request=null;$('ai-trip-input').value='';displayAI();},chip) : null;
      if(reset) reset.disabled=busy.has('ai-edit') && ctl('runAiTripMatch').disabled;
      $('ai-quick-chips').replaceChildren(...(reset?[reset]:[]));
      return;
    }
    const destination=suggestions.find(d=>d.id===trip?.destination_id) || islandsData.find(d=>d.id===trip?.destination_id);
    const messages=trip?.messages || [];
    const reply=messages.slice().reverse().find(m=>m.role==='assistant')?.content;
    put('ai-res-badge',destination?'Selected destination':'Trip planner');
    put('ai-res-car',destination?.name || (trip?.origin?'From '+trip.origin:'Plan your trip'));
    put('ai-res-station',[trip?.origin,trip?.party_size ? trip.party_size+' travelers' : ''].filter(Boolean).join(' · '));
    $('ai-res-price').firstChild.textContent='';setLabel($('ai-res-price').querySelector('span'),'');setLabel($('ai-res-price').nextElementSibling,'');
    put('ai-res-reason',message || reply || 'Where are you starting from, and how many people are traveling?');
    $('ai-res-reason').style.whiteSpace='pre-line';
    const book=ctl('confirmAiBooking');book.disabled=!trip?.destination_id || !trip?.party_size;
    setLabel(book,'Find rental vehicles →');
    const choices=suggestions.map((d,index)=>button((destination?.id===d.id?'✓ ':'')+d.name,()=>selectAiChip(index),chip));
    if(trip) choices.push(button('New trip',()=>{remember(null);request=null;$('ai-trip-input').value='';displayAI();},chip));
    $('ai-quick-chips').replaceChildren(...choices);
  }
  function openAiBookingModal() {
    return action('ai-open',async()=>{
      await latest();
      if(trip) remember(await api('/trips/'+enc(trip.id)));
      if(trip){
        const saved=await api('/trips/'+enc(trip.id)+'/concierge');
        conciergeHistory=saved.history || [];
        const reply=saved.history?.slice().reverse().find(m=>m.role==='assistant');
        if(reply){try{concierge=JSON.parse(reply.content);}catch{concierge=conciergeWelcome(saved.facts);}}
        else concierge=conciergeWelcome(saved.facts);
        concierge.facts=saved.facts;
        if(!saved.search_id){
          if(concierge.search_id || concierge.booking_id){
            concierge.message='When would you like to pick up and return your car?';
          }
          delete concierge.search_id;delete concierge.booking_id;concierge.offers=[];
        }
      }
      else {concierge=conciergeWelcome({});conciergeHistory=[];}
      displayAI();$('ai-booking-modal').classList.remove('hidden');$('ai-trip-input').focus();
    });
  }
  function askConcierge(content,offer_id){
    return action('ai-edit',async()=>{
      if(!await latest()) remember(await send('/trips','POST',{}));
      const key=JSON.stringify([content,offer_id,trip.id]);
      if(request?.key!==key) request={key,id:crypto.randomUUID()};
      const match=ctl('runAiTripMatch');match.disabled=true;
      const previous=concierge;
      try{
        concierge=await send('/trips/'+enc(trip.id)+'/concierge','POST',
          {content,request_id:request.id,...(offer_id?{offer_id}:{})});
        conciergeHistory=(await api('/trips/'+enc(trip.id)+'/concierge')).history || [];
        request=null;
        $('ai-trip-input').value='';
        displayAI();
      }catch(e){concierge=previous;displayAI();throw e;}
      finally{match.disabled=false;}
    });
  }
  function chooseConciergeOffer(id){return askConcierge('I would like this vehicle.',id);}
  function runAiTripMatch() {
    const input=$('ai-trip-input'),content=input.value.trim();
    if(!content){showToast('Tell me where and when you need a car.');return;}
    return askConcierge(content);
  }
  function selectAiChip(index) {
    return action('ai-edit',async()=>{
      const dest=trip?.suggestions?.[index];if(!dest) throw new Error('Choose a destination from your current trip.');
      remember(await send('/trips/'+enc(trip.id),'PATCH',{destination_id:dest.id,expected_revision:trip.revision}));
      const idx=islandsData.findIndex(d=>d.id===dest.id);
      if(idx>=0 && !state.isInPlaza3D) {
        const page=Math.floor(idx/10);if(page!==islandPage) changeIslandPage(page);
        state.activeIslandIndex=idx;renderIslandCardsStrip();
      }
      displayAI();await refreshOriginalSocial();
    });
  }
  function confirmAiBooking() {
    return action('rental',async()=>{
      if(concierge?.booking_id){route({bookingId:concierge.booking_id});return;}
      if(concierge?.search_id){route({tripId:trip.id});return;}
      if(!trip?.destination_id || !trip.party_size) throw new Error('Choose a suggested destination and set your party size first.');
      route({tripId:trip.id,destinationId:trip.destination_id});
    });
  }
  function bookActiveIslandCar() {
    return action('rental',async()=>{
      const place=scenePlace();if(!place) throw new Error('Select a destination first.');
      let own=await destinationTrip(place);
      if(!own) own=await send('/trips','POST',{});
      remember(own);route({tripId:own.id,destinationId:place.id});
    });
  }
  function matchActiveDriverTrip() {
    return action('rental',async()=>{
      const s=driverStories.find(s=>s.id===state.activeCommentStoryId);
      if(!s?.trip_summary) throw new Error('This driver has not shared a trip plan with this story.');
      if(!matches.has(s.id)) matches.set(s.id,crypto.randomUUID());
      const own=await send('/social/stories/'+enc(s.id)+'/match','POST',{request_id:matches.get(s.id)});
      remember(own);route({tripId:own.id,destinationId:own.destination_id});
    });
  }
  function openCarInspectModal() {
    return action('inspect',async()=>{
      const place=scenePlace();if(!place) throw new Error('Select a destination to inspect rental offers.');
      const own=await destinationTrip(place);
      let offer,search;
      if(own) {
        const base='/trips/'+enc(own.id)+'/rental-searches';
        for(let offset=0;!offer;offset+=100) {
          const rows=await api(base+'?limit=100&offset='+offset);
          for(const row of rows.filter(row=>row.kind==='offers')) {
            const item=await api(base+'/'+enc(row.id));
            if(item.result?.offers?.length) {offer=item.result.offers[0];search=item;break;}
          }
          if(rows.length<100)break;
        }
      }
      put('inspect-code',offer?'Saved quote · '+search.arguments.pickup_date:place.country);
      put('inspect-title',offer?.title || 'Find a vehicle for '+place.name);
      put('inspect-trans',offer?.transmission_display || offer?.transmission_type || 'Choose dates');
      put('inspect-cap',offer ? [offer.passengers_count!=null?offer.passengers_count+' seats':'',offer.bags_count!=null?offer.bags_count+' bags':''].filter(Boolean).join(' · ') : 'Choose dates');
      const price=offer?.price_per_day?.display_amount;
      put('inspect-rate',price ? price.value+' '+price.currency_code : 'Choose dates');
      const source=offer?.vehicle_images_v2?.flatMap(group=>group.images || [])[0],img=$('inspect-photo');
      const url=source?.medium_url || source?.small_url || source?.large_url;
      img.onerror=()=>{img.parentElement.hidden=true;};img.parentElement.hidden=!url;
      if(url && /^https:\/\//i.test(url)) img.src=url;else img.removeAttribute('src');
      setLabel(img.nextElementSibling,'SIXT vehicle image');
      setLabel($('car-inspect-modal').querySelector('button[onclick*="bookActiveIslandCar"]'),'Choose stations & dates →');
      $('car-inspect-modal').classList.remove('hidden');
    });
  }
  function renderRewardsAndHistory() {
    const s=state.social, missions=s?.missions || [],gear=s?.gear || [], bookings=state.bookingHistory || [];
    const earned=missions.filter(m=>m.claimed).length;
    const count=s?.activity?.confirmed ?? 0;
    put('rewards-stage-num',earned);put('rewards-stage-big',earned);
    for(const id of ['rewards-stage-num','rewards-stage-big']) {
      const before=$(id).previousSibling;if(before?.nodeType===3)before.textContent='Missions claimed ';
    }
    put('rewards-trip-counter',count);
    const after=$('rewards-trip-counter').nextSibling;if(after?.nodeType===3)after.textContent=' confirmed rentals';
    const meta=$('rewards-progress-bar').parentElement.parentElement.querySelector('div');
    if(meta) meta.textContent='Mission progress';
    $('rewards-progress-bar').style.width=(missions.length?earned/missions.length*100:0)+'%';
    put('rewards-coins-count',s?.balance ?? 0);put('trips-nav-badge',count);put('rental-count-label',count);
    put('badge-insurance',(s?.activity?.visits ?? 0)+' plazas visited');put('badge-voucher',earned+' missions claimed');
    put('rewards-driver-handle',s?.avatar.handle || 'Driver');
    put('rewards-equipped-gear',s?[s.avatar.hat,s.avatar.back].filter(v=>v && v!=='none').map(v=>gear.find(g=>g.value===v)?.label || v).join(' + ') || 'None':'—');
    document.querySelectorAll('[onclick="simulateCompletedRental()"]').forEach(b=>setLabel(b,'My bookings'));
    const icons={explore:'🌐',photo:'📸',plan:'🗺️',share:'💬',book:'🚙',visor:'🥽',crown:'👑',pack:'🚀',suit:'🧥'};
    $('daily-missions-list').replaceChildren(...missions.map(m=>{
      const available=m.eligible && !m.claimed;
      return node('div','theme-card rounded-2xl p-3 flex items-center justify-between gap-2',
        node('div','flex items-center gap-2.5 min-w-0',node('div','w-9 h-9 rounded-xl bg-orange-100 text-[#FF5F00] flex items-center justify-center text-base shrink-0',icons[m.id] || '🎯'),
          node('div','min-w-0',node('div','text-xs font-extrabold truncate',m.label),node('div','text-[10px] font-bold text-[#FF5F00]','🪙 +'+m.amount))),
        button(m.claimed?'Claimed':available?'Claim':'In progress',()=>claimMission(m.id),'px-3 py-1.5 rounded-full text-[11px] font-black shrink-0 transition '+(available?orange:muted),!available));
    }));
    $('rewards-cards-grid').replaceChildren(...gear.map(g=>{
      const blocked=g.equipped || (!g.owned && s.balance<g.price);
      return node('div','theme-card rounded-2xl p-3 text-center flex flex-col items-center justify-between hover:border-[#FF5F00] transition'+(g.equipped?' ring-2 ring-[#FF5F00]':''),
        node('div','w-11 h-11 rounded-2xl bg-orange-50 flex items-center justify-center text-xl mb-1.5',icons[g.value] || icons[g.slot] || '✨'),
        node('div','text-[9px] font-bold uppercase opacity-60',g.slot),node('div','text-xs font-black mb-2',g.label),
        button(g.equipped?'✓ Equipped':g.owned?'Equip gear':'Unlock · 🪙 '+g.price,()=>redeemDeal(g.id),'w-full py-1.5 px-2 rounded-full text-[10px] font-black transition '+(blocked?muted:orange),blocked));
    }));
    $('booking-history-list').replaceChildren(...(bookings.length?bookings.map(b=>node('div','theme-card rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2',
      node('div','min-w-0',node('div','text-xs font-extrabold truncate',b.label || b.reservation_id || 'Rental '+b.id.slice(0,8)),node('div','text-[11px] opacity-65 truncate',b.state+' · '+new Date(b.updated_at*1000).toLocaleDateString())),
      button(b.state==='draft'?'Resume':'Details',()=>route({bookingId:b.id}),'px-2.5 py-1 rounded-full bg-orange-100 hover:bg-[#FF5F00] text-[#FF5F00] hover:text-white text-[10px] font-black transition'))):[blank('No saved bookings.')]));
  }
  let rewardsVersion=0;
  function applyProfile(s) {++rewardsVersion;applyOriginalSocial(s);renderRewardsAndHistory();}
  async function refreshRewardsAndHistory() {
    const version=++rewardsVersion;
    const [s,bookings]=await Promise.all([api('/social/me'),api('/bookings?limit=100')]);
    if(version!==rewardsVersion)return;
    state.bookingHistory=bookings;applyProfile(s);
  }
  function claimMission(id) {return action('reward',async()=>{applyProfile(await send('/social/claims/'+enc(id),'PUT'));showToast('Mission coins added to your wallet.');});}
  async function equip(g) {applyProfile(await send('/social/avatar','PATCH',{[g.slot]:g.value}));syncPlayer3DAvatars();showToast(g.label+' equipped.');}
  function equipAvatarGear(id) {return action('reward',async()=>{const g=state.social.gear.find(g=>g.id===id && g.owned);if(!g) throw new Error('Choose an owned gear item.');await equip(g);});}
  function redeemDeal(id) {return action('reward',async()=>{
    const g=state.social.gear.find(g=>g.id===id);if(!g) throw new Error('Choose a gear item from the current catalog.');
    if(!g.owned) applyProfile(await send('/social/gear/'+enc(id)+'?expected_price='+enc(g.price),'PUT'));
    await equip(g);
  });}
  function simulateCompletedRental(){return action('history',()=>route());}
  function copyVoucherCode(){showToast('Your available rewards are listed in the gear shop.');}
  function saveAvatarChanges(){return action('avatar',async()=>{
    const colors={'#ff5f00':'orange','#0ea5e9':'blue','#10b981':'green','#8b5cf6':'purple','#7c3aed':'purple','#1e293b':'black'};
    const name=$('avatar-name-input').value.trim();
    if(!name) throw new Error('Enter a driver handle.');
    const suit=colors[String(state.avatar.suitColor).toLowerCase()] || state.social.avatar.suit;
    applyProfile(await send('/social/avatar','PATCH',{handle:name,suit,hat:state.avatar.hat,back:state.avatar.hasJetpack?'pack':'none'}));
    syncPlayer3DAvatars();buildGlobeSpeechBubblesDOM();showToast('Avatar saved.');switchMode('explorer');
  });}
  function openPhotoPostModal(){return action('photo-open',async()=>{
    if(!islandsData.length) throw new Error('The destination catalog is empty.');
    const destinations=new Set(islandsData.map(p=>p.id)), plans=[];
    for(let offset=0;;offset+=100){
      const items=await api('/trips?limit=100&offset='+offset);
      plans.push(...items.filter(t=>destinations.has(t.destination_id)));
      if(items.length<100)break;
    }
    const sel=$('photo-island-select'), value=sel.selectedOptions[0]?.value;
    sel.replaceChildren(...islandsData.map(p=>{
      const opt=node('option','',p.name+', '+p.country);opt.value=p.id;return opt;
    }),...plans.map(t=>{
      const place=islandsData.find(p=>p.id===t.destination_id);
      const opt=node('option','','Share plan · '+place.name+' · from '+(t.origin || 'unspecified')+' · '+(t.party_size ?? 'unspecified')+' travelers');
      opt.value='trip/'+t.id;opt.dataset.place=place.id;opt.dataset.trip=t.id;return opt;
    }));
    sel.value=photoRequest && value && [...sel.options].some(o=>o.value===value)?value:scenePlace()?.id || islandsData[0].id;
    $('photo-caption-input').maxLength=600;
    $('photo-post-modal').classList.remove('hidden');
  });}
  function photoPreview(src) {
    const img=$('photo-preview-img');
    if(src) {img.src=src;$('photo-preview-box').classList.remove('hidden');}
    else {img.removeAttribute('src');$('photo-preview-box').classList.add('hidden');}
  }
  function previewPhotoUrl(url) {
    ++photoTicket;upload=null;photoRequest=null;
    ctl('submitUserPhotoPost').disabled=false;
    $('photo-post-modal').querySelector('input[type=file]').value='';
    if(!url?.trim()) {photoPreview(null);return;}
    try {
      const target=new URL(url.trim());
      if(target.protocol!=='https:' || target.username || target.password) throw new Error();
      photoPreview(target.href);
    } catch {photoPreview(null);}
  }
  function setPresetPhoto(url) {$('photo-url-input').value=url;previewPhotoUrl(url);}
  function encodePhoto(image) {
    const canvas=document.createElement('canvas'),w=image.width || image.naturalWidth,h=image.height || image.naturalHeight;
    if(!w || !h)throw new Error('Unable to read the image.');
    for(let side=768;side>=96;side=Math.floor(side*.72)){
      const ratio=Math.min(1,side/Math.max(w,h));canvas.width=Math.max(1,Math.round(w*ratio));canvas.height=Math.max(1,Math.round(h*ratio));
      const g=canvas.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,canvas.width,canvas.height);g.drawImage(image,0,0,canvas.width,canvas.height);
      const payload=canvas.toDataURL('image/jpeg',.78).split(',')[1];
      if(payload && payload.length<=56000)return payload;
    }
    throw new Error('Choose a smaller image.');
  }
  async function handleLocalPhotoUpload(event) {
    const file=event.target.files?.[0],ticket=++photoTicket;upload=null;photoRequest=null;$('photo-url-input').value='';photoPreview(null);
    if(!file)return;
    const publish=ctl('submitUserPhotoPost');publish.disabled=true;
    try{
      if(!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size>12*1024*1024)throw new Error('Choose a JPEG, PNG or WebP photo under 12 MB.');
      const bitmap=await createImageBitmap(file);
      try {if(ticket===photoTicket){upload=encodePhoto(bitmap);photoPreview('data:image/jpeg;base64,'+upload);}} finally {bitmap.close();}
    }catch(e){if(ticket===photoTicket){event.target.value='';showToast(e.message);}}
    finally{if(ticket===photoTicket)publish.disabled=false;}
  }
  async function remotePhoto(value) {
    let url;
    try {url=new URL(value);if(url.protocol!=='https:' || url.username || url.password)throw Error();}
    catch {throw new Error('Enter an HTTPS image URL or upload a file.');}
    const image=new Image();image.crossOrigin='anonymous';image.referrerPolicy='no-referrer';image.src=url.href;
    try {await image.decode();return encodePhoto(image);}
    catch {throw new Error('This site did not allow the photo to be imported. Upload the image file instead.');}
  }
  function submitUserPhotoPost(){return action('publish',async()=>{
    const choice=$('photo-island-select').selectedOptions[0], caption=$('photo-caption-input').value.trim();
    const id=choice?.dataset.place || choice?.value;
    if(!islandsData.some(p=>p.id===id))throw new Error('Choose a destination for this story.');
    if(!caption)throw new Error('Write a caption before publishing.');
    const url=$('photo-url-input').value.trim(),ticket=photoTicket;
    const photo=upload || (url?await remotePhoto(url):null);
    if(ticket!==photoTicket)throw new Error('The photo changed. Review your post and publish again.');
    const data={destination_id:id,caption,trip_id:choice.dataset.trip || null,photo};
    const signature=JSON.stringify(data);
    if(photoRequest?.signature!==signature)photoRequest={signature,id:crypto.randomUUID()};
    await send('/social/stories','POST',{...data,request_id:photoRequest.id});
    photoRequest=null;upload=null;$('photo-caption-input').value='';$('photo-url-input').value='';previewPhotoUrl('');closePhotoPostModal();
    showToast('Story published.');
    const idx=islandsData.findIndex(p=>p.id===id);
    await Promise.all([refreshOriginalStories(idx),refreshOriginalSocial()]);
    if(state.isInPlaza3D && idx===state.activeIslandIndex)initPlaza3D(idx);
    buildGlobeSpeechBubblesDOM();renderRewardsAndHistory();
  });}
  Object.assign(window,{openAiBookingModal,runAiTripMatch,selectAiChip,confirmAiBooking,bookActiveIslandCar,openCarInspectModal,matchActiveDriverTrip,
    renderRewardsAndHistory,refreshRewardsAndHistory,simulateCompletedRental,claimMission,redeemDeal,equipAvatarGear,copyVoucherCode,saveAvatarChanges,
    openPhotoPostModal,setPresetPhoto,previewPhotoUrl,handleLocalPhotoUpload,submitUserPhotoPost});

  // The untouched document contains sample labels. Replace them before any dialog opens.
  const ai=$('ai-booking-modal');
  setLabel(ai.querySelector('h3 + p'),'Plan your trip, choose a destination and compare live rental offers.');
  $('ai-trip-input').placeholder='Where are you starting, and how many people are traveling?';
  $('ai-res-price').firstChild.textContent='';setLabel($('ai-res-price').nextElementSibling,'');
  setLabel(ctl('confirmAiBooking'),'Find rental vehicles →');
  setLabel($('photo-post-modal').querySelector('h3 + p'),'Publish a story to a destination plaza. Choose a saved plan to share its departure and group size.');
  setLabel($('photo-island-select').previousElementSibling,'Destination or saved trip');
  setLabel(ctl('submitUserPhotoPost'),'Publish to 3D Island Plaza');
  $('inspect-photo').onerror=()=>{$('inspect-photo').parentElement.hidden=true;};
  setLabel($('daily-missions-list').previousElementSibling.querySelector('span'),'Missions');
  document.querySelectorAll('button[onclick="simulateCompletedRental()"]').forEach(b=>setLabel(b,'My bookings'));
})();
