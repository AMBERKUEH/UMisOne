/* Deterministic, explicitly simulated day-trip scenarios. No LLM or booking calls. */
(function(root){
  'use strict';
  const cities={
    Zurich:{aliases:/\b(zurich|zürich)\b|苏黎世/i,lat:47.3769,lon:8.5417,routes:[
      ['lake','Lake & Old Town','Rapperswil','Lakeside explorer','◉',82,110,24,12,160,'A relaxed lakeside day with a walk through the old town.','Compact automatic','An easy-to-park compact suits this short lakeside outing.',['Lakeside walk','Old-town discovery','Return to Zurich'],[85,145,220,95,350,130]],
      ['falls','Waterfall Quest','Rhine Falls','Waterfall seeker','≈',105,118,32,18,190,'Follow the river north for viewpoints around Rhine Falls.','Comfort estate','A comfort estate gives your group more space for the longer drive.',['Waterfall viewpoint','Riverside stop','Return to Zurich'],[85,145,185,100,290,45]],
      ['mountain','Mountain Chapter','Einsiedeln','Alpine storyteller','△',98,138,30,15,210,'Explore foothill scenery and the town of Einsiedeln.','Comfort crossover','The crossover offers a higher seating position and room for day bags.',['Scenic town walk','Foothill lookout','Return to Zurich'],[85,145,210,180,350,215]]]},
    Munich:{aliases:/\b(munich|münchen|munchen)\b|慕尼黑/i,lat:48.1372,lon:11.5756,routes:[
      ['lake','Lake Escape','Starnberg','Lakeside explorer','◉',60,85,20,10,160,'Take a gentle lakeside break around Starnberg.','Compact automatic','A compact keeps this short day trip affordable and easy to park.',['Lakeside walk','Town discovery','Return to Munich'],[85,145,210,170,350,180]],
      ['falls','Foothill Quest','Tegernsee','Mountain explorer','△',112,108,34,15,190,'Spend the day exploring the lake and nearby foothills.','Comfort estate','More cabin and luggage space helps on a full day out.',['Lake viewpoint','Village walk','Return to Munich'],[85,145,200,170,310,215]],
      ['mountain','Castle Chapter','Füssen','Castle storyteller','♜',260,125,65,20,210,'A longer day exploring Füssen and castle viewpoints.','Comfort crossover','Extra cabin comfort makes sense for this longer round trip.',['Old-town walk','Castle viewpoint','Return to Munich'],[85,145,200,200,350,220]]]},
    Berlin:{aliases:/\bberlin\b|柏林/i,lat:52.52,lon:13.405,routes:[
      ['lake','Lakeside Pause','Wannsee','Lakeside explorer','◉',55,80,18,10,160,'Swap the city pace for lakeside paths around Wannsee.','Compact automatic','A compact is enough for a light, short outing.',['Lakeside walk','Picnic stop','Return to Berlin'],[85,145,210,175,350,175]],
      ['falls','Palace Quest','Potsdam','Culture explorer','♜',75,95,24,15,190,'Explore Potsdam’s historic streets and gardens.','Comfort estate','An estate gives the group a little more room for a full day out.',['Garden discovery','Old-town walk','Return to Berlin'],[85,145,195,170,320,200]],
      ['mountain','Forest Chapter','Spreewald','Forest storyteller','♧',200,115,55,18,210,'Discover forest paths and canal-side villages.','Comfort crossover','A comfortable cabin suits the longer drive and outdoor day bags.',['Village discovery','Forest walk','Return to Berlin'],[85,145,220,180,350,220]]]}
  };
  const gear=[{id:'visor',name:'Explorer visor',price:120,icon:'🥽'},{id:'pack',name:'Trail backpack',price:200,icon:'🎒'}];
  function parse(text,previous={}){
    const f={...previous};
    const found=Object.entries(cities).find(([,c])=>c.aliases.test(text));
    if(found)f.city=found[0];
    else if(/(?:\b(?:from|in|starting at|starting in)\s+[a-zÀ-ž]+|[从在]\s*[^，,。\s\d]+)/i.test(text))f.city=null;
    const people=text.match(/(\d+)\s*(?:people|persons?|travelers?|travellers?|pax|个?人)/i);
    if(people)f.people=Number(people[1]);
    const money=text.match(/(?:€|eur\b|budget\s*(?:of|is|:)?\s*|预算\s*[:：]?\s*)\s*(\d+(?:\.\d{1,2})?)/i)||text.match(/(\d+(?:\.\d{1,2})?)\s*(?:euros?|eur\b|€|欧元|欧)/i);
    if(money)f.budget=Number(money[1]);
    if(/^\s*\d+(?:\.\d{1,2})?\s*$/.test(text)){
      if(!f.people)f.people=Number(text);
      else if(!f.budget)f.budget=Number(text);
    }
    return f;
  }
  function options(f){
    if(!cities[f.city]||!Number.isInteger(f.people)||f.people<1||f.people>7||!Number.isFinite(f.budget)||f.budget<=0)return [];
    return cities[f.city].routes.map(r=>{
      const [key,name,destination,title,icon,km,base,travel,activity,reward,story,car,reason,tasks,points]=r;
      const rental=base+(f.people>5?70:0),activities=activity*f.people;
      const subtotal=rental+travel+activities;
      const discount=f.city==='Zurich' && key==='falls' ? subtotal-20 : 0;
      return {id:f.city+':'+key,name,destination,title,icon,km,rental,travel,activities,discount,total:subtotal-discount,reward,story,
        car:{name:f.people>5?'7-seat people carrier':car,seats:f.people>5?7:5,reason:f.people>5?'Your group needs seven seats; a five-seat car would not fit.':reason},tasks,points};
    }).filter(r=>r.total<=f.budget).sort((a,b)=>a.total-b.total);
  }
  function newWallet(){return {coins:0,xp:0,completed:[],owned:[],equipped:null};}
  function lock(wallet,route){
    if(!route?.id||!Number.isFinite(route.reward)||route.reward<0)throw Error('Choose a chapter first.');
    if(wallet.completed.includes(route.id))return false;
    wallet.completed.push(route.id);wallet.coins+=route.reward;wallet.xp=(wallet.xp||0)+route.reward;
    return true;
  }
  function complete(wallet,j){
    if(!j.confirmed||j.tasks.length!==3||!j.tasks.every(Boolean))throw Error('Confirm your demo booking and finish all three simulated tasks first.');
    if(wallet.completed.includes(j.id))return false;
    wallet.completed.push(j.id);wallet.coins+=j.reward;return true;
  }
  function purchase(wallet,id){
    const g=gear.find(g=>g.id===id);if(!g)throw Error('Unknown gear.');
    if(!wallet.owned.includes(id)){
      if(wallet.coins<g.price)throw Error('Complete another journey to earn enough demo coins.');
      wallet.coins-=g.price;wallet.owned.push(id);
    }
    wallet.equipped=id;
  }
  const api={cities,gear,parse,options,newWallet,complete,purchase,lock};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.AdventureEngine=api;
})(typeof window!=='undefined'?window:globalThis);
