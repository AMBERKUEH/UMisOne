const {test}=require('node:test');
const assert=require('node:assert/strict');
const A=require('../web/adventure-engine.js');
test('extracts English and Chinese requests and preserves context',()=>{
  const f=A.parse('3 people in Zurich, budget €300');
  assert.deepEqual([f.city,f.people,f.budget],['Zurich',3,300]);
  assert.equal(A.parse('budget 180',f).people,3);
  assert.deepEqual(A.parse('3个人，在苏黎世，预算300欧元'),f);
  assert.equal(A.parse('in Munich',f).city,'Munich');
  assert.equal(A.parse('starting in Paris',f).city,null);
  assert.equal(A.parse('3',{city:'Zurich'}).people,3);
  assert.equal(A.parse('300',{city:'Zurich',people:3}).budget,300);
});
test('only affordable routes with enough seats are returned; totals reconcile',()=>{
  for(const city of ['Zurich','Munich','Berlin'])for(const people of [3,7]){
    const rows=A.options({city,people,budget:300});
    assert.ok(rows.length);
    for(const r of rows){assert.ok(r.car.seats>=people);assert.ok(r.total<=300);assert.equal(r.total,r.rental+r.travel+r.activities-r.discount);}
  }
  assert.deepEqual(A.options({city:'Zurich',people:3,budget:20}).map(r=>r.id),['Zurich:falls']);
  assert.equal(A.options({city:'Zurich',people:3,budget:19}).length,0);
  assert.equal(A.options({city:'Paris',people:3,budget:300}).length,0);
});
test('confirmation and completed tasks are required; rewards cannot be farmed',()=>{
  const wallet=A.newWallet();
  assert.throws(()=>A.complete(wallet,{id:'lake',confirmed:false,tasks:[true,true,true],reward:160}));
  assert.throws(()=>A.complete(wallet,{id:'lake',confirmed:true,tasks:[true,false,true],reward:160}));
  const journey={id:'lake',confirmed:true,tasks:[true,true,true],reward:160};
  A.complete(wallet,journey);A.complete(wallet,journey);
  assert.equal(wallet.coins,160);assert.equal(wallet.completed.length,1);
  A.purchase(wallet,'visor');assert.equal(wallet.coins,40);assert.equal(wallet.equipped,'visor');
  A.purchase(wallet,'visor');assert.equal(wallet.coins,40);
  assert.throws(()=>A.purchase(wallet,'pack'));
});
test('chapter lock credits once and gear spending does not reduce level progress',()=>{
  const w=A.newWallet(),r=A.options({city:'Zurich',people:3,budget:300}).find(r=>r.id==='Zurich:falls');
  assert.equal(r.total,20);
  assert.equal(r.discount,184);
  assert.equal(A.lock(w,r),true);assert.equal(w.coins,190);assert.equal(w.xp,190);
  assert.equal(A.lock(w,r),false);assert.equal(w.coins,190);
  A.purchase(w,'visor');assert.equal(w.coins,70);assert.equal(w.xp,190);
});
