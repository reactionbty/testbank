import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCSV,validateImport,groupQuestions,scoreAttempt,makeAttempt,demoQuestions,escapeHTML} from '../src/core.js';
import {paperImage} from '../src/portal.js';
import {parseQuestionText} from '../src/pdf.js';
const csv='exam,year,shift,subject,chapter,prompt,option_a,option_b,option_c,option_d,correct,explanation\nSSC CGL,2025,1,Maths,Ratio,"A, B?",1,2,3,4,B,"Line 1\nLine 2"';
test('quoted CSV, multiline fields and answer validation',()=>{
 const r=validateImport(csv,'csv');assert.equal(r.errors.length,0);assert.equal(r.valid[0].prompt,'A, B?');assert.equal(r.valid[0].correct,1);assert.equal(r.valid[0].explanation,'Line 1\nLine 2');
});
test('duplicate and malformed CSV rejected',()=>{
 const r=validateImport(csv,'csv');assert.equal(validateImport(csv,'csv',r.valid).valid.length,0);
 assert.throws(()=>parseCSV('a,b\n"bad,2'));assert.equal(validateImport('not json','json').errors.length,1);
});
test('JSON numeric answers are zero based',()=>{
 const q={exam:'SSC',subject:'English',chapter:'Grammar',prompt:'Q',options:['a','b','c','d'],correct:0};
 assert.equal(validateImport(JSON.stringify([q]),'json').valid[0].correct,0);
 q.correct=4;assert.equal(validateImport(JSON.stringify([q]),'json').valid.length,0);
});
test('grouping and scoring snapshots',()=>{
 const qs=demoQuestions();assert.equal(groupQuestions(qs,'shift').length,1);assert.ok(groupQuestions(qs,'chapter').length>1);
 const a=makeAttempt(qs.slice(0,3),{title:'Test',mode:'exam',minutes:2,positive:2,negative:0.5});
 a.answers=[a.questions[0].correct,(a.questions[1].correct+1)%4,null];
 assert.deepEqual(scoreAttempt(a),{correct:1,wrong:1,blank:1,score:1.5});
 assert.ok(a.deadline>Date.now());assert.notEqual(a.questions[0],qs[0]);
});
test('each new attempt shuffles options and keeps keys, Hindi text and paper images aligned',()=>{
 const question={id:'shuffle-q',subject:'Maths',prompt:'Choose C',options:['Option A','Option B','Option C','Option D'],correct:2,
  hi:{prompt:'प्रश्न',options:['विकल्प अ','विकल्प ब','विकल्प स','विकल्प द'],explanation:'व्याख्या'},
  paperImages:['PROMPT','IMAGE_A','IMAGE_B','IMAGE_C','IMAGE_D']};
 const settings={title:'Option order',mode:'practice',positive:2,negative:.5};
 const first=makeAttempt([question],settings,()=>0).questions[0];
 assert.deepEqual(first.optionOrder,[1,2,3,0]);
 assert.deepEqual(first.options,['Option B','Option C','Option D','Option A']);
 assert.equal(first.correct,1);assert.equal(first.options[first.correct],'Option C');
 assert.deepEqual(first.hi.options,['विकल्प ब','विकल्प स','विकल्प द','विकल्प अ']);
 assert.match(paperImage(first,1),/data:image\\/webp;base64,IMAGE_B/);

 const retry=makeAttempt([first],settings,()=>0).questions[0];
 assert.deepEqual(retry.optionOrder,[2,3,0,1]);
 assert.deepEqual(retry.options,['Option C','Option D','Option A','Option B']);
 assert.equal(retry.correct,0);assert.equal(retry.options[retry.correct],'Option C');
 assert.deepEqual(retry.hi.options,['विकल्प स','विकल्प द','विकल्प अ','विकल्प ब']);
 assert.match(paperImage(retry,1),/data:image\\/webp;base64,IMAGE_C/);
 assert.deepEqual(question.options,['Option A','Option B','Option C','Option D']);
});
test('numbered text requires answer keys',()=>{
 const p=parseQuestionText('1. What is 1+1?\nA. 1\nB. 2\nC. 3\nD. 4\nAnswer: B\nExplanation: Addition.',{exam:'SSC',subject:'Maths',chapter:'Numbers'});
 assert.equal(p.errors.length,0);assert.equal(p.rows[0].correct,'B');
 assert.equal(parseQuestionText('1. Missing key',{ }).errors.length,1);
});
test('HTML escaping',()=>assert.equal(escapeHTML('<a "x">'),'&lt;a &quot;x&quot;&gt;'));
