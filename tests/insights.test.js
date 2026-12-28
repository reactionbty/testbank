import test from 'node:test';
import assert from 'node:assert/strict';
import {validateImport,makeAttempt,demoQuestions} from '../src/core.js';
import {summary,breakdown,notebook,progress,smartSelect,localized,advanceClock,nextSection,dayKey} from '../src/insights.js';
import {resultPanel,reviewRows,progressPanel} from '../src/study-ui.js';
const qs=demoQuestions();
function attempt(settings={}){return makeAttempt(qs,{title:'Test',mode:'exam',minutes:60,positive:2,negative:.5,...settings});}
test('bilingual import and difficulty validation',()=>{
 const q={exam:'SSC',subject:'Maths',chapter:'Ratio',prompt:'Q',options:['1','2','3','4'],correct:1,difficulty:'hard',hi:{prompt:'प्रश्न',options:['एक','दो','तीन','चार'],explanation:'हल'}};
 const r=validateImport(JSON.stringify([q]),'json');assert.equal(r.valid[0].difficulty,'hard');
 assert.equal(localized(r.valid[0],'hi').prompt,'प्रश्न');assert.equal(localized(r.valid[0],'en').prompt,'Q');
 q.hi.options.pop();assert.equal(validateImport(JSON.stringify([q]),'json').valid.length,0);
});
test('section timing groups subjects and advances across elapsed sections',()=>{
 const a=attempt({sectionMinutes:1});assert.equal(a.sections.length,4);
 assert.equal(a.index,0);const first=a.deadline;
 assert.equal(advanceClock(a,first+60001),true);assert.equal(a.sectionIndex,2);
 assert.equal(a.deadline,first+120000);
 advanceClock(a,first+180000);assert.equal(a.status,'completed');assert.equal(a.completed,first+180000);
});
test('manual section advance resets its deadline',()=>{
 const a=attempt({sectionMinutes:5});assert.equal(nextSection(a,1000),true);assert.equal(a.deadline,301000);
 assert.equal(a.index,a.sections[1].start);
});
test('analytics, notebook and smart filters use answer history',()=>{
 const a=attempt();a.status='completed';a.completed=Date.now();a.answers[0]=a.questions[0].correct;a.answers[1]=(a.questions[1].correct+1)%4;a.times[1]=65000;
 const s=summary(a);assert.equal(s.correct,1);assert.equal(s.wrong,1);assert.equal(s.accuracy,50);assert.equal(s.lost,.5);
 assert.equal(breakdown(a,'subject').length,4);
 const rows=notebook([a],qs);assert.equal(rows[1].wrong,1);assert.equal(rows[1].slow,1);
 assert.deepEqual(smartSelect(rows,{source:'wrong',count:5}).map(q=>q.id),[qs[1].id]);
 assert.deepEqual(smartSelect(rows,{source:'slow',count:5}).map(q=>q.id),[qs[1].id]);
 assert.equal(progress([a]).today,2);assert.equal(progress([a]).streak,1);
 assert.equal(dayKey(a.completed),dayKey(Date.now()));
});
test('result views render legacy and new attempts safely',()=>{
 const a=attempt();a.status='completed';a.answers[0]=a.questions[0].correct;
 assert.match(resultPanel(a),/Subject breakdown/);assert.match(reviewRows(a,'en',()=>false),/Correct answer/);
 assert.match(progressPanel([a]),/Recent accuracy/);
});
