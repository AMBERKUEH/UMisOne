const E = (tag, attrs = {}, ...children) => {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'class') node.className = value;
    else if (key === 'value') node.value = value;
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  node.append(...children.flat(Infinity).filter(x => x !== undefined && x !== null && x !== false));
  return node;
};
const div = (cls, ...children) => E('div', {class: cls}, ...children);
const txt = value => String(value ?? '').replaceAll('_', ' ');
const title = value => txt(value).replace(/^./, letter => letter.toUpperCase());
const note = message => E('p', {class: 'rn-note'}, message);
const line = (...children) => div('rn-line', ...children);
const panel = (...children) => E('section', {class: 'rn-panel'}, ...children);
const heading = label => E('h2', {}, label);
const field = (label, input) => E('label', {class: 'rn-field'}, E('span', {}, label), input);
const check = (input, ...label) => E('label', {class: 'rn-check'}, input, E('span', {}, ...label));
const input = (type, attrs = {}) => E('input', {type, ...attrs});
const emptyStation = () => ({query: '', result: null, chosen: null});
const tripLabel = t => [t.origin ? 'From ' + t.origin : 'Trip', t.party_size ? t.party_size + (t.party_size === 1 ? ' traveler' : ' travelers') : '', t.created_at ? new Date(t.created_at).toLocaleDateString(undefined,{month:'short',day:'numeric'}) : ''].filter(Boolean).join(' · ');
const money = (price, currency) => {
  const amount = price?.display_amount ?? price;
  const value = typeof amount === 'object' && amount !== null ? amount.value ?? amount.amount : amount;
  if (value == null || value === '') return '';
  const code = amount?.currency_code ?? amount?.currency ?? currency;
  if (code && Number.isFinite(Number(value))) {
    try { return new Intl.NumberFormat(undefined,{style:'currency',currency:code}).format(Number(value)); }
    catch { return String(value) + ' ' + code; }
  }
  return String(value);
};
function safeURL(value) {
  try { const u = new URL(value); return u.protocol === 'https:' ? u.href : null; }
  catch { return null; }
}
function stations(result) {
  const found = new Map();
  function visit(data) {
    if (!data || typeof data !== 'object') return;
    if (data.location_id && !found.has(data.location_id)) found.set(data.location_id, data);
    Object.values(data).forEach(visit);
  }
  visit(result);
  return [...found.values()];
}
function localDate(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
}
const internal = new Set(['booking_id','offer_matrix_id','offer_id','next_step','tool','vehicle_images_v2','consent_id','plan_number','charge_code','id']);
function readValue(value) {
  if (Array.isArray(value)) return value.length ? E('ul',{class:'rn-values'},value.map(v=>E('li',{},readValue(v)))) : 'None';
  if (value && typeof value === 'object') {
    return E('dl',{class:'rn-facts'},Object.entries(value).filter(([k,v]) => !internal.has(k) && v != null && v !== '').map(([k,v])=>[E('dt',{},title(k)),E('dd',{},readValue(v))]));
  }
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  const url = safeURL(value);
  return url ? E('a',{href:url,target:'_blank',rel:'noopener noreferrer'},String(value)) : String(value ?? '');
}
const details = (caption, contents, open = false) => E('details',{class:'rn-details',open},E('summary',{},caption),contents);
const disclosure = (caption, obj, omit = []) => {
  const entries = Object.entries(obj || {}).filter(([key,value]) => !internal.has(key) && !omit.includes(key) && value != null && value !== '');
  return entries.length ? details(caption,readValue(Object.fromEntries(entries))) : null;
};
function termContent(value) {
  const result = [];
  let last = 0;
  const source = String(value || '');
  for (const match of source.matchAll(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g)) {
    result.push(source.slice(last,match.index));
    const url = safeURL(match[2]);
    result.push(url ? E('a',{href:url,target:'_blank',rel:'noopener noreferrer'},match[1]) : match[1]);
    last = match.index + match[0].length;
  }
  result.push(source.slice(last));
  return result;
}

export async function mount(root, ctx) {
  if (!document.querySelector('link[data-rental-styles]')) {
    document.head.append(E('link',{rel:'stylesheet',href:new URL('./rentals.css',import.meta.url).href,'data-rental-styles':true}));
  }
  const page = div('rn-page');
  root.replaceChildren(page);
  const live = () => !ctx.signal?.aborted && root.contains(page);
  const post = (url, body) => ctx.api(url, {method:'POST', ...(body ? {body} : {})});
  let view = ctx.params?.tripId || ctx.params?.destinationId ? 'search' : 'history';
  let destination = null;
  let tripId = ctx.params?.tripId || '', trip = null, trips = [], history = [], offset = 0, hasMore = false;
  let booking, offerSearch, chosenOffer, bookingSearch, conciergeFacts = {}, formError = '', pending = false, progress, errorBox;
  let pickup = emptyStation(), dropoff = emptyStation(), different = false;
  let dates = {pickup_date:localDate(1),return_date:localDate(3),pickup_time:'10:00',return_time:'10:00'};
  let identity = {}, driverChanges = {}, driverOpen = false, removeOpen = false;
  let consent = new Set(), agreed = false;
  const bpath = () => '/bookings/' + encodeURIComponent(booking.id);
  const spath = () => '/trips/' + encodeURIComponent(tripId) + '/rental-searches';
  const btn = (label, fn, style = '', attrs = {}) => E('button',{type:'button',class:'rn-btn ' + style,onclick:()=>run(fn),...attrs},label);
  const submit = label => E('button',{type:'submit',class:'rn-btn rn-main'},label);
  const form = (fn, ...children) => E('form',{onsubmit:e=>{e.preventDefault(); run(()=>fn(new FormData(e.target)));}},...children);
  const pushError = message => { formError = message; if (errorBox) { errorBox.textContent = message; errorBox.hidden = !message; } };
  async function run(fn) {
    if (pending || !live()) return;
    pending = true; pushError('');
    page.setAttribute('aria-busy','true');
    const old = [...page.querySelectorAll('button,input,select')].filter(el=>!el.disabled);
    // FormData is read by the callback before controls are locked.
    try {
      const operation = fn();
      if (operation?.then) {
        old.forEach(el=>el.disabled=true);
        progress.textContent = 'Working…';
        await operation;
      }
    } catch (error) {
      if (live()) pushError(error?.message || 'The request could not be completed.');
    } finally {
      old.forEach(el=>el.disabled=false);
      pending = false;
      page.removeAttribute('aria-busy');
      if (progress) progress.textContent = '';
    }
  }
  function paint() {
    if (!live()) return;
    const hero = div('rn-top',div('rn-heading',E('h1',{},'Car rental'),trip && ['search','offers'].includes(view) ? note(tripLabel(trip)) : null),
      div('rn-tabs',btn('Find a car',()=>{view='search';paint();},view==='search' || view==='offers' ? 'active' : ''),btn('My bookings',openHistory,view==='history' || view==='booking' ? 'active' : '')));
    errorBox = div('rn-error',formError);
    errorBox.setAttribute('role','alert'); errorBox.hidden=!formError;
    progress = E('span',{class:'rn-progress',role:'status','aria-live':'polite'});
    page.replaceChildren(hero,errorBox,progress);
    if (view === 'history') page.append(historyPage());
    if (view === 'search') page.append(searchPage());
    if (view === 'offers') page.append(offersPage());
    if (view === 'booking' && booking) page.append(bookingPage());
  }
  async function openHistory(newOffset = 0) {
    const rows = await ctx.api('/bookings?limit=21&offset='+newOffset);
    history=rows.slice(0,20); hasMore=rows.length>20; offset=newOffset;
    view='history';paint();
  }
  async function selectTrip(id) {
    const info = id ? await ctx.api('/trips/'+encodeURIComponent(id)) : null;
    trip=info;tripId=id;
    pickup=emptyStation();pickup.query=trip?.origin || destination?.name || '';dropoff=emptyStation();
    different=false;offerSearch=null;chosenOffer=null;
    if(info){
      const saved=await ctx.api('/trips/'+encodeURIComponent(id)+'/concierge');
      const facts=saved.facts || {};
      pickup.query=facts.pickup || pickup.query;
      dropoff.query=facts.return_location || pickup.query;
      for(const key of Object.keys(dates)){
        if(facts[key]) dates[key]=facts[key];
      }
      if(facts.pickup_selection_id){
        pickup.chosen=await ctx.api('/trips/'+encodeURIComponent(id)+'/rental-searches/'+encodeURIComponent(facts.pickup_selection_id));
      }
      if(facts.return_selection_id){
        dropoff.chosen=facts.return_selection_id===facts.pickup_selection_id
          ? pickup.chosen
          : await ctx.api('/trips/'+encodeURIComponent(id)+'/rental-searches/'+encodeURIComponent(facts.return_selection_id));
      }
      different=Boolean(dropoff.chosen && dropoff.chosen.id!==pickup.chosen?.id);
      if(saved.search_id){
        offerSearch=await ctx.api('/trips/'+encodeURIComponent(id)+'/rental-searches/'+encodeURIComponent(saved.search_id));
      }
    }
    view='search';paint();
  }
  function historyPage() {
    return panel(heading('My bookings'),history.length ? div('rn-list',history.map(b=>
      div('rn-history',div('rn-history-info',E('span',{class:'rn-state'},title(b.state)),E('h3',{},b.label || (b.reservation_id ? 'Reservation '+b.reservation_id : 'Rental '+b.id.slice(0,8))),note('Updated '+new Date(b.updated_at*1000).toLocaleString())),
        btn(b.state==='draft' ? 'Resume draft' : 'View booking',()=>openBooking(b.id))))) :
      div('rn-empty',E('h3',{},'No saved bookings'),note('Choose a vehicle to start your first rental draft.'),btn('Find a car',()=>{view='search';paint();},'rn-main')),
      (offset || hasMore) ? line(offset ? btn('Previous',()=>openHistory(offset-20)) : null,hasMore ? btn('Next',()=>openHistory(offset+20)) : null) : null);
  }
  function searchPage() {
    const selector = E('select',{onchange:e=>run(()=>selectTrip(e.target.value))},E('option',{value:''},'Select a trip'),trips.map(t=>E('option',{value:t.id},tripLabel(t))));
    selector.value=tripId;
    const tripBox = panel(heading('Rental trip'),field('Trip',selector),!trips.length ? note('Start a trip in the explorer to look for vehicles.') : null,
      !trips.length || trip ? btn(trip ? 'Back to trip' : 'Open explorer',()=>ctx.go('explorer',tripId ? {tripId} : {}),'rn-link') : null);
    if (!trip) return div('rn-stack',tripBox);
    const party = !trip.party_size ? form(async data=>{
      trip=await ctx.api('/trips/'+encodeURIComponent(tripId),{method:'PATCH',body:{party_size:Number(data.get('party')),expected_revision:trip.revision}});
      trips=trips.map(t=>t.id===tripId?trip:t);paint();
    },field('Number of travelers',input('number',{name:'party',min:1,max:1000,required:true})),submit('Save party size')) : null;
    return div('rn-search-layout',div('rn-stack',panel(heading('Pick-up & return'),stationBox(pickup,'pickup'),
      check(input('checkbox',{checked:different,onchange:e=>{different=e.target.checked;paint();}}),'Return at a different station'),
      different ? stationBox(dropoff,'return') : null),panel(heading('Rental dates'),form(searchOffers,
      div('rn-grid2',Object.entries(dates).map(([key,value])=>field(({pickup_date:'Pick-up date',return_date:'Return date',pickup_time:'Pick-up time',return_time:'Return time'})[key],
        input(key.endsWith('date')?'date':'time',{name:key,value,min:key.endsWith('date')?localDate():null,required:true,oninput:e=>dates[key]=e.target.value})))),
      note('Times are local to each station.'),submit('Show vehicles')))),div('rn-stack',tripBox,party ? panel(heading('Travel party'),party) : null));
  }
  function stationBox(station,purpose) {
    const label = purpose === 'pickup' ? 'Pick-up station' : 'Return station';
    if (station.chosen) return div('rn-station',E('span',{class:'rn-caption'},label),E('h3',{},station.chosen.result.title || station.query),
      note(station.chosen.result.formatted_address || ''),btn('Change station',()=>{station.chosen=null;paint();},'rn-link'));
    const results=stations(station.result?.result);
    return div('rn-station',form(async data=>{
      const query=String(data.get('location')).trim();
      if (!query) throw new Error('Enter a city, airport or station name.');
      station.result=await post(spath()+'/locations',{query,language:'en',...(different ? {purpose} : {})});paint();
    },field(label,input('search',{name:'location',value:station.query,placeholder:'City, airport or station',required:true,maxlength:250,oninput:e=>station.query=e.target.value})),submit('Search stations')),
    station.result ? (results.length ? div('rn-list',results.map(s=>btn(s.title || s.name || s.location_id,async()=>{
      const selected=await post(spath()+'/selections',{source_id:station.result.id,location_id:s.location_id});
      if (selected.result.location_selection_id && selected.result.is_serviceable!==false && selected.result.is_branch!==false) station.chosen=selected;
      else station.result=selected;
      paint();
    },'rn-station-choice'))) : note('No serviceable stations appeared. Try another location.')) : null);
  }
  async function searchOffers() {
    if (!trip?.party_size) throw new Error('Save the number of travelers before searching for vehicles.');
    if (!pickup.chosen || (different && !dropoff.chosen)) throw new Error('Choose your pick-up and return stations first.');
    if (dates.return_date+'T'+dates.return_time <= dates.pickup_date+'T'+dates.pickup_time) throw new Error('Return must be later than pick-up.');
    const previous=offerSearch?.arguments;
    const sameSearch=previous && previous.pickup_location_selection_id===pickup.chosen.result.location_selection_id
      && previous.return_location_selection_id===(different?dropoff:pickup).chosen.result.location_selection_id
      && Object.keys(dates).every(key=>previous[key]===dates[key]);
    if(!sameSearch){
      offerSearch=await post(spath()+'/offers',{pickup_selection_id:pickup.chosen.id,
        return_selection_id:(different?dropoff:pickup).chosen.id,...dates});
    }
    chosenOffer=null;view='offers';paint();
  }
  function offerCard(offer) {
    const group = offer.vehicle_images_v2?.find(v=>v.key==='sideview') || offer.vehicle_images_v2?.[0];
    const urls = group?.images?.[0]; const src=safeURL(urls?.medium_url || urls?.small_url || urls?.large_url);
    const facts = [offer.passengers_count != null ? offer.passengers_count+' seats' : '', offer.bags_count != null ? offer.bags_count+' bags' : '',offer.transmission_display || title(offer.transmission_type),offer.is_electric ? 'Electric' : offer.is_hybrid ? 'Hybrid' : ''].filter(Boolean);
    return E('article',{class:'rn-offer'},src ? E('img',{class:'rn-car',src,alt:offer.title || 'Vehicle',loading:'lazy',referrerpolicy:'no-referrer',onerror:e=>e.target.hidden=true}) : null,
      div('rn-offer-body',E('h3',{},offer.title || offer.group_type || 'Vehicle'),note(offer.subtitle || offer.body_style || ''),div('rn-tags',facts.map(f=>E('span',{},f))),
      div('rn-price',money(offer.price_total),offer.price_total ? E('small',{},' total') : null),offer.price_per_day ? note(money(offer.price_per_day)+' per day') : null,
      chosenOffer === offer.offer_id ? div('rn-stack',disclosure('Offer details',offer,['title','subtitle','price_total','price_per_day','booking_url']),
        btn('Start booking draft',async()=>{
          const item=await post('/bookings',{search_id:offerSearch.id,offer_id:offer.offer_id});
          await showBooking(item,offerSearch);
        },'rn-main')) : btn('View offer',()=>{chosenOffer=offer.offer_id;paint();},'rn-outline')));
  }
  function offersPage() {
    const r = offerSearch.result, offers=r.offers || [];
    return div('rn-stack',line(btn('← Change search',()=>{view='search';paint();},'rn-link')),
      panel(heading('Available vehicles'),note([pickup.chosen?.result.title,dates.pickup_date+' '+dates.pickup_time,'→',(different?dropoff:pickup).chosen?.result.title,dates.return_date+' '+dates.return_time].filter(Boolean).join(' · ')),
        note(offers.length+' '+(offers.length===1?'offer':'offers')+' returned for '+trip.party_size+' '+(trip.party_size===1?'traveler':'travelers'))),
      offers.length ? div('rn-offers',offers.map(offerCard)) : panel(heading('No vehicles available'),note('Try another station or change your rental dates.')));
  }
  function acceptBooking(item) {
    booking=item; consent=new Set(); agreed=false; removeOpen=false;
  }
  async function openBooking(id) {
    const item=await ctx.api('/bookings/'+encodeURIComponent(id));
    let saved=null;
    if (item.trip_id && item.search_id) {
      saved=await ctx.api('/trips/'+encodeURIComponent(item.trip_id)+'/rental-searches/'+encodeURIComponent(item.search_id));
      conciergeFacts=(await ctx.api('/trips/'+encodeURIComponent(item.trip_id)+'/concierge')).facts || {};
    }
    await showBooking(item,saved);
  }
  async function showBooking(item,search) {
    acceptBooking(item);bookingSearch=search;identity={};
    const names=(conciergeFacts.driver_name || '').trim().split(/\s+/);
    driverChanges={
      first_name:names.length>1?names.slice(0,-1).join(' '):'',
      last_name:names.length>1?names.at(-1):'',
      email:conciergeFacts.driver_email || '',
      phone_number:conciergeFacts.driver_phone || ''
    };
    driverOpen=false;view='booking';paint();
    await loadNext();
  }
  async function loadNext() {
    while (live() && booking.state==='draft' && ['mileage-options','protection-options','extras-options','summary'].includes(booking.step)) {
      acceptBooking(await post(bpath()+'/'+booking.step));paint();
    }
  }
  async function advance(action,body) {
    const final = action==='confirm' || action==='cancel';
    try {
      acceptBooking(await post(bpath()+'/'+action,body));
    } catch(error) {
      if (final && live()) {
        try { acceptBooking(await ctx.api(bpath())); } catch { agreed=false; consent.clear(); }
        paint();
      }
      throw error;
    }
    if (action==='driver') {driverOpen=false;driverChanges={};}
    paint();await loadNext();
  }
  const stepTitle = key => ({'mileage-options':'Mileage plan',mileage:'Mileage plan','protection-options':'Protection package',protection:'Protection package','extras-options':'Optional extras',extras:'Optional extras',summary:'Rental summary',confirm:'Review your rental',lookup:'Reservation details','cancellation-quote':'Reservation details',cancel:'Cancellation quote',done:'Cancelled reservation','contact-sixt':'Verify reservation with SIXT'})[key] || title(key);
  function bookingPage() {
    const b=booking,r=b.result || {};
    const selected=bookingSearch?.result?.offers?.find(o=>o.offer_id===b.offer_id);
    const label=b.label || selected?.title || r.vehicle?.title || (b.reservation_id ? 'Reservation '+b.reservation_id : 'Rental draft');
    const dates=bookingSearch?.arguments;
    const sidebar=panel(E('span',{class:'rn-state'},title(b.state)),E('h2',{},label),selected?.subtitle ? note(selected.subtitle) : null,
      dates ? E('dl',{class:'rn-facts'},E('dt',{},'Pick-up'),E('dd',{},dates.pickup_date+' · '+dates.pickup_time),E('dt',{},'Return'),E('dd',{},dates.return_date+' · '+dates.return_time)) : null,
      r.total_price ? div('rn-side-total',E('small',{},'Rental total'),E('strong',{},r.total_price)) : null,
      b.reservation_id ? note('Reservation '+b.reservation_id) : null,
      details('Manage booking',div('rn-stack',form(async data=>{
        booking=await ctx.api(bpath(),{method:'PATCH',body:{label:String(data.get('label')).trim()}});paint();
      },field('Booking name',input('text',{name:'label',value:b.label || '',maxlength:120})),submit('Save name')),
      note('Local booking ID '+b.id),
      b.provider_booking_id ? note('SIXT booking ID '+b.provider_booking_id) : null,
      ['draft','cancelled'].includes(b.state) ? (removeOpen ? div('rn-stack',note('Delete this saved booking record? This is permanent.'),
        line(btn('Delete record',async()=>{await ctx.api(bpath(),{method:'DELETE'});booking=null;await openHistory();},'rn-danger'),btn('Keep record',()=>{removeOpen=false;paint();}))) :
        btn('Delete saved record',()=>{removeOpen=true;paint();},'rn-link')) : null),removeOpen));
    let content;
    if (b.state==='draft') {
      if (b.step==='mileage' || b.step==='protection') content=optionPanel(b.step);
      else if (b.step==='extras') content=extrasPanel();
      else if (b.step==='confirm') content=summaryPanel();
      else content=panel(heading(stepTitle(b.step)),btn('Load '+stepTitle(b.step).toLowerCase(),loadNext,'rn-main'));
    } else content=reservationPanel();
    return div('rn-stack',line(btn('← My bookings',openHistory,'rn-link')),div('rn-search-layout',content,sidebar));
  }
  function optionPanel(step) {
    const isMileage=step==='mileage', r=booking.result;
    const options=(isMileage ? r.mileage_plans : r.packages) || [];
    const noPackage=!isMileage && !options.some(o=>Number(o.price)===0);
    return panel(heading(stepTitle(step)),form(async data=>{
      const choice=data.get('option');
      if (choice===null) throw new Error('Choose an option to continue.');
      await advance(step,isMileage ? {plan_number:choice} : {packages:choice?[choice]:[]});
    },div('rn-stack',options.map(opt=>{
      const id=String(isMileage ? opt.plan_number : opt.id);
      return check(input('radio',{name:'option',value:id,checked:opt.is_selected,required:true}),
        E('strong',{},opt.title || opt.name || id),opt.price_label ? E('b',{class:'rn-option-price'},opt.price_label) : null,
        opt.description ? note(opt.description) : null,opt.deductible_text ? note(opt.deductible_text) : null,
        opt.features?.length ? E('ul',{},opt.features.map(f=>E('li',{},f))) : null);
    }),noPackage ? check(input('radio',{name:'option',value:'',required:true}),'Continue without a package') : null),
    !options.length && isMileage ? note('SIXT returned no mileage plans.') : null,
    isMileage && !options.length ? btn('Refresh mileage plans',()=>advance('mileage-options')) : submit(isMileage?'Save mileage plan':'Save protection choice')));
  }
  function extrasPanel() {
    const extras=booking.result.addons || [];
    return panel(heading('Optional extras'),form(async data=>{
      const options=extras.map(opt=>({charge_code:opt.charge_code,quantity:Number(data.get(opt.charge_code) || 0)}))
        .filter((opt,i)=>opt.quantity>0 || extras[i].is_selected);
      if (options.length) await advance('extras',{product_options:options});
      else await advance('summary');
    },extras.length ? div('rn-stack',extras.map(opt=>{
      const max=Math.min(opt.max_quantity ?? 99,99);
      const count=input('number',{name:opt.charge_code,min:0,max,value:opt.quantity ?? (opt.is_selected ? 1 : 0),step:1,required:true,'aria-label':'Quantity for '+(opt.title || opt.name || opt.charge_code)});
      return div('rn-extra',div('rn-stack-tight',E('strong',{},opt.title || opt.name || opt.charge_code),opt.price_label ? E('span',{class:'rn-option-price'},opt.price_label) : null,
        opt.description ? details('Details',note(opt.description)) : null),field('Qty',count));
    })) : note('No extras are available for this vehicle.'),submit('Review rental')));
  }
  const driverFields=[
    ['first_name','First name','text','given-name'],['last_name','Last name','text','family-name'],['email','Email','email','email'],['phone_number','Phone with country code','tel','tel'],
    ['date_of_birth','Date of birth','date','bday'],['street','Street','text','street-address'],['city','City','text','address-level2'],['zip_code','Postal code','text','postal-code'],
    ['country_code','Country code (2 letters)','text','country'],['tax_id','Tax ID','text','off'],['company','Company','text','organization']
  ];
  function driverForm(missing) {
    return form(async data=>{
      const body=Object.fromEntries([...data].map(([k,v])=>[k,v.trim()]).filter(([,v])=>v));
      if (!Object.keys(body).length) throw new Error('Enter a driver detail to save.');
      if (body.country_code) body.country_code=body.country_code.toUpperCase();
      await advance('driver',body);
    },div('rn-grid2',driverFields.map(([key,label,type,autocomplete])=>field(label+(missing.includes(key)?' (required)':''),
      input(type,{name:key,value:driverChanges[key] || '',required:missing.includes(key),maxlength:key==='country_code'?2:250,autocomplete,
        max:type==='date' ? localDate() : null,oninput:e=>driverChanges[key]=e.target.value})))),
    submit('Save driver & refresh summary'));
  }
  function summaryPanel() {
    const r=booking.result,missing=r.missing_driver_fields || [],terms=r.terms;
    const payBlocked=r.payment_required_at_booking && !r.payment_method_on_profile;
    const blocked=missing.length>0 || payBlocked || !Array.isArray(terms) || !r.total_price;
    const summary=Object.fromEntries(Object.entries(r).filter(([k])=>!['terms','booking_id','next_step','missing_driver_fields','total_price','currency','driver_warning'].includes(k)));
    if (summary.vehicle && typeof summary.vehicle==='object') { const {image,...vehicle}=summary.vehicle;summary.vehicle=vehicle; }
    const blockMsg=payBlocked ? 'Add a payment method to your SIXT profile, then refresh the summary.' : null;
    const dates=bookingSearch?.arguments || {};
    const selected=bookingSearch?.result?.offers?.find(offer=>offer.offer_id===booking.offer_id);
    const driver=r.driver || r.customer || {};
    const review=div('rn-stack',
      note('Vehicle · '+(selected?.title || r.vehicle?.title || 'See SIXT vehicle details below')),
      note('Pick-up · '+(conciergeFacts.pickup_station || conciergeFacts.pickup || 'See SIXT summary')+' · '+(dates.pickup_date || '')+' '+(dates.pickup_time || '')),
      note('Return · '+(conciergeFacts.return_station || conciergeFacts.return_location || conciergeFacts.pickup || 'See SIXT summary')+' · '+(dates.return_date || '')+' '+(dates.return_time || '')),
      note('Driver · '+([driver.first_name,driver.last_name].filter(Boolean).join(' ') || conciergeFacts.driver_name || 'Enter driver details below')),
      r.payment_required_at_booking === false ? note('Payment · Pay on Arrival, subject to the displayed SIXT terms') : null);
    return div('rn-stack',panel(heading('Review your rental'),div('rn-side-total',E('small',{},'Total from SIXT'),E('strong',{},r.total_price || 'Unavailable')),
      review,readValue(summary),btn('Refresh summary',()=>advance('summary'),'rn-link')),
      panel(heading('Driver details'),r.driver_warning ? note(r.driver_warning) : null,
        missing.length ? note('SIXT needs '+missing.map(txt).join(', ')+'.') : null,
        missing.length || driverOpen ? driverForm(missing) : btn('Edit driver',()=>{driverOpen=true;paint();},'rn-outline')),
      panel(heading('Terms & confirmation'),blockMsg ? note(blockMsg) : null,
        !Array.isArray(terms) ? note('SIXT did not return the booking terms. Refresh the summary.') : null,
        form(async data=>{
          if (blocked || data.get('agree')!=='yes') throw new Error('Review the summary and agree to the displayed total.');
          const ids=[...data.getAll('consent'),...data.getAll('message')];
          await advance('confirm',{confirmed:true,summary_revision:booking.revision,agreed_total_price:r.total_price,consent_ids:ids});
        },div('rn-stack',(terms || []).map(t=>{
          const sms=['text_message_v2','no_text_message'].includes(t.type);
          const content=termContent(t.text || t.title || title(t.type) || t.consent_id);
          if (safeURL(t.url)) content.push(' ',E('a',{href:safeURL(t.url),target:'_blank',rel:'noopener noreferrer'},'Read terms'));
          if (t.confirmation==='none') return div('rn-statement',content);
          return check(input(sms?'radio':'checkbox',{name:sms?'message':'consent',value:t.consent_id,checked:consent.has(t.consent_id),required:!!t.required || t.confirmation==='required',
            onchange:e=>{if(sms) terms.filter(x=>['text_message_v2','no_text_message'].includes(x.type)).forEach(x=>consent.delete(x.consent_id));if(e.target.checked) consent.add(t.consent_id);else consent.delete(t.consent_id);}}),content);
        })),check(input('checkbox',{name:'agree',value:'yes',required:true,checked:agreed,disabled:blocked,onchange:e=>agreed=e.target.checked}),'I agree to reserve this rental for '+(r.total_price || 'the displayed total')+'.'),
        E('button',{type:'submit',class:'rn-btn rn-main',disabled:blocked},'Confirm reservation'))));
  }
  function reservationPanel() {
    const {result:r,state,step}=booking;
    const unknown=state==='confirmation_unknown' || state==='cancellation_unknown';
    const transit=state==='confirming' || state==='cancelling';
    const fields=()=>div('rn-grid2',field('Driver’s last name',input('text',{name:'last_name',required:true,value:identity.last_name || '',autocomplete:'family-name',oninput:e=>identity.last_name=e.target.value})),
      field('Email on reservation',input('email',{name:'email',required:true,value:identity.email || '',autocomplete:'email',oninput:e=>identity.email=e.target.value})));
    const submitIdentity = (action,label)=>form(async data=>{
      identity={last_name:String(data.get('last_name')).trim(),email:String(data.get('email')).trim()};
      await advance(action,identity);
    },fields(),submit(label));
    const cost=r.cancellation_cost, mayCancel=(r.can_cancel ?? r.can_be_cancelled ?? true)!==false && cost?.amount!=null && cost?.currency;
    return div('rn-stack',panel(heading(stepTitle(step)),unknown ? note('SIXT has not verified the last request. Check the reservation status before making other arrangements.') : null,
      state==='confirmation_unknown' ? note('Contact SIXT with the SIXT booking ID under Manage booking.') : null,
      transit ? note('SIXT is processing the request.') : null,disclosure('Reservation information',r,['cancellation_cost']),
      btn('Refresh saved status',()=>openBooking(booking.id),'rn-link')),
      (step==='lookup' && (state==='confirmed' || state==='cancellation_unknown')) ? panel(heading('Look up reservation'),submitIdentity('lookup','Look up reservation')) : null,
      state==='confirmed' && step==='cancellation-quote' ? panel(heading('Cancellation cost'),submitIdentity('cancellation-quote','Request cancellation quote')) : null,
      state==='confirmed' && step==='cancel' ? panel(heading('Review cancellation cost'),cost?.amount!=null ? div('rn-price',money(cost.amount,cost.currency)) : null,
        mayCancel ? form(async data=>{
          if (data.get('cancel')!=='yes') throw new Error('Agree to the cancellation cost first.');
          await advance('cancel',{last_name:data.get('last_name').trim(),email:data.get('email').trim(),confirmed:true,quote_revision:booking.revision,agreed_amount:cost.amount,agreed_currency:cost.currency});
        },fields(),check(input('checkbox',{name:'cancel',value:'yes',required:true}),'I agree to the cancellation cost of '+money(cost.amount,cost.currency)+' and want to cancel this reservation.'),
          E('button',{type:'submit',class:'rn-btn rn-danger'},'Confirm cancellation')) : note('SIXT did not offer cancellation at a verified cost.'),
        details('Request a fresh quote',submitIdentity('cancellation-quote','Refresh cancellation quote'))) : null);
  }
  async function listTrips() {
    let page;
    do { page=await ctx.api('/trips?limit=100&offset='+trips.length);trips.push(...page); } while(live() && page.length===100);
  }
  page.append(note('Loading rentals…'));
  await Promise.all([listTrips(), ctx.params?.destinationId ? ctx.api('/destinations/'+encodeURIComponent(ctx.params.destinationId)).then(item=>destination=item).catch(error=>{if(error.status!==404) throw error;}) : null]);
  if (!live()) return;
  if (ctx.params?.bookingId) await openBooking(ctx.params.bookingId);
  else if (tripId || ctx.params?.destinationId) await selectTrip(tripId);
  else await openHistory();
}
