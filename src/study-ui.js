import {renderMathText} from './math.js?v=26';
import {paperImage,subjectOf} from './portal.js?v=30';
import {escapeHTML as esc} from './core.js';
import {summary,breakdown,progress,duration,localized} from './insights.js';
const button=(label,action,cls='secondary')=>`<button class="btn ${cls}" data-action="${esc(action)}">${esc(label)}</button>`;
const stat=(n,label)=>`<div class="stat"><strong>${esc(n)}</strong><span>${esc(label)}</span></div>`;
const pct=n=>n==null?'—':n+'%';
export function progressPanel(attempts,p=progress(attempts)){
 const recent=p.done.slice(-10);
 const head=`<div class="section-head"><h2>Study progress</h2>${button('Mistake notebook','go:notebook')}</div>`;
 if(!recent.length)return head+'<section class="panel study-panel"><p class="muted">Finish a test to see your accuracy, subject scores and chapters to revise.</p></section>';
 return `${head}<section class="panel study-panel">
 <h3>Recent accuracy</h3><div class="trend">${recent.map(a=>{const s=summary(a);return `<div class="trend-item" title="${esc(a.title)}"><span>${pct(s.accuracy)}</span><i style="height:${Math.max(3,s.accuracy||0)}%"></i></div>`;}).join('')}</div>
 <div class="study-columns"><div><h3>Subject performance</h3>${rankRows(p.subjects.slice(0,5))}</div><div><h3>Chapters to revise</h3>${rankRows(p.chapters.slice(0,5))}</div></div></section>`;
}
function rankRows(rows){
 return rows.length?`<div class="metric-list">${rows.map(r=>`<div><span>${esc(r.label)}</span><strong>${pct(r.accuracy)} · ${r.correct+r.wrong} answered</strong></div>`).join('')}</div>`:'<p class="muted">No answered questions yet.</p>';
}
export function resultPanel(a,attempts=[]){
 const s=summary(a);
 const signature=x=>JSON.stringify([x.mode,x.positive,x.negative,x.questions.map(q=>q.id).sort()]);
 const previous=attempts.filter(x=>x.id!==a.id&&x.status==='completed'&&(x.completed||x.started)<(a.completed||a.started)&&signature(x)===signature(a)).sort((x,y)=>(y.completed||y.started)-(x.completed||x.started))[0];
 const prior=previous?summary(previous):null;
 const comparison=prior?`<h3>Compared with your previous attempt</h3><div class="metric-list"><div><span>Previous score</span><strong>${prior.score} / ${prior.maximum}</strong></div><div><span>Score change</span><strong>${s.score-prior.score>0?'+':''}${Number((s.score-prior.score).toFixed(2))}</strong></div><div><span>Previous accuracy</span><strong>${pct(prior.accuracy)}</strong></div></div>`:'';
 const table=key=>`<div class="table-wrap"><table><thead><tr><th>${key==='subject'?'Subject':'Chapter'}</th><th>Score</th><th>Correct</th><th>Wrong</th><th>Accuracy</th><th>Time</th></tr></thead><tbody>${breakdown(a,key).map(g=>`<tr><td>${esc(g.label)}</td><td>${Number(g.score.toFixed(2))}</td><td>${g.correct}</td><td>${g.wrong}</td><td>${pct(g.accuracy)}</td><td>${s.timed?duration(g.elapsed):'—'}</td></tr>`).join('')}</tbody></table></div>`;
 const slow=a.questions.map((q,i)=>({q,i,t:a.times?.[i]||0})).filter(x=>x.t>0).sort((x,y)=>y.t-x.t).slice(0,5);
 return `<div class="stats">${stat(s.score+' / '+s.maximum,'Score')}${stat(pct(s.accuracy),'Accuracy of answers')}${stat(s.rate+'%','Attempt rate')}${stat(s.timed?duration(s.elapsed):'—','Time on questions')}</div>
 <section class="panel study-panel"><div class="metric-list"><div><span>Correct / incorrect / skipped</span><strong>${s.correct} / ${s.wrong} / ${s.blank}</strong></div>
 <div><span>Negative marks lost</span><strong>${Number(s.lost.toFixed(2))}</strong></div><div><span>Average time per question</span><strong>${s.timed?duration(s.average):'—'}</strong></div></div>
 ${comparison}<h3>Subject breakdown</h3>${table('subject')}<h3>Chapter breakdown</h3>${table('chapter')}
 ${slow.length?`<h3>Slowest questions</h3><div class="metric-list">${slow.map(x=>`<div><span>Q${x.i+1} · ${esc(x.q.chapter)}</span><strong>${duration(x.t)}</strong></div>`).join('')}</div>`:''}
 <div class="card-actions">${button('Retry full test','retry:full','primary')}${button('Retry incorrect','retry:wrong')}${button('Retry skipped','retry:blank')}</div></section>`;
}
export function reviewRows(a,lang,isBookmarked){
 return `<div class="question-list">${a.questions.map((original,i)=>{
  const q=localized(original,lang), ans=a.answers[i], render=subjectOf(q)==='Maths'?renderMathText:esc, status=ans==null?'Skipped':ans===q.correct?'Correct':'Incorrect';
  return `<article class="review-row"><div class="tags"><span>Q${i+1}</span><span>${status}</span>${a.times?.[i]? `<span>${duration(a.times[i])}</span>`:''}</div>
  <h3>${paperImage(q,0)}</h3><div class="review-options">${q.options.map((o,j)=>`<div class="${j===q.correct?'right-option':ans===j?'wrong-option':''}">${'ABCD'[j]}. ${paperImage(q,j+1)} ${j===q.correct?' · Correct':ans===j?' · Your answer':''}</div>`).join('')}</div><p>Your answer: ${ans==null?'—':render(q.options[ans])}</p><p>Correct answer: ${render(q.options[q.correct])}</p>
  <p class="muted">${render(q.explanation||'No explanation provided.')}</p>
  ${button(isBookmarked(original.id)?'Remove bookmark':'Bookmark','bookmark:'+original.id)}</article>`;
 }).join('')}</div>`;
}
export function notebookPanel(rows,filter){
 const labels={wrong:'Incorrect',blank:'Skipped',bookmarked:'Bookmarked',slow:'Slow (60s+)',frequent:'Repeated mistakes'};
 const list=rows.filter(r=>filter==='wrong'?r.wrong:filter==='blank'?r.blank:filter==='bookmarked'?r.q.bookmarked:filter==='slow'?r.slow:r.wrong>=2);
 return `<div class="page-heading"><div><div class="eyebrow">REVISION</div><h1>Mistake notebook</h1><p>Turn past attempts into focused revision.</p></div>
 <div class="heading-actions">${list.length?button('Practice this list','notebook-practice','primary'):''}</div></div>
 <div class="tabs">${Object.entries(labels).map(([k,v])=>`<button class="btn ${k===filter?'primary':'secondary'}" data-action="notebook-tab:${k}">${v}</button>`).join('')}</div>
 <div class="section-head"><h2>${labels[filter]} · ${list.length}</h2></div>
 ${list.length?`<div class="question-list">${list.slice(0,200).map(r=>`<article class="question-row"><div class="question-body"><div class="tags"><span>${esc(r.q.subject)}</span><span>${esc(r.q.chapter)}</span></div><h3>${paperImage(r.q,0)}</h3><small>Wrong ${r.wrong} · Skipped ${r.blank}</small></div>${button(r.q.bookmarked?'Unbookmark':'Bookmark','bookmark:'+r.q.id)}</article>`).join('')}</div>`:'<div class="empty"><h3>Nothing here yet</h3><p>Complete a test or bookmark a question to build your notebook.</p></div>'}
 ${list.length>200?'<p class="footnote">Showing the first 200. Practice uses the full list.</p>':''}`;
}
export function smartForm(qs){
 const options=k=>[...new Set(qs.map(q=>q[k]).filter(Boolean))].sort().map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join('');
 return `<form id="smart-form" class="stack"><p class="muted">Choose filters and a question count. Questions are sampled randomly from your bank.</p>
 <div class="form-grid">${[['exam','Exam'],['year','Year'],['shift','Shift'],['subject','Subject'],['chapter','Chapter']].map(([k,l])=>`<label class="field"><span>${l}</span><select name="${k}"><option value="">All</option>${options(k)}</select></label>`).join('')}
 <label class="field"><span>Difficulty</span><select name="difficulty"><option value="">Any</option><option>easy</option><option>medium</option><option>hard</option></select></label></div>
 <label class="field"><span>Question source</span><select name="source"><option value="all">All questions</option><option value="wrong">Previously incorrect</option><option value="blank">Previously skipped</option><option value="bookmarked">Bookmarked</option><option value="unseen">Never attempted</option><option value="slow">Slow questions</option></select></label>
 <label class="field"><span>Question count</span><input name="count" type="number" min="1" max="2000" value="25" required></label>
 <button class="btn primary">Configure test</button></form>`;
}
