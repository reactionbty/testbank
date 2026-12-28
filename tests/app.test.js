import {database} from './private-db.js';
import test from 'node:test';
import assert from 'node:assert/strict';
test('private app renders and completes a practice session',async()=>{
 const db=database({questions:(await import('../src/core.js')).demoQuestions().map(q=>({...q,exam:'SSC CHSL'})),attempts:[]});
 const handlers={},win={},store=new Map(),elements=new Map();
 function element(id){
  if(!elements.has(id))elements.set(id,{innerHTML:'',textContent:'',classList:{add(){},remove(){},toggle(){}},querySelector(){return {focus(){}};}});
  return elements.get(id);
 }
 globalThis.localStorage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
 globalThis.document={hidden:false,body:element('body'),querySelector:element,addEventListener:(k,f)=>handlers[k]=f};
 globalThis.window={addEventListener:(k,f)=>win[k]=f,scrollTo(){}};
 let hash='';globalThis.location={get hash(){return hash;},set hash(v){hash=v?'#'+String(v).replace(/^#/,''):'';},protocol:'http:'};
 const interval=globalThis.setInterval;globalThis.setInterval=()=>0;
 try{
  await import('../src/app.js');
  const click=async action=>handlers.click({target:{closest:()=>({dataset:{action}})}});
  assert.match(element('#app').innerHTML,/Overview/);
  assert.match(element('#app').innerHTML,/completion-toggle/);
  await click('toggle-completion:0');await new Promise(setImmediate);
  assert.equal(db.completedTests.length,1);
  await click('toggle-completion:0');await new Promise(setImmediate);
  assert.equal(db.completedTests.length,0);
  location.hash='#full';win.hashchange();assert.match(element('#app').innerHTML,/Sectional PYQs/);assert.doesNotMatch(element('#app').innerHTML,/Full PYQ/);assert.match(element('#app').innerHTML,/pyq-year/);
  location.hash='#sectional';win.hashchange();assert.match(element('#app').innerHTML,/pyq-subject/);assert.match(element('#app').innerHTML,/Sectional/);
  location.hash='#shifts';win.hashchange();assert.match(element('#app').innerHTML,/PYQ tests/);
  location.hash='#custom';win.hashchange();assert.match(element('#app').innerHTML,/Sectional PYQs/);assert.doesNotMatch(element('#app').innerHTML,/Custom test/);
  await click('group:shift:0:practice');assert.match(element('#overlay').innerHTML,/Test settings/);
  const NativeFormData=globalThis.FormData;
  globalThis.FormData=class{constructor(){this.data=new Map(Object.entries({title:'Sample',mode:'practice',minutes:'30',positive:'2',negative:'.5',sectionMinutes:'0'}));}get(k){return this.data.get(k);}has(k){return this.data.has(k);}};
  try{await handlers.submit({target:{id:'test-form'},preventDefault(){}});}finally{globalThis.FormData=NativeFormData;}
  win.hashchange();assert.match(element('#app').innerHTML,/PRACTICE MODE/);
  await click('answer:0');await click('mark-next');
  await new Promise(setImmediate);
  assert.equal(db.attempts.length,1);assert.equal(db.attempts[0].status,'active');assert.equal(db.attempts[0].answers[0],0);
  const firstId=db.attempts[0].id;
  await click('pause');await click('go:tests');win.hashchange();
  await new Promise(setImmediate);assert.equal(db.attempts[0].paused,true);
  // A fresh app instance reads the pending test from Supabase after reload.
  location.hash='#history';await import('../src/app.js?history-reload');
  assert.match(element('#app').innerHTML,/Paused/);assert.match(element('#app').innerHTML,/Resume/);
  location.hash='#tests';win.hashchange();
  await click('group:shift:0:practice');
  globalThis.FormData=class{constructor(){this.data=new Map(Object.entries({title:'Second test',mode:'practice',minutes:'30',positive:'2',negative:'.5',sectionMinutes:'0'}));}get(k){return this.data.get(k);}has(k){return this.data.has(k);}};
  try{await handlers.submit({target:{id:'test-form'},preventDefault(){}});}finally{globalThis.FormData=NativeFormData;}
  win.hashchange();await new Promise(setImmediate);
  assert.equal(db.attempts.length,2);assert.equal(db.attempts.find(x=>x.id===firstId).paused,true);
  await click('submit');await click('finish');win.hashchange();
  assert.match(element('#app').innerHTML,/Subject breakdown/);
  await new Promise(setImmediate);assert.equal(db.attempts.find(x=>x.id!==firstId).status,'completed');
  location.hash='#history';win.hashchange();await new Promise(setImmediate);
  await click('history-filter:pending');assert.match(element('#app').innerHTML,/Resume/);assert.doesNotMatch(element('#app').innerHTML,/Second test/);
  await click('history-filter:completed');assert.match(element('#app').innerHTML,/Second test/);assert.doesNotMatch(element('#app').innerHTML,/Resume/);
  await click('history-filter:all');assert.match(element('#app').innerHTML,/Second test/);assert.match(element('#app').innerHTML,/Resume/);
  await click('resume:'+firstId);win.hashchange();
  assert.match(element('#app').innerHTML,/PRACTICE MODE/);
  await click('submit');await click('finish');win.hashchange();await new Promise(setImmediate);
  assert.equal(store.has('testbank.workspace.v1'),false);
  assert.equal(db.attempts.length,2);assert.ok(db.attempts.every(x=>x.status==='completed'));assert.equal(db.attempts.find(x=>x.id===firstId).answers[0],0);
  location.hash='#notebook';win.hashchange();assert.match(element('#app').innerHTML,/Mistake notebook/);
 }finally{globalThis.setInterval=interval;}
});
