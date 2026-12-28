import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogue} from '../src/portal.js';
import {makeAttempt,scoreAttempt} from '../src/core.js';
test('CHSL demo is timed, scored, and distinct from the original shift',()=>{
 const rows=Array.from({length:100},(_,i)=>({id:String(i),num:i+1,exam:'SSC CHSL',year:'2025',subject:['English','Reasoning','Maths','General Awareness'][Math.floor(i/25)],correct:1,...(i>=25&&i<75?{date:'2025-11-12',shift:'2',kind:'PYQ'}:{sourceBatch:'chsl-2025-demo-01',kind:'Practice'})}));
 const ui={tab:'papers',subject:'',year:'2025'};
 const m=catalogue(rows,ui,'SSC CHSL');
 assert.equal(m.size,100);assert.equal(ui.minutes,60);assert.equal(m.list[1].questions.length,50);
 const a=makeAttempt(m.selected.questions,{mode:'exam',minutes:ui.minutes,positive:2,negative:0.5});
 assert.equal(a.deadline-a.started,3600000);a.answers=a.questions.map(q=>q.correct);assert.equal(scoreAttempt(a).score,200);
 assert.equal(catalogue(rows,{...ui,subject:'English'},'SSC CHSL').size,25);
 assert.equal(catalogue(rows.slice(0,99),{...ui},'SSC CHSL').list.some(t=>t.key==='chsl-demo-01'),false);
});
