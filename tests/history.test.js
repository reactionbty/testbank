import test from 'node:test';
import assert from 'node:assert/strict';
import {historyView,attemptCheckpoint,recoverAttempts,touchAttempt} from '../src/history.js';
import {makeAttempt} from '../src/core.js';
import {historyPage} from '../src/portal.js';
const q={id:'q1',exam:'SSC CGL',subject:'Maths',correct:0,prompt:'Old question'};
const make=(n,status='active',extra={})=>({id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),title:'Test '+n,questions:[q],answers:[0],mode:'practice',positive:2,negative:.5,status,started:n,updated_at:new Date(n).toISOString(),...extra});
test('all started attempts are counted, filtered and paginated, without dropping deleted rows into history',()=>{
 const rows=Array.from({length:62},(_,i)=>make(i+1,i%2?'completed':'active'));
 rows.push(make(63,'active',{deleted:true}));
 const all=historyView(rows);
 assert.deepEqual(all.counts,{all:62,completed:31,pending:31});
 assert.equal(all.rows.length,25);assert.equal(all.rows[0].title,'Test 62');
 assert.equal(historyView(rows,'all',2).rows.length,12);
 assert.ok(historyView(rows,'pending').rows.every(x=>x.status==='active'));
 assert.ok(historyView(rows,'completed').rows.every(x=>x.status==='completed'));
 assert.equal(historyView(rows,'pending',20).page,1);
});
test('history controls show resume only for pending and results only for completed',()=>{
 const a=make(1,'active',{paused:true}),b=make(2,'completed');
 const p=historyPage('SSC CGL',[b],[a],'pending');
 assert.match(p,/All tests/);assert.match(p,/Completed tests/);assert.match(p,/Pending tests/);
 assert.match(p,/Resume/);assert.match(p,/Paused/);assert.doesNotMatch(p,/data-action="review:/);
 const c=historyPage('SSC CGL',[b],[a],'completed');
 assert.match(c,/data-action="review:/);assert.doesNotMatch(c,/data-action="resume:/);
});
test('offline recovery restores a shuffled attempt from its saved option-order metadata',()=>{
 const original={...q,id:'q1',options:['A','B','C','D'],correct:2,
  hi:{prompt:'Hindi question',options:['अ','ब','स','द'],explanation:''}};
 const attempt=makeAttempt([original],{title:'Offline attempt',mode:'practice',positive:2,negative:.5},()=>0);
 const checkpoint=attemptCheckpoint([attempt]);
 assert.deepEqual(checkpoint[0].questions,[{id:'q1',optionOrder:[1,2,3,0]}]);
 const [recovered]=recoverAttempts([],checkpoint,new Map([['q1',original]]));
 assert.deepEqual(recovered.questions[0].options,['B','C','D','A']);
 assert.equal(recovered.questions[0].correct,1);
 assert.deepEqual(recovered.questions[0].hi.options,['ब','स','द','अ']);
 assert.deepEqual(recovered.questions[0].optionOrder,[1,2,3,0]);
});
test('recovery keeps newer pending progress with original snapshots and does not revive completed or deleted attempts',()=>{
 const old=make(1),later=make(1,'active',{answers:[1],updated_at:new Date(10).toISOString()});
 const bank=new Map([['q1',{...q,prompt:'Edited question'}]]);
 const checkpoint=attemptCheckpoint([later]);
 assert.deepEqual(checkpoint[0].questions,['q1']);
 const [recovered]=recoverAttempts([old],checkpoint,bank);
 assert.equal(recovered.answers[0],1);assert.equal(recovered.questions[0].prompt,'Old question');
 assert.equal(recoverAttempts([{...old,status:'completed'}],checkpoint,bank)[0].status,'completed');
 assert.equal(recoverAttempts([{...old,deleted:true}],checkpoint,bank)[0].deleted,true);
 const created=recoverAttempts([],checkpoint,bank);assert.equal(created.length,1);
 assert.equal(created[0].answers[0],1);
 const version=created[0].updated_at;touchAttempt(created[0]);assert.ok(Date.parse(created[0].updated_at)>Date.parse(version));
});
