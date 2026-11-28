/* Zurich discovery uses the same chapter quotes and vehicle classes as the trip kit. */
(function () {
  'use strict';
  const catalog = {
    lake: { title: 'Budget-Smart Box', minutes: 90, inclusion: 'Fuel estimate', food: 'Old-town café', priority: ['Great Food', 'Comfy Stay'] },
    falls: { title: 'Balanced Adventure Box', minutes: 120, inclusion: 'Activities', food: 'Riverside picnic', priority: ['More Experiences'] },
    mountain: { title: 'Scenic Explorer Box', minutes: 150, inclusion: 'Mountain pass', food: 'Village bakery', priority: ['Fun Drive'] }
  };
  const sample = '3 people in Zurich, total group budget €300';
  const defaults = () => ({ scope: 'group', mode: 'round', max: 180, priority: 'More Experiences', gentle: false, domestic: false });
  const type = r => r.id.split(':')[1];
  const info = r => catalog[type(r)];
  const reasonLabels = {
    closer: 'Too much driving — keep it closer & more relaxed',
    scenery: 'Want a different vibe / scenery',
    food: 'Spend more on food & chill spots instead'
  };
  function routes(facts, prefs) {
    return window.AdventureEngine.options(facts).filter(r => info(r).minutes <= prefs.max).sort((a,b)=>info(a).minutes-info(b).minutes).map(r => {
      const tasks = [...r.tasks];
      if (prefs.gentle) tasks[1] = {lake:'Old-town café break',falls:'Riverside viewing stop',mountain:'Village square stop'}[type(r)];
      if (prefs.mode === 'one') tasks[2] = 'Drop off in ' + r.destination;
      return { ...r, tasks };
    });
  }
  function start(choices) {
    return { remaining: 2, boxes: choices.map(r => ({ id: r.id, versions: [] })), feedback: null };
  }
  function materialize(choices, v) {
    const r = choices.find(item => item.id === v.id);
    if (!r || !v.food) return r;
    return { ...r, stop: info(r).food, tasks: [info(r).food, ...r.tasks.slice(1)] };
  }
  function nextVersion(box, choices, why, prefs) {
    const current = box.versions.at(-1), previous = materialize(choices, current);
    const candidates = choices.filter(r => !box.versions.some(v => v.id === r.id && !!v.food === (why === 'food')));
    if (why === 'closer') {
      const r = candidates.filter(r => info(r).minutes < info(previous).minutes)
        .sort((a,b) => info(a).minutes - info(b).minutes)[0];
      if (r) return { id: r.id, explanation: 'Adjusted: ' + info(previous).minutes + ' → ' + info(r).minutes + ' min driving. More time to explore on foot.' };
    } else if (why === 'food') {
      const r = candidates.sort((a,b) => Number(type(b)==='lake') - Number(type(a)==='lake'))[0];
      if (r) return { id: r.id, food: true, explanation: 'Adjusted: added a ' + info(r).food.toLowerCase() + ' stop. Your €' + r.activities + ' activities allowance now covers food & stops.' };
    } else {
      const r = candidates.filter(r => r.id !== previous.id).sort((a,b) => Number(info(b).priority.includes(prefs.priority)) - Number(info(a).priority.includes(prefs.priority)))[0];
      if (r) return { id: r.id, explanation: 'Adjusted: swapped ' + previous.destination + ' for ' + r.destination + ' within your driving limit.' };
    }
    return null;
  }
  function ui({el, add, button}) {
    function selection({prefs,session,choices,update,explore}) {
      const page = el('section','mb-page'),grid = el('div','mb-grid');
      page.setAttribute('aria-label','Mystery boxes');
      const opened = [];
      session.boxes.forEach((box,i) => {
        const v = box.versions.at(-1), r = materialize(choices,v || box);
        const initial = choices.find(route=>route.id===box.id);
        if (!r || !initial) return;
        const card = el('article','sam-card mb-card');
        const art = el('div','mb-art'+(v?' open':''));
        art.setAttribute('aria-hidden','true');
        add(art,el('i','mb-shadow'),el('i','mb-crate'),el('i','mb-lid'),el('b','mb-seal',v?'✓':'?'));
        add(card,art,el('div','sam-eyebrow',info(initial).title),el('h3','',v?r.name:'??? Mystery Destination'));
        if (!v) card.append(button('Open mystery box',()=>{box.versions.push({id:r.id});update(i);},'sam-primary full'));
        else {
          add(card,
            button('Explore Full Route & Kit →',()=>explore(v),'sam-primary full'),
            button('Reroll Box · '+session.remaining+' left',()=>{session.feedback=session.feedback===i?null:i;update(i);},'mb-chip',!session.remaining));
          if(session.feedback===i && session.remaining) {
            const group=el('div','mb-feedback');group.append(el('strong','','Got it! Why should we adjust this box?'));
            for(const [why,label] of Object.entries(reasonLabels)) {
              const next=nextVersion(box,choices,why,prefs);
              group.append(button(label,()=>{box.versions.push(next);session.remaining--;session.feedback=null;update(i);},'mb-chip',!next));
            }
            group.append(el('small','','Available adjustments respect your trip boundaries.'));card.append(group);
          }
        }
        box.versions.forEach(version=>opened.push(version));
        card.dataset.box=String(i);card.tabIndex=-1;grid.append(card);
      });
      page.append(grid);
      if (opened.length>1) {
        page.append(el('h3','','Compare opened routes'));
        const compare=el('div','mb-grid');
        opened.forEach(v=>{
          const r=materialize(choices,v);
          compare.append(add(el('article','sam-card mb-compare'),el('strong','',r.name),el('p','sam-sub',r.stop||r.destination),
            button('Explore this route →',()=>explore(v),'sam-link')));
        });
        page.append(compare);
      }
      return page;
    }
    return {selection};
  }
  window.MysteryDiscovery={defaults,sample,routes,start,materialize,ui};
})();
