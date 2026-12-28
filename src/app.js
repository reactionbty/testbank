import {scopedQuestions,scopedAttempts,examOptions,examKey} from './scope.js';
import {stamp,escapeHTML as esc,signature,validateImport,groupQuestions,makeAttempt} from './core.js?v=14';
import {buildFullTest} from './catalog.js';
import * as cloud from './cloud.js?v=23';
import {nextSection,advanceClock,notebook,progress} from './insights.js';
import {progressPanel,resultPanel,notebookPanel} from './study-ui.js?v=29';
import * as portal from './portal.js?v=30';
import {attemptCheckpoint,recoverAttempts,touchAttempt} from './history.js';
const root=document.querySelector('#app');
try{localStorage.removeItem('testbank.session.v1');}catch{}
function restoreImages(attempts,questions){
 const bank=new Map(questions.map(q=>[q.id,q]));
 for(const a of attempts)for(const q of a.questions||[]){
  const source=bank.get(q.id);
  if(!q.paperRef)continue;
  // A historical snapshot may refer to a disabled question outside the live catalogue.
  if(!source){if(!q.paperImages)q.diagramsPending=true;continue;}
  if(source.sourceText==='text-v1'&&q.sourceText!=='text-v1'){
   q.prompt=source.prompt;q.options=source.options;q.sourceText=source.sourceText;
  }
  if(source.paperImages)q.paperImages=source.paperImages;
 }
}
async function boot(){
 root.innerHTML='<main class="gate" role="status">Opening your workspace…</main>';
 try{
  await cloud.authorize();
  const [questions,attempts,completedTests]=await Promise.all([
   cloud.read('tb_questions'),cloud.read('tb_attempts'),cloud.readTestCompletions()
  ]);
  questions.sort((a,b)=>(a.num||0)-(b.num||0));
  restoreImages(attempts,questions);
  mount(cloud.currentUser(),{questions,attempts,completedTests});
 }catch(err){login(err.message);}
}
function login(error=''){
 root.innerHTML=`<main class="gate"><section class="card private-login">
 <img src="./assets/icon.svg" alt="" width="48" height="48">
 <div class="eyebrow">TESTBANK · PRIVATE</div><h1>Sign in to study</h1>
 <p>Access your SSC papers, saved tests and results.</p>
 <form class="stack" id="login">
 <label class="field"><span>Email</span><input name="email" type="email" required autocomplete="username" placeholder="Your email address"></label>
 <label class="field"><span>Password</span><input name="password" type="password" required autocomplete="current-password" placeholder="Your password"></label>
 <div role="alert">${esc(error)}</div>
 <button class="btn primary" type="submit">Sign in</button></form></section></main>`;
 const form=document.querySelector('#login');
 form.onsubmit=async e=>{
  e.preventDefault();
  const button=form.querySelector('button');
  button.disabled=true;button.textContent='Signing in…';
  try{
   await cloud.signIn(form.elements.email.value.trim(),form.elements.password.value);
   form.reset();await boot();
  }catch(err){login(err.message);}
 };
}
if(cloud.currentUser())await boot();else login();
function mount(user,state){
 const prefKey='testbank.preferences.'+user.id;
 const pendingKey='testbank.pending.'+user.id;
 const known={questions:new Map(),attempts:new Map()};
 for(const kind of Object.keys(known))for(const row of state[kind])known[kind].set(row.id,row.updated_at);
 const byId=new Map(state.questions.map(q=>[q.id,q]));
 try{
  const legacy=JSON.parse(localStorage.getItem('testbank.workspace.v1')||'null');
  const mine=legacy&&(!legacy.accountId||legacy.accountId===user.id);
  state.prefs=JSON.parse(localStorage.getItem(prefKey)||'null')||(mine&&legacy.prefs)||{targetExam:state.questions.some(q=>q.exam==='SSC CHSL')?'SSC CHSL':'',lang:'en',goal:25};
  const recovered=JSON.parse(sessionStorage.getItem(pendingKey)||'[]');
  const durable=JSON.parse(localStorage.getItem(pendingKey)||'[]');
  state.attempts=recoverAttempts(state.attempts,[...(mine?legacy.attempts||[]:[]),...recovered,...durable],byId);
 }catch{}

let managedSelection=new Set(), reviewOnly=false, bankExpanded=false;
const completionBusy=new Set();
let listPage=0, notebookTab='wrong', timing=null, lastCheckpoint=0;
let historyFilter='all',historyPage=0;
const prefs=()=>state.prefs||{lang:'en',goal:25};
const setPref=(key,value)=>{state.prefs={...prefs(),[key]:value};persist();};
let route='',modal=null,filters={search:'',exam:'',subject:'',chapter:'',year:''};
let activeId=null,syncBusy=false,saved=true;
let model,reviewIndex=0,reviewFilter='All',format=prefs().lang||'en',zoom=false;
const ui={tab:'papers',pick:'',year:'',subject:prefs().subject??'Maths',mode:'exam',minutes:0,count:25};
const app=document.querySelector('#app'),overlay=document.querySelector('#overlay');
const dark=()=>document.documentElement?.classList?.contains('dark')||false;
function applyTheme(){
 const theme=prefs().theme||'system';
 const night=theme==='dark'||theme==='system'&&typeof matchMedia==='function'&&matchMedia('(prefers-color-scheme: dark)').matches;
 document.documentElement?.classList.toggle('dark',night);
 document.querySelector('meta[name=theme-color]')?.setAttribute?.('content',night?'#16232c':'#f5f8f8');
}
function updateThemeButton(){
 const el=document.querySelector('button.theme');
 if(el)el.outerHTML=portal.theme(dark());
}
const icons={
 history:'<path d="M3 11a9 9 0 1 1 2 7 M3 5v6h6M12 7v6l4 2"/>',
 cloud:'<path d="M7 18a5 5 0 0 1-1-10 6.5 6.5 0 0 1 12 1 4.5 4.5 0 0 1 0 9H7z"/>',
 star:'<path d="m12 3 2.8 5.8 6.4.9-4.6 4.5 1.1 6.3-5.7-3-5.7 3 1.1-6.3-4.6-4.5 6.4-.9Z"/>',
 edit:'<path d="m16 4 4 4M4 20l4-1L21 6l-4-4L4 15Z"/>',
 bank:'<path d="M4 5h6a3 3 0 0 1 3 3v12a4 4 0 0 0-4-2H4zM20 5h-4a3 3 0 0 0-3 3v12a4 4 0 0 1 4-2h3z"/>',
 layers:'<path d="m12 3 9 5-9 5-9-5 9-5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
 sliders:'<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2" fill="currentColor"/><circle cx="15" cy="12" r="2" fill="currentColor"/><circle cx="8" cy="18" r="2" fill="currentColor"/>',
 upload:'<path d="M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4"/>',
 arrow:'<path d="M4 12h15m-6-6 6 6-6 6"/>',
 play:'<path d="m8 4 12 8-12 8z"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2"/>',
 check:'<path d="m4 12 5 5L20 6"/>',
 plus:'<path d="M12 4v16M4 12h16"/>',
 menu:'<path d="M3 6h18M3 12h18M3 18h18"/>',
 close:'<path d="m6 6 12 12M18 6 6 18"/>',
};
const icon=(name,size=20)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]||''}</svg>`;
const targetExam=()=>prefs().targetExam||'';
const allQuestions=()=>state.questions.filter(q=>!q.deleted);
const allAttempts=()=>state.attempts.filter(a=>!a.deleted);
const questions=()=>scopedQuestions(state.questions,targetExam());
const questionYear=q=>String(q.year||(/^\d{4}-\d{2}-\d{2}/.test(q.date)?q.date.slice(0,4):''));
const attempts=()=>scopedAttempts(state.attempts,targetExam());
const active=()=>attempts().filter(a=>a.status==='active');
let sending=null;
function dirty(kind){
 return state[kind].filter(x=>!known[kind].has(x.id)||known[kind].get(x.id)!==x.updated_at);
}
function checkpoint(){
 try{
  localStorage.setItem(prefKey,JSON.stringify(prefs()));
  const rows=attemptCheckpoint(dirty('attempts'));
  sessionStorage.setItem(pendingKey,JSON.stringify(rows));
  // A compact, account-scoped recovery queue survives a closed tab or offline restart.
  // Remove entries only after their version is confirmed in Supabase.
  const queued=new Map(JSON.parse(localStorage.getItem(pendingKey)||'[]').map(a=>[a.id,a]));
  for(const [id,a] of queued){
   const saved=known.attempts.get(id);
   if(saved&&Date.parse(saved)>=Date.parse(a.updated_at))queued.delete(id);
  }
  for(const a of rows){
   const old=queued.get(a.id);
   if(!old||Date.parse(a.updated_at)>=Date.parse(old.updated_at))queued.set(a.id,a);
  }
  if(queued.size)localStorage.setItem(pendingKey,JSON.stringify([...queued.values()]));
  else localStorage.removeItem(pendingKey);
 }catch{toast('Storage full. Keep this tab open until synced.');}
}
function activeAll(){return state.attempts.filter(a=>!a.deleted&&a.status==='active');}
function status(value){
 saved=value==='Synced';
 const el=document.querySelector('[data-sync]');
 if(el)el.textContent=value;
}
function flush(){
 if(sending)return sending;
 const run=async()=>{
  try{
   for(;;){
    const kind=dirty('attempts').length?'attempts':'questions';
    const batch=dirty(kind).slice(0,kind==='attempts'?5:100);
    if(!batch.length)break;
    status('Syncing…');
    const copies=structuredClone(batch);
    await cloud.write('tb_'+kind,copies);
    for(const row of copies)known[kind].set(row.id,row.updated_at);
    checkpoint();
   }
   status('Synced');return true;
  }catch{
   status('Sync pending');toast('Sync pending. Keep this tab open and retry in Settings.');return false;
  }
 };
 sending=Promise.resolve().then(run).then(result=>{
  sending=null;
  if(result&&(dirty('attempts').length||dirty('questions').length))return flush();
  return result;
 });
 return sending;
}
function persist(){
 checkpoint();
 if(dirty('attempts').length||dirty('questions').length)void flush();
 return true;
}
async function refreshHistory(){
 if(syncBusy||!await flush())return;
 syncBusy=true;
 try{
  const rows=await cloud.read('tb_attempts');
  restoreImages(rows,state.questions);
  const local=new Map(state.attempts.map(a=>[a.id,a]));
  for(const row of rows){
   const old=local.get(row.id);
   if(old&&(!known.attempts.has(row.id)||known.attempts.get(row.id)!==old.updated_at||Date.parse(old.updated_at)>Date.parse(row.updated_at)))continue;
   local.set(row.id,row);known.attempts.set(row.id,row.updated_at);
  }
  state.attempts=[...local.values()];
  if(!modal&&['history','tests','progress','notebook','settings'].includes(route))render();
 }finally{syncBusy=false;}
}
window.addEventListener('beforeunload',e=>{
 if(dirty('attempts').length||dirty('questions').length){e.preventDefault();e.returnValue=true;}
});

function toast(message){const el=document.querySelector('#toast');el.textContent=message;el.classList.add('visible');clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove('visible'),3500);}
const btn=(label,action,kind='secondary',ic='')=>`<button class="btn ${kind}" data-action="${action}">${ic?icon(ic,17):''}${label}</button>`;
const empty=(title,desc,action='')=>`<div class="empty"><div class="empty-icon">${icon('bank',24)}</div><h3>${title}</h3><p>${desc}</p>${action}</div>`;
const heading=(eyebrow,title,desc,actions='')=>`<div class="page-heading"><div><div class="eyebrow">${eyebrow}</div><h1>${title}</h1><p>${desc}</p></div><div class="heading-actions">${actions}</div></div>`;
const current=()=>{
 if(!activeId)return null;
 const a=state.attempts.find(x=>x.id===activeId);
 return a&&scopedAttempts([a],targetExam())[0];
};
const done=()=>attempts().filter(a=>a.status==='completed').sort((a,b)=>(b.completed||b.started)-(a.completed||a.started));
const liveAttempts=()=>active().sort((a,b)=>b.started-a.started);
function readRules(){
 const [gain,loss]=prefs().rules?.[targetExam()]||[2,.5];
 Object.assign(ui,{gain,loss});
}
function resetSelection(tab='papers'){
 Object.assign(ui,{tab,pick:'',minutes:0,count:25});
}
function selectExam(value){
 resetBank();resetSelection();ui.year='';ui.subject='';historyPage=0;
 state.prefs={...prefs(),targetExam:value,subject:''};
 readRules();persist();
}
function top(){
 return portal.header({page:route,exam:targetExam(),exams:examOptions(allQuestions(),targetExam()),dark:dark(),saved});
}
function home(){const warning='';
 const qs=questions();
 model=portal.catalogue(qs,ui,targetExam());
 return portal.testsPage({qs,done:done(),live:liveAttempts()[0],ui,model,exam:targetExam(),saved,warning,completedTests:state.completedTests||[]});
}
function selectTest(index){
 const row=model.list[index];if(!row)return;
 const list=document.querySelector('#list');
 const old=list.querySelector('.item.on'),next=list.children[index];
 if(!next||old===next)return;
 if(old){old.classList.remove('on');old.querySelector('.item-main')?.setAttribute('aria-pressed','false');}
 next.classList.add('on');next.querySelector('.item-main')?.setAttribute('aria-pressed','true');
 model.selected=row;model.size=row.questions.length;
 ui.pick=row.key;ui.minutes=row.minutes||Math.min(360,model.size);
 refreshSetup();
}
function filterTests(input){
 const words=input.value.trim().toLowerCase().split(/\s+/);
 const list=document.querySelector('#list');
 const items=list.children;
 let first=-1,n=0,selectedVisible=false;
 for(let i=0;i<items.length;i++){
  const item=items[i],row=model.list[i];
  const haystack=(item.textContent+' '+row.title+' '+row.subtitle+' '+row.date).toLowerCase();
  item.hidden=!words.every(word=>haystack.includes(word));
  if(item.hidden)continue;
  if(row.key===ui.pick)selectedVisible=true;
  if(first===-1)first=i;
  n++;
 }
 document.querySelector('#match-count').textContent=n+' '+(n===1?ui.tab.slice(0,-1):ui.tab);
 for(const el of [list,document.querySelector('.setup'),document.querySelector('#mobile')])el.hidden=n===0;
 document.querySelector('#no-test').hidden=n>0;
 if(n&&!selectedVisible)selectTest(first);
}
function changeCatalogue(tab){
 const top=document.querySelector('.catalog-tools')?.getBoundingClientRect?.().top;
 resetSelection(tab);render();
 if(top!=null&&top<=1)document.querySelector('.catalog-tools')?.scrollIntoView?.({block:'start'});
}
function refreshSetup(){
 const el=document.querySelector('.setup');
 if(!el||!model)return;
 const focus=document.activeElement;
 const ref=el.contains(focus)?(focus.id?'#'+focus.id:focus.dataset.action?'[data-action="'+focus.dataset.action+'"]':''):'';
 el.innerHTML=portal.setup(ui,model);
 if(ref)el.querySelector(ref)?.focus({preventScroll:true});
 document.querySelector('#mobile').innerHTML=portal.dock(ui,model);
}
function setMinutes(n){
 ui.minutes=Math.max(1,Math.min(360,Math.round(Number(n))||1));
 const input=document.querySelector('#minute');if(input)input.value=ui.minutes;
}
function centerActive(){
 const el=document.querySelector('.nums .current'),grid=el?.parentElement;
 if(grid)grid.scrollTop=el.offsetTop-(grid.clientHeight-el.offsetHeight)/2;
}
function showSheet(){
 const panel=document.querySelector('.setup,.palette');if(!panel||panel.hidden||panel.classList.contains('sheet'))return;
 const shade=document.createElement('div');
 shade.className='sheet-shade';shade.dataset.action='hide-sheet';panel.before(shade);
 panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');
 panel.classList.add('sheet');document.body.classList.add('sheet-open');
 panel.querySelector('[data-action="hide-sheet"]').focus();
 centerActive();
}
function hideSheet(){
 document.querySelector('.sheet-shade')?.remove?.();
 const panel=document.querySelector('.sheet');
 if(panel?.classList?.contains?.('sheet')){
  panel.classList.remove('sheet');panel.removeAttribute('role');panel.removeAttribute('aria-modal');
  document.querySelector('[data-action="show-sheet"]')?.focus({preventScroll:true});
 }
 document.body.classList.remove('sheet-open');
}
function workspace(){
 openModal('Workspace',`<div class="gap workspace-links">
 ${btn('Question Management','go:management','plain','bank')}
 ${btn('Build full test','build-full','plain','layers')}
 ${btn('Mistake notebook','go:notebook','plain','star')}
 ${btn('Study progress','go:progress','plain','history')}
 ${btn('Settings &amp; cloud sync','go:settings','plain','sliders')}${btn('Sign out','signout','plain')}</div>`);
}
const quantity=(n,label='question')=>n+' '+label+(n===1?'':'s');
function unique(key,qs=questions()){return [...new Set(qs.map(q=>key==='year'?questionYear(q):q[key]).filter(Boolean))].sort();}
function selectField(id,label,values,value,placeholder='All'){
 return `<label class="field"><span>${label}</span><select id="${id}"><option value="">${placeholder}</option>${values.map(v=>`<option value="${esc(v)}" ${v===value?'selected':''}>${esc(v)}</option>`).join('')}</select></label>`;
}
function matching(){
 return questions().filter(q=>(route!=='management'||!reviewOnly||q.classificationReview)&&(!filters.exam||q.exam===filters.exam)&&(!filters.year||questionYear(q)===filters.year)&&(!filters.subject||q.subject===filters.subject)&&(!filters.chapter||q.chapter===filters.chapter)&&(!filters.search||[q.prompt,q.exam,q.subject,q.chapter,q.shift].join(' ').toLowerCase().includes(filters.search.toLowerCase())));
}
function resetBank(){
 filters={search:'',exam:'',subject:'',chapter:'',year:''};
 managedSelection.clear();reviewOnly=false;bankExpanded=false;listPage=0;
}
function bank(){
 const f=filters;
 const activeFilters=[f.exam,f.year,f.subject,f.chapter,reviewOnly].filter(Boolean).length;
 const actions=btn('Add question','add','primary','plus');
 const total=questions().length, pending=questions().filter(q=>q.classificationReview).length;
 return `${heading('CONTENT MANAGEMENT','Question Management','Edit the questions shared by your tests.',actions)}
 <div class="management-summary"><span><strong>${total}</strong> Questions</span><span><strong>${pending}</strong> Labels to review</span>
 <button class="btn secondary" data-action="export-questions">Export questions</button>
 </div>
 <div class="panel filters"><label class="field search-field"><span>Search</span><input type="search" id="search" placeholder="Search questions or topics" value="${esc(f.search)}"></label>
 <button class="btn secondary filter-toggle" data-action="toggle-bank" aria-expanded="${bankExpanded}" aria-controls="bank-options">${icon('sliders',16)} Filters${activeFilters?' ('+activeFilters+')':''}</button>
 <div id="bank-options" class="bank-options ${bankExpanded?'expanded':''}">
 ${targetExam()?'':selectField('exam','Exam',unique('exam'),f.exam)}${selectField('year','Year',unique('year').reverse(),f.year)}${selectField('subject','Subject',unique('subject'),f.subject)}${selectField('chapter','Chapter',unique('chapter'),f.chapter)}
 <label class="check-line"><input type="checkbox" id="review-only" ${reviewOnly?'checked':''}> Labels to review</label>${btn('Reset filters','reset-bank','ghost')}</div></div>
 <div class="section-head bank-heading"><h2>Questions <span class="count" id="result-count"></span></h2>
 <div id="management-toolbar" class="management-toolbar"></div></div><div id="question-list"></div>`;
}
function managementToolbar(){
 const el=document.querySelector('#management-toolbar');if(!el||route!=='management')return;
 const n=managedSelection.size;
 if(!n){el.innerHTML=btn('Select filtered','manage-select');return;}
 el.innerHTML=`<span>${n} selected</span><button class="btn secondary" data-action="manage-select">Select filtered</button>
 <button class="btn secondary" data-action="manage-clear" ${n?'':'disabled'}>Clear</button>
 <button class="btn secondary" data-action="manage-edit" ${n?'':'disabled'}>Edit labels</button>
 <button class="btn danger" data-action="manage-delete" ${n?'':'disabled'}>Delete selected</button>`;
}
function renderList(){
 const el=document.querySelector('#question-list'); if(!el)return;
 const qs=matching(); document.querySelector('#result-count').textContent=qs.length;
 managementToolbar();
 // Render a bounded list for fast browsing on large banks.
 const limit=50;
 listPage=Math.max(0,Math.min(listPage,Math.ceil(qs.length/limit)-1));
 el.innerHTML=qs.length?`<div class="question-list">${qs.slice(listPage*limit,(listPage+1)*limit).map((q,i)=>`<article class="question-row">
 <input class="pick" type="checkbox" data-manage-pick="${q.id}" aria-label="Select question ${listPage*limit+i+1} for management" ${managedSelection.has(q.id)?'checked':''}>
 <div class="question-body"><div class="tags"><span>${esc(q.exam)}</span><span>${esc(q.subject)}</span><span>${esc(q.chapter)}</span>${q.difficulty?`<span>${esc(q.difficulty)}</span>`:''}${q.classificationReview?'<span>Labels to review</span>':''}</div><h3>${portal.paperImage(q,0)}</h3>
 <small>${esc([questionYear(q),q.tier,q.date,q.shift].filter(Boolean).join(' · '))}</small></div>
 <div class="row-tools"><button class="icon-btn" data-action="bookmark:${q.id}" aria-label="Toggle bookmark" aria-pressed="${!!q.bookmarked}">${icon('star',18)}</button><button class="icon-btn" data-action="edit-q:${q.id}" aria-label="Edit question">${icon('edit',17)}</button><button class="icon-btn delete" data-action="delete-q:${q.id}" aria-label="Delete question">${icon('close',17)}</button></div></article>`).join('')}</div>
 ${qs.length>limit?`<div class="pagination"><button class="btn secondary" data-action="page:-1" ${listPage===0?'disabled':''}>Previous</button><span>Page ${listPage+1} of ${Math.ceil(qs.length/limit)}</span><button class="btn secondary" data-action="page:1" ${(listPage+1)*limit>=qs.length?'disabled':''}>Next</button></div>`:''}`:empty('No questions found','Change the filters or add a question for this exam.',btn('Reset filters','reset-bank'));
}
function fullBuilder(){
 const exams=unique('exam').sort((a,b)=>Number(a==='Demo')-Number(b==='Demo'));
 if(!exams.length){toast('Add questions first.');return;}
 openModal('Build a full test',`<form id="full-form" class="stack"><p class="muted">Sample questions from at least two subjects. Set each subject’s question count, or use 0 to exclude it.</p>
 <label class="field"><span>Exam</span><select id="full-exam" name="exam">${exams.map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('')}</select></label>
 <label class="field"><span>Year</span><select id="full-year" name="year"><option value="">All years</option>${unique('year',questions().filter(q=>q.exam===exams[0])).sort().reverse().map(y=>`<option value="${esc(y)}">${esc(y)}</option>`).join('')}</select></label>
 <div id="full-quotas"></div><button class="btn primary">Configure test</button></form>`);
 renderQuotas(exams[0],'');
}
function renderQuotas(exam,year=''){
 const el=document.querySelector('#full-quotas');if(!el)return;
 const pool=questions().filter(q=>q.exam===exam&&(!year||questionYear(q)===year));
 const subjects=unique('subject',pool);
 el.innerHTML=subjects.map((subject,i)=>{
  const n=pool.filter(q=>q.subject===subject).length;
  return `<label class="field quota"><span>${esc(subject)} · ${n} available</span><input name="quota-${i}" data-subject="${esc(subject)}" type="number" min="0" max="${n}" value="${Math.min(25,n)}" required></label>`;
 }).join('');
}
function settings(){
 return `${heading('WORKSPACE','Settings','Manage your account and study preferences.')}
 <section class="panel settings-panel"><h2>Private account</h2><p>Completed tests and question edits sync automatically. Open History to refresh results from other devices. Finish any active test before signing out.</p>
 <div class="account-line"><strong>${esc(user.email)}</strong><div class="card-actions">${btn('Sync now','sync','primary','cloud')}${btn('Sign out','signout')}</div></div></section>
 <section class="panel settings-panel"><h2>Study preferences</h2>
 <form id="prefs-form" class="stack"><label class="field"><span>Daily question goal</span><input name="goal" type="number" min="1" max="2000" value="${prefs().goal||25}" required></label>
 <label class="field"><span>Appearance</span><select name="theme">${[["dark","Dark"],["light","Light"],["system","System"]].map(([v,l])=>`<option value="${v}" ${(prefs().theme||'system')===v?'selected':''}>${l}</option>`).join('')}</select></label>
 <label class="field"><span>Question language</span><select name="lang"><option value="en" ${prefs().lang!=='hi'?'selected':''}>English</option><option value="hi" ${prefs().lang==='hi'?'selected':''}>Hindi when available</option></select></label><button class="btn primary">Save preferences</button></form></section>
 <section class="panel settings-panel"><h2>Install app</h2><p>Use your browser’s install or Add to Home Screen option. Connect to the internet to sign in and load your papers.</p>${btn('Install Testbank','install','secondary','plus')}</section>`;
}
// Resolve snapshots through the live bank so each diagram is fetched once per session.
function revisionRows(){return notebook(attempts(),questions()).filter(r=>notebookTab==='wrong'?r.wrong:notebookTab==='blank'?r.blank:notebookTab==='bookmarked'?r.q.bookmarked:notebookTab==='slow'?r.slow:r.wrong>=2);}
let loading=null,renderVersion=0;
function missing(rows){
 return rows.some(q=>q.diagramsPending||byId.get(q.id)?.diagramsPending);
}
async function hydrate(rows){
 while(loading)await loading;
 const sources=rows.map(q=>byId.get(q.id)||q);
 if(sources.some(q=>q.diagramsPending)){
  loading=cloud.loadDiagrams(sources);
  try{await loading;}finally{loading=null;}
 }
 restoreImages(state.attempts,state.questions);
}
function prepare(rows,ready){
 openModal('Loading diagrams…','<p>Your timer will start when the diagrams are ready.</p>');
 const dialog=modal;
 hydrate(rows).then(()=>{
  if(modal!==dialog)return;
  closeModal();ready();
 }).catch(()=>{
  if(modal===dialog)openModal('Could not load diagrams','<p>Check your connection and try again. The test has not started.</p>'+btn('Close','close'));
 });
}
function render(){
 const version=++renderVersion;
 flushTiming();
 if(managedSelection.size){
  const available=new Set(questions().map(q=>q.id));
  for(const id of managedSelection)if(!available.has(id))managedSelection.delete(id);
 }
 document.body.classList.remove('sheet-open');
 const [path,id]=location.hash.slice(1).split('/');
 activeId=id||null;
 const aliases={bank:'management',dashboard:'tests',pyqs:'tests',chapters:'tests',full:'tests',sectional:'tests',shifts:'tests',custom:'tests'};
 route=Object.hasOwn(aliases,path)?aliases[path]:path||'tests';
 const a=activeId?current():null;
 if(route==='assessment'&&a?.status==='completed')route='review';
 if(['review','solutions'].includes(route)&&a?.status==='active')route='assessment';
 const needed=route==='management'?questions():
  route==='notebook'?revisionRows().slice(0,200).map(r=>r.q):
  ['review','assessment','solutions'].includes(route)&&a?a.questions:[];
 if(missing(needed)){
  app.innerHTML='<main class="gate" role="status">Loading diagrams…</main>';
  hydrate(needed).then(()=>{if(version===renderVersion)render();}).catch(()=>{
   if(version===renderVersion)app.innerHTML=empty('Unable to load diagrams','Check your connection.',btn('Retry','retry-images')+btn('Tests','go:tests'));
  });
  return;
 }
 let content='',standalone=false;
 switch(route){
 case 'management':content=bank();break;
 case 'history':content=portal.historyPage(targetExam(),done(),liveAttempts(),historyFilter,historyPage);break;
 case 'notebook':content=notebookPanel(notebook(attempts(),questions()),notebookTab);break;
 case 'progress':{
  const p=progress(attempts()),goal=prefs().goal||25;
  content=`<div class="card pad gap"><h2>Daily goal</h2><div>${p.today} of ${goal} questions · ${p.streak} day streak</div><div class="track"><div style="width:${Math.min(100,100*p.today/goal)}%"></div></div></div>`+progressPanel(attempts(),p);
  break;
 }
 case 'settings':content=settings();break;
 case 'assessment':case 'solutions':case 'review':{
  if(!a){content=empty('Test unavailable','This attempt could not be found.',btn('Go to history','go:history'));break;}
  if(route==='review'){
   content=portal.results(a,resultPanel(a,attempts()));break;
  }
  if(a.paused){
   content=`<div class="card pad gap"><h2>Test paused</h2><p>${esc(a.title)}</p><div class="line">${btn('Save &amp; exit','go:tests')}${btn('Resume','resume:'+a.id,'primary')}</div></div>`;
   break;
  }
  const review=route==='solutions';
  if(review&&!portal.indices(a,reviewFilter).includes(reviewIndex)){reviewIndex=0;reviewFilter='All';}
  const i=review?reviewIndex:a.index;
  if(!review){a.seen??=a.answers.map(v=>v!=null);if(!a.seen[i]){a.seen[i]=true;touchAttempt(a);persist();}}
  const q=a.questions[i],record=questions().find(x=>x.id===q.id);
  content=portal.questionPage({a,i,review,filter:reviewFilter,dark:dark(),lang:format,zoom,bookmarked:record?!!record.bookmarked:null});
  standalone=true;
  break;
 }
 default:route='tests';content=home();
 }
 app.innerHTML=standalone?content:top()+(content.startsWith('<main')?content:`<main class="wrap auxiliary">${content}</main>`);
 if(route==='management')renderList();
 if(standalone)centerActive();
 beginTiming();
}
function go(r){
 closeModal();hideSheet();
 if(location.hash==='#'+r){render();window.scrollTo(0,0);}
 else location.hash=r;
}
function openModal(title,content,locked=false){
 modal={title,locked,trigger:modal?.trigger||document.activeElement};overlay.innerHTML=`<div class="modal-backdrop"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div class="modal-head"><h2 id="modal-title">${title}</h2><button ${locked?'hidden':''} class="icon-btn" data-action="close" aria-label="Close dialog">${icon('close')}</button></div>${content}</section></div>`;
 app.inert=true;document.body.classList.add('modal-open');overlay.querySelector('input,textarea,select,button:not([hidden])')?.focus();
}
function closeModal(){
 const trigger=modal?.trigger;
 modal=null;app.inert=false;overlay.innerHTML='';document.body.classList.remove('modal-open');
 if(trigger?.isConnected)trigger.focus({preventScroll:true});
}
function configure(qs,title,mode,defaults={}){
 if(!qs.length){toast('Select at least one question.');return;}
 openModal('Test settings',`<form id="test-form" class="stack">
 <p class="muted">${quantity(qs.length)} · ${esc(title)}</p>
 <label class="field"><span>Test name</span><input name="title" value="${esc(title)}" required maxlength="120"></label>
 <label class="field"><span>Mode</span><select name="mode"><option value="practice" ${mode==='practice'?'selected':''}>Practice with explanations</option><option value="exam" ${mode==='exam'?'selected':''}>Timed exam</option></select></label>
 <div class="stack exam-settings" ${mode==='exam'?'':'hidden'}>
 <label class="field"><span>SSC preset</span><select id="preset"><option value="">Custom settings</option><option value="cgl">SSC CGL Tier I · editable</option><option value="chsl">SSC CHSL Tier I · editable</option><option value="gd">SSC GD · editable</option></select></label>
 <div class="form-grid"><label class="field"><span>Total minutes</span><input name="minutes" type="number" min="1" max="1440" value="${defaults.minutes||30}" required></label>
 <label class="field"><span>Minutes per subject</span><input name="sectionMinutes" type="number" min="0" max="1440" value="0" required></label></div>
 <p class="muted">Set minutes per subject to 0 to use total time. Pause before leaving to stop the timer.</p></div>
 <div class="form-grid"><label class="field"><span>Marks per correct</span><input name="positive" type="number" min="0" max="100" step="0.01" value="2" required></label>
 <label class="field"><span>Penalty per wrong</span><input name="negative" type="number" min="0" max="100" step="0.01" value="0.5" required></label></div>
 <details><summary>Test instructions</summary><p class="muted">Choose one option per question. Save &amp; next moves forward. Mark for review flags a question. Clear response removes your answer. Blank questions carry no penalty. Timed sections lock when their time expires. Check the current exam pattern before using a preset.</p></details>
 <label class="check-line"><input type="checkbox" name="shuffle"> Shuffle question order</label>
 <button class="btn primary" type="submit">${icon('play',17)} Start test</button></form>`);
 modal.questions=qs;
}
function addModal(q=null){
 openModal(q?'Edit question':'Add a question',`<form id="add-form" class="stack">
 ${q?.paperImages?'<p>This question includes a diagram. Editing text keeps the diagram.</p>':''}<div class="form-grid">${[['exam','Exam'],['year','Year'],['tier','Tier / Paper'],['date','Date (YYYY-MM-DD)'],['shift','Shift'],['subject','Subject'],['chapter','Chapter']].map(([n,l])=>`<label class="field"><span>${l}</span><input name="${n}" value="${esc(q?.[n]||(n==='exam'?targetExam():''))}" ${['exam','subject','chapter'].includes(n)?'required':''}></label>`).join('')}</div>
 <label class="field"><span>Question</span><textarea name="prompt" required>${esc(q?.prompt||'')}</textarea></label>
 ${[...'ABCD'].map((l,i)=>`<label class="field"><span>Option ${l}</span><input name="option_${l.toLowerCase()}" value="${esc(q?.options?.[i]||'')}" required></label>`).join('')}
 <label class="field"><span>Correct option</span><select name="correct">${[...'ABCD'].map((l,i)=>`<option ${q?.correct===i?'selected':''}>${l}</option>`).join('')}</select></label>
 <label class="field"><span>Explanation</span><textarea name="explanation">${esc(q?.explanation||'')}</textarea></label>
 <label class="field"><span>Difficulty</span><select name="difficulty"><option value="">Unspecified</option>${['easy','medium','hard'].map(d=>`<option ${q?.difficulty===d?'selected':''}>${d}</option>`).join('')}</select></label>
 <details><summary>Hindi translation (optional)</summary><div class="stack">
 <label class="field"><span>Hindi question</span><textarea name="prompt_hi">${esc(q?.hi?.prompt||'')}</textarea></label>
 ${[...'ABCD'].map((l,i)=>`<label class="field"><span>Hindi option ${l}</span><input name="option_${l.toLowerCase()}_hi" value="${esc(q?.hi?.options?.[i]||'')}"></label>`).join('')}
 <label class="field"><span>Hindi explanation</span><textarea name="explanation_hi">${esc(q?.hi?.explanation||'')}</textarea></label></div></details>
 <button class="btn primary">Save question</button></form>`);
 if(q)modal.editId=q.id;
}
function download(name,content,type){
 const url=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function deleteItem(kind,id){
 const list=kind==='q'?state.questions:state.attempts, item=list.find(x=>x.id===id);
 if(!item)return;
 openModal(kind==='q'?'Delete question?':'Delete attempt?',`<p>This removes it from your workspace. Synced deletions are shared on the next sync.</p><div class="card-actions">${btn('Cancel','close')} ${btn('Delete','confirm-delete:'+kind+':'+id,'danger')}</div>`);
}
function start(qs,settings){
 if(!qs.length){toast('No questions available.');return;}
 if(missing(qs))return prepare(qs,()=>start(qs,settings));
 // Starting another test preserves earlier attempts and stops their timers.
 pauseOthers();
 const a=makeAttempt(qs,settings);
 a.seen=a.questions.map((_,i)=>i===0);
 state.attempts.push(a);
 persist();
 format=prefs().lang||'en';zoom=false;go('assessment/'+a.id);
}
function savePause(a,save=true){
 flushTiming(false);
 if(a.deadline){a.remaining=Math.max(0,a.deadline-Date.now());a.deadline=null;}
 a.paused=true;touchAttempt(a);if(save)persist();
}
function pauseOthers(except){
 expire();
 for(const a of activeAll())if(a.id!==except&&!a.paused)savePause(a,false);
}

function pause(){
 const a=current();if(!a||a.status!=='active'||a.paused||expireAndRender())return;
 savePause(a);render();
 openModal('Test paused',`<div class="gap"><p>${esc(a.title)} · ${portal.fmt(portal.elapsed(a))} elapsed</p><div class="actions">${btn('Save &amp; exit','go:tests')+btn('Resume','resume:'+a.id,'primary')}</div></div>`,true);
}
function resume(id){
 const a=attempts().find(x=>x.id===id);if(!a)return;
 if(a.status==='completed'){go('review/'+id);return;}
 if(missing(a.questions))return prepare(a.questions,()=>resume(id));
 pauseOthers(a.id);
 if(a.status==='completed'){go('review/'+id);return;}
 if(a.paused){
  if(a.mode==='exam')a.deadline=Date.now()+Math.max(0,a.remaining||0);
  delete a.remaining;delete a.paused;touchAttempt(a);
 }
 persist();
 format=prefs().lang||'en';zoom=false;go('assessment/'+id);
}
function updateAttempt(fn){
 const a=current();
 if(route!=='assessment'||!a||a.paused||missing(a.questions)||a.status!=='active'||expireAndRender())return;
 const previous=a.index;
 flushTiming(false);fn(a);
 a.seen??=a.answers.map(x=>x!=null);a.seen[a.index]=true;touchAttempt(a);
 if(previous!==a.index)zoom=false;
 persist();render();
 if(previous!==a.index){window.scrollTo(0,0);document.querySelector('.prompt')?.focus?.({preventScroll:true});}
}
function jump(index){
 hideSheet();
 const a=current();if(!a||!Number.isInteger(index))return;
 if(route==='solutions'){
  if(!portal.indices(a,reviewFilter).includes(index))return;
  reviewIndex=index;zoom=false;render();window.scrollTo(0,0);
 }else updateAttempt(a=>{
  const section=a.sections?.[a.sectionIndex];
  if(index>=(section?.start??0)&&index<=(section?.end??a.questions.length-1))a.index=index;
 });
}
function move(delta){
 const a=current();if(!a)return;
 if(route==='solutions'){
  const list=portal.indices(a,reviewFilter);jump(list[list.indexOf(reviewIndex)+delta]);
 }else jump(a.index+delta);
}
function answer(i){
 updateAttempt(a=>{
  if(a.mode==='practice'&&a.answers[a.index]!=null)return;
  if(i===null||Number.isInteger(i)&&i>=0&&i<4)a.answers[a.index]=i;
 });
 const feedback=document.querySelector('.review');
 if(feedback?.getBoundingClientRect&&feedback.getBoundingClientRect().bottom>window.innerHeight-80){
  feedback.scrollIntoView({block:'nearest',behavior:'instant'});
 }
}
function finish(){
 const a=current();if(!a||a.status!=='active'||a.paused||expireAndRender())return;
 if(a.sections&&a.sectionIndex<a.sections.length-1)return;
 flushTiming(false);a.status='completed';a.completed=Date.now();touchAttempt(a);
 persist();go('review/'+a.id);
}
function confirmFinish(){
 const a=current();if(!a||a.paused||a.status!=='active'||expireAndRender())return;
 hideSheet();
 openModal('Submit test?',`<div class="gap"><p>${esc(a.title)} · ${a.answers.filter(v=>v!=null).length} of ${a.questions.length} answered</p>
 ${portal.legend(a)}<p>All selected answers count, including marked ones. Unanswered questions score zero.</p><div class="actions">${btn('Go back','close')+btn('Submit test','finish','primary')}</div></div>`);
}
let installPrompt=null;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;});
document.addEventListener('click',async e=>{
 const target=e.target.closest('[data-action]');
 if(e.target.classList?.contains('modal-backdrop')&&!modal?.locked){closeModal();return;}
 if(document.body.classList.contains?.('sheet-open')&&!e.target.closest('.sheet')){hideSheet();return;}
 if(!target)return;
 const [action,...args]=target.dataset.action.split(':');
 try{
 switch(action){
 case 'retry-images':render();break;
 case 'toggle-bank':
  bankExpanded=!bankExpanded;
  document.querySelector('#bank-options').classList.toggle('expanded',bankExpanded);
  target.setAttribute('aria-expanded',String(bankExpanded));break;
 case 'reset-bank':resetBank();render();break;
 case 'theme':setPref('theme',dark()?'light':'dark');applyTheme();updateThemeButton();break;
 case 'go':go(args[0]);break;
 case 'workspace':workspace();break;
 case 'close':if(!modal?.locked)closeModal();break;
 case 'show-sheet':showSheet();break;
 case 'hide-sheet':hideSheet();break;
 case 'subject':{
  const other=[...model.counts.keys()].filter(s=>!portal.subjects.includes(s));
  ui.subject=['',...portal.subjects,...other][Number(args[0])];
  setPref('subject',ui.subject);changeCatalogue(ui.tab);break;
 }
 case 'tab':changeCatalogue(args[0]);break;
 case 'clear-year':ui.year='';changeCatalogue(ui.tab);break;
 case 'clear-search':{
  const input=document.querySelector('#find-test');input.value='';filterTests(input);input.focus();break;
 }
 case 'choose':selectTest(Number(args[0]));break;
 case 'toggle-completion':{
  const row=model?.list?.[Number(args[0])];if(!row)break;
  const key=row.key;if(completionBusy.has(key))break;
  completionBusy.add(key);
  const records=state.completedTests||[];
  const existing=records.find(item=>item.test_key===key);
  const nextDone=!existing;
  state.completedTests=nextDone
   ?[...records,{test_key:key,completed_at:new Date().toISOString()}]
   :records.filter(item=>item.test_key!==key);
  render();
  try{
   await cloud.setTestCompletion(key,nextDone);
   toast(nextDone?'Marked as completed. Synced to your account.':'Completion mark removed and synced.');
  }catch(err){
   state.completedTests=nextDone?records:records.filter(item=>item.test_key!==key);
   render();toast('Could not sync this change. '+(err.message||'Please retry.'));
  }finally{completionBusy.delete(key);}
  break;
 }
 case 'mode':ui.mode=args[0];refreshSetup();break;
 case 'minutes':setMinutes(ui.minutes+Number(args[0]));break;
 case 'begin':{
  if(!model?.size)break;
  const qs=ui.tab==='mixed'?portal.mix(model.pool,ui.count):model.selected.questions;
  hideSheet();
  start(qs,{title:model.selected.title,mode:ui.mode,minutes:ui.minutes,positive:ui.gain,negative:ui.loss});
  break;
 }
 case 'history-filter':if(['all','completed','pending'].includes(args[0])){historyFilter=args[0];historyPage=0;render();}break;
 case 'history-page':historyPage=Math.max(0,Number(args[0])||0);render();window.scrollTo(0,0);break;
 case 'page':listPage=Math.max(0,listPage+Number(args[0]));renderList();document.querySelector('#management-toolbar').scrollIntoView();break;
 case 'manage-select':for(const q of matching())managedSelection.add(q.id);renderList();break;
 case 'manage-clear':managedSelection.clear();renderList();break;
 case 'manage-edit':{
  if(!managedSelection.size)break;
  openModal('Edit selected labels',`<form id="manage-label-form" class="stack"><p class="muted">Update ${managedSelection.size} questions. Leave any field blank to keep its existing value.</p>
  <div class="form-grid">${[['exam','Exam'],['year','Year'],['tier','Tier / Paper'],['date','Date (YYYY-MM-DD)'],['shift','Shift'],['subject','Subject'],['chapter','Chapter']].map(([k,l])=>`<label class="field"><span>${l}</span><input name="${k}"></label>`).join('')}</div>
  <label class="check-line"><input type="checkbox" name="verified"> Mark labels verified</label><button class="btn primary">Save labels</button></form>`);break;
 }
 case 'manage-delete':
  if(managedSelection.size)openModal('Delete selected questions?',`<p>Delete ${managedSelection.size} questions from future tests? Existing results remain available.</p><div class="card-actions">${btn('Cancel','close')} ${btn('Delete questions','confirm-manage-delete','danger')}</div>`);break;
 case 'confirm-manage-delete':
  for(const q of state.questions)if(managedSelection.has(q.id)){q.deleted=true;q.updated_at=stamp();}
  managedSelection.clear();persist();closeModal();render();toast('Questions deleted.');break;
 case 'export-questions':download('testbank-questions.json',JSON.stringify(questions(),null,2),'application/json');break;
 case 'add':addModal();break;
 case 'build-full':fullBuilder();break;
 case 'group':{
  const g=groupQuestions(questions(),args[0])[Number(args[1])];if(g)configure(g.questions,g.parts.filter(Boolean).join(' · '),args[2]);break;}
 case 'notebook-tab':notebookTab=args[0];render();break;
 case 'notebook-practice':{
  const rows=revisionRows();
  configure(rows.map(r=>r.q),'Revision · '+notebookTab,'practice');break;
 }
 case 'bookmark':{
  const q=questions().find(x=>x.id===args[0]);if(!q){toast('This question is no longer in the bank.');break;}
  q.bookmarked=!q.bookmarked;q.updated_at=stamp();persist();render();toast(q.bookmarked?'Bookmarked.':'Bookmark removed.');break;
 }
 case 'retry':{
  const a=current();if(!a)break;
  const which=args[0],qs=a.questions.filter((q,i)=>which==='full'||(which==='missed'?a.answers[i]!==q.correct:which==='blank'?a.answers[i]==null:a.answers[i]!=null&&a.answers[i]!==q.correct));
  if(which==='missed')start(qs,{title:'Revision test',mode:'practice',positive:a.positive,negative:a.negative});
  else configure(qs,'Retry · '+a.title,which==='full'?a.mode:'practice');
  break;
 }
 case 'section-next':{
  hideSheet();openModal('Finish this section?',`<p>You cannot return to this section after continuing.</p><div class="card-actions">${btn('Cancel','close')} ${btn('Continue','confirm-section','primary')}</div>`);break;
 }
 case 'confirm-section':{
  const a=attempts().find(x=>x.id===activeId);if(!a)break;flushTiming();const previous=a.sectionIndex;advanceClock(a);
  if(a.sectionIndex!==previous&&a.status==='active'){persist();closeModal();render();break;}
  if(a.status==='completed'){persist();go('review/'+a.id);break;}if(nextSection(a)){persist();closeModal();render();}break;
 }
 case 'fullscreen':try{if(document.fullscreenElement)await document.exitFullscreen();else if(document.documentElement.requestFullscreen)await document.documentElement.requestFullscreen();else toast('Full screen is unavailable on this device.');}catch{toast('Full screen is unavailable on this device.');}break;
 case 'resume':resume(args[0]);break;
 case 'review':go('review/'+args[0]);break;
 case 'solutions':reviewFilter='All';reviewIndex=0;format=prefs().lang||'en';zoom=false;go('solutions/'+args[0]);break;
 case 'answer':answer(Number(args[0]));break;
 case 'clear-answer':answer(null);break;
 case 'prev':move(-1);break;
 case 'next':move(1);break;
 case 'jump':jump(Number(args[0]));break;
 case 'pause':pause();break;
 case 'submit':confirmFinish();break;
 case 'finish':finish();break;
 case 'zoom':zoom=!zoom;render();break;
 case 'mark':updateAttempt(a=>{a.marked[a.index]=!a.marked[a.index];});break;
 case 'mark-next':updateAttempt(a=>{a.marked[a.index]=true;const end=a.sections?.[a.sectionIndex]?.end??a.questions.length-1;a.index=Math.min(end,a.index+1);});break;
 case 'edit-q':addModal(questions().find(q=>q.id===args[0]));break;
 case 'delete-q':deleteItem('q',args[0]);break;
 case 'delete-a':deleteItem('a',args[0]);break;
 case 'confirm-delete':{
  const item=(args[0]==='q'?state.questions:state.attempts).find(x=>x.id===args[1]);if(item){item.deleted=true;if(args[0]==='a')touchAttempt(item);else item.updated_at=stamp();persist();}closeModal();render();toast('Deleted.');break;}
 case 'sync':
  if(!syncBusy&&await flush()){await refreshHistory();toast('History synced.');}break;
 case 'signout':
  pauseOthers();persist();
  if(!await flush()&&!confirm('Some changes have not synced. Sign out and retry syncing on this device later?'))break;
  sessionStorage.removeItem(pendingKey);await cloud.signOut();break;
 case 'install':if(installPrompt){await installPrompt.prompt();installPrompt=null;}else toast('Use your browser’s Install or Add to Home Screen menu.');break;
 }
 }catch(err){toast(err.message||'Something went wrong.');}
});
document.addEventListener('input',e=>{
 const t=e.target;
 if(t.id==='find-test'){filterTests(t);return;}
 if(t.id==='search'){managedSelection.clear();filters.search=t.value;listPage=0;renderList();}
});
document.addEventListener('change',async e=>{
 const t=e.target;
 if(t.id==='review-only'){managedSelection.clear();reviewOnly=t.checked;listPage=0;render();return;}
 if(t.dataset?.managePick){if(t.checked)managedSelection.add(t.dataset.managePick);else managedSelection.delete(t.dataset.managePick);managementToolbar();return;}
 if(t.id==='target-exam'){
  selectExam(t.value);closeModal();
  if(['assessment','review','solutions'].includes(route))go('tests');else render();
  return;
 }
 if(t.id==='pyq-year'){ui.year=t.value;changeCatalogue(ui.tab);return;}
 if(t.id==='mixed-count'){ui.count=Number(t.value);ui.minutes=Math.min(360,ui.count);model.size=ui.count;refreshSetup();return;}
 if(t.id==='minute'){setMinutes(t.value);return;}
 if(t.id==='gain'||t.id==='loss'){
  ui[t.id]=Number(t.value);
  setPref('rules',{...prefs().rules,[targetExam()]:[ui.gain,ui.loss]});
  refreshSetup();return;
 }
 if(t.id==='question-format'){format=t.value;zoom=false;render();return;}
 if(t.id==='review-filter'){reviewFilter=t.value;jump(portal.indices(current(),reviewFilter)[0]);return;}
 if(t.id==='full-exam'){
  const years=unique('year',questions().filter(q=>q.exam===t.value)).sort().reverse();
  const yearSelect=document.querySelector('#full-year');yearSelect.innerHTML=`<option value="">All years</option>${years.map(y=>`<option value="${esc(y)}">${esc(y)}</option>`).join('')}`;
  renderQuotas(t.value,'');return;
 }
 if(t.id==='full-year'){renderQuotas(document.querySelector('#full-exam').value,t.value);return;}
 if(t.name==='mode'&&t.form?.id==='test-form'){
  const timed=t.value==='exam', fields=t.form.querySelector('.exam-settings');
  fields.hidden=!timed;
  for(const input of fields.querySelectorAll('input,select'))input.disabled=!timed;
  t.form.elements.minutes.disabled=!timed||Number(t.form.elements.sectionMinutes.value)>0;
  return;
 }
 if(t.name==='sectionMinutes'&&t.form?.id==='test-form'){t.form.elements.minutes.disabled=Number(t.value)>0;return;}
 if(t.id==='preset'){
  const form=t.closest('form'), presets={cgl:[60,2,0.5,15],chsl:[60,2,0.5,15],gd:[60,2,0.25,15]};
  const v=presets[t.value];if(!v){form.elements.sectionMinutes.value=0;form.elements.minutes.disabled=false;return;}
  if(v){for(const [k,n] of Object.entries({minutes:v[0],positive:v[1],negative:v[2],sectionMinutes:v[3]}))form.elements[k].value=n;form.elements.mode.value='exam';form.elements.minutes.disabled=v[3]>0;}return;
 }
 if(['exam','year','subject','chapter'].includes(t.id)){managedSelection.clear();filters[t.id]=t.value;listPage=0;render();return;}
});
document.addEventListener('submit',async e=>{
const form=e.target;if(!['test-form','add-form','prefs-form','full-form','manage-label-form'].includes(form.id))return;
 e.preventDefault();const fd=new FormData(form);
 try{
 if(form.id==='manage-label-form'){
  const changes=Object.fromEntries([...fd].filter(([k,v])=>k!=='verified'&&String(v).trim()).map(([k,v])=>[k,String(v).trim()]));
  if(!Object.keys(changes).length&&!fd.has('verified'))throw Error('Enter a label or mark labels verified.');
  const updates=questions().filter(q=>managedSelection.has(q.id)).map(q=>({...q,...changes,...(fd.has('verified')?{classificationReview:false}:{}),updated_at:stamp()}));
  const others=new Set(allQuestions().filter(q=>!managedSelection.has(q.id)).map(signature));
  for(const q of updates){const key=signature(q);if(others.has(key))throw Error('These labels would create duplicate questions in a paper.');others.add(key);}
  const byId=new Map(updates.map(q=>[q.id,q]));state.questions=state.questions.map(q=>byId.get(q.id)||q);
  managedSelection.clear();persist();closeModal();render();toast('Question labels updated.');return;
 }
 if(form.id==='full-form'){
  const quotas=[...form.querySelectorAll('[data-subject]')].map(input=>({subject:input.dataset.subject,count:Number(input.value)}));
  const year=fd.get('year'),pool=questions().filter(q=>q.exam===fd.get('exam')&&(!year||questionYear(q)===year));
  const result=buildFullTest(pool,fd.get('exam'),quotas);
  if(result.error)throw Error(result.error);
  configure(result.questions,'Full test · '+fd.get('exam')+(year?' · '+year:''),'exam',{minutes:60});return;
 }
 if(form.id==='prefs-form'){setPref('goal',Number(fd.get('goal')));setPref('lang',fd.get('lang'));setPref('theme',fd.get('theme')||'dark');applyTheme();toast('Preferences saved.');return;}
 if(form.id==='test-form'){
  let qs=[...modal.questions];
  if(fd.has('shuffle'))for(let i=qs.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[qs[i],qs[j]]=[qs[j],qs[i]];}
  start(qs,{title:fd.get('title').trim(),mode:fd.get('mode'),minutes:Number(fd.get('minutes')),positive:Number(fd.get('positive')),negative:Number(fd.get('negative')),sectionMinutes:Number(fd.get('sectionMinutes'))});
 }else if(form.id==='add-form'){
  const editId=modal?.editId;
  const r=validateImport(JSON.stringify([Object.fromEntries(fd)]),'json',allQuestions().filter(q=>q.id!==editId));
  if(!r.valid.length)throw Error(r.errors[0]);
  const previous=state.questions;
  state.questions=editId?previous.map(q=>q.id===editId?{...q,...r.valid[0],hi:r.valid[0].hi,id:editId}:q):[...previous,r.valid[0]];
  if(!persist()){state.questions=previous;return;}
  if(!editId)resetBank();closeModal();go('management');toast('Question saved.');
 }
 }catch(err){toast(err.message||'Request failed.');}
});
document.addEventListener('fullscreenchange',()=>{
 if(route==='assessment'||route==='solutions')render();
});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'){if(modal){if(!modal.locked)closeModal();}else hideSheet();return;}
 const sheet=document.querySelector('.sheet');
 const panel=modal?overlay:sheet;
 if(panel&&e.key==='Tab'){
  const all=[...panel.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea,a[href]')].filter(x=>x.getClientRects().length);
  if(!all.length)return;
  if(e.shiftKey&&document.activeElement===all[0]){e.preventDefault();all.at(-1).focus();}
  else if(!e.shiftKey&&document.activeElement===all.at(-1)){e.preventDefault();all[0].focus();}
 }
 if(panel||e.target.matches('input,select,textarea')||e.ctrlKey||e.metaKey||e.altKey)return;
 if(!['assessment','solutions'].includes(route)||current()?.paused)return;
 if(/^[1-4]$/.test(e.key)&&route==='assessment')answer(Number(e.key)-1);
 if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();move(e.key==='ArrowLeft'?-1:1);}
});
function flushTiming(save=true){
 if(!timing)return;
 const t=timing;timing=null;
 const a=state.attempts.find(x=>x.id===t.id);
 if(!a)return;
 const delta=Math.max(0,Math.min(Date.now(),t.until||Infinity)-t.at);
 if(delta){a.times||=Array(a.questions.length).fill(0);a.times[t.index]=(a.times[t.index]||0)+delta;touchAttempt(a);if(save)persist();}
}
function beginTiming(){
 const a=route==='assessment'&&current();
 if(a&&a.status==='active'&&!a.paused&&!document.hidden&&!missing(a.questions)){timing={id:a.id,index:a.index,at:Date.now(),until:a.deadline};lastCheckpoint=Date.now();}
}
function expire(){
 const due=allAttempts().some(a=>a.status==='active'&&a.deadline&&Date.now()>=a.deadline);
 if(!due)return false;
 flushTiming();let changed=false;
 for(const a of allAttempts().filter(a=>a.status==='active'))if(advanceClock(a))changed=true;
 if(changed)persist();return changed;
}
function expireAndRender(){
 const a=route==='assessment'&&current(),section=a?.sectionIndex;
 if(!expire())return false;
 if(route==='assessment'&&a?.status==='completed'){go('review/'+a.id);return true;}
 if(route==='assessment'&&a?.sectionIndex!==section){closeModal();render();window.scrollTo(0,0);return true;}
 if(!modal&&(route==='tests'||route==='history'))render();
 beginTiming();return false;
}
function navigate(){
 closeModal();listPage=0;expire();
 if(location.hash==='#chapters')resetSelection('chapters');
 if(location.hash.startsWith('#pyqs'))resetSelection();
 render();window.scrollTo(0,0);if(route==='history')refreshHistory().catch(()=>toast('Unable to refresh history.'));
}
window.addEventListener('online',()=>refreshHistory().catch(()=>toast('Unable to refresh history.')));
setInterval(()=>{if(!saved)void flush();},30000);
window.addEventListener('hashchange',navigate);
setInterval(()=>{
 if(expireAndRender())return;
 if(timing&&Date.now()-lastCheckpoint>=15000){flushTiming();beginTiming();}
 if(route!=='assessment')return;
 const a=current(),t=document.querySelector('#clock');
 if(a&&!a.paused&&t){
  const remaining=a.deadline-Date.now();
  t.textContent=portal.fmt(a.deadline?remaining+999:portal.elapsed(a)+(timing?Date.now()-timing.at:0));
  t.classList.toggle('bad',!!a.deadline&&remaining<60000);
 }
},500);
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){flushTiming();return;}
 if(!expireAndRender())beginTiming();
});
window.addEventListener('pagehide',()=>flushTiming());
readRules();applyTheme();
if(typeof matchMedia==='function'){
 matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change',()=>{applyTheme();updateThemeButton();});
 matchMedia('(min-width:761px) and (min-height:501px), (min-width:1025px)').addEventListener?.('change',hideSheet);
}
persist();navigate();
}
if('serviceWorker' in navigator && location.protocol!=='file:')window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(console.warn));
