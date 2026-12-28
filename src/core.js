import {classifyQuestion} from './classify.js';
export const uid = () => crypto.randomUUID();
export const stamp = () => new Date().toISOString();
export const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const normalizeText=v=>String(v??'').trim().toLowerCase().replace(/\s+/g,' ');
export const signature=q=>JSON.stringify([q.exam,q.year,q.tier,q.date,q.shift,q.prompt].map(normalizeText).concat([Array.isArray(q.options)?q.options.map(normalizeText).sort():[]]));

export function parseCSV(text) {
  text = text.replace(/^\uFEFF/,'');
  const rows=[]; let row=[], field='', quoted=false, closed=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){
      if(c==='"' && text[i+1]==='"'){field+='"'; i++;}
      else if(c==='"'){quoted=false; closed=true;}
      else field+=c;
    } else if(c==='"' && field==='' && !closed) quoted=true;
    else if(c===','){row.push(field); field=''; closed=false;}
    else if(c==='\n' || c==='\r'){
      if(c==='\r' && text[i+1]==='\n') i++;
      row.push(field); if(row.some(x=>x.trim())) rows.push(row);
      row=[];field='';closed=false;
    } else {
      if(closed && c.trim()) throw Error('Unexpected text after a quoted CSV field.');
      if(!closed) field+=c;
    }
  }
  if(quoted) throw Error('An opening CSV quote is missing its closing quote.');
  row.push(field); if(row.some(x=>x.trim())) rows.push(row);
  if(!rows.length) return [];
  const headers=rows.shift().map(s=>s.trim().toLowerCase().replace(/[ -]/g,'_'));
  if(new Set(headers).size!==headers.length) throw Error('CSV headers must be unique.');
  return rows.map((r,i)=>{
    if(r.length>headers.length) throw Error('Too many columns in CSV row '+(i+2)+'. Quote fields containing commas.');
    return Object.fromEntries(headers.map((h,j)=>[h,r[j]??'']));
  });
}

export function validateImport(text, format, existing=[], {keepRepeats=false,onValid}={}) {
  let rows;
  try {
    rows=format==='json' ? JSON.parse(text) : parseCSV(text);
    if(!Array.isArray(rows)) throw Error('JSON must be an array of question objects.');
    if(rows.length>2000) throw Error('Import at most 2,000 questions at a time.');
  } catch(e){return {valid:[],errors:[e.message]};}
  const valid=[],errors=[],seen=new Set(existing.map(signature));
  rows.forEach((r,i)=>{
    if(!r || typeof r!=='object' || Array.isArray(r)){errors.push('Row '+(i+1)+': expected an object.');return;}
    const clean=v=>String(v??'').trim();
    const options=Array.isArray(r.options)?r.options.map(clean):['option_a','option_b','option_c','option_d'].map(k=>clean(r[k]));
    const raw=clean(r.correct).toUpperCase();
    const correct=/^[A-D]$/.test(raw)?'ABCD'.indexOf(raw):/^[1-4]$/.test(raw)?Number(raw)-1:typeof r.correct==='number' && r.correct>=0 && r.correct<=3 && Number.isInteger(r.correct)?r.correct:-1;
    // JSON numbers use zero-based indexes, CSV numbers use 1–4.
    const answer=format==='json' && typeof r.correct==='number' && Number.isInteger(r.correct)?r.correct:correct;
    const hiOptions=Array.isArray(r.hi?.options)?r.hi.options.map(clean):['option_a_hi','option_b_hi','option_c_hi','option_d_hi'].map(k=>clean(r[k]));
    const hiPrompt=clean(r.hi?.prompt??r.prompt_hi), hiExplanation=clean(r.hi?.explanation??r.explanation_hi);
    const difficulty=clean(r.difficulty).toLowerCase();
    if((hiPrompt||hiOptions.some(Boolean))&&(!hiPrompt||hiOptions.length!==4||hiOptions.some(x=>!x))){
      errors.push('Row '+(i+1)+': Hindi requires a prompt and four options.');return;
    }
    const prompt=clean(r.prompt??r.question);
    const labels=classifyQuestion(prompt,clean(r.subject),clean(r.chapter));
    const q={exam:clean(r.exam),year:clean(r.year),tier:clean(r.tier??r.paper),date:clean(r.date),shift:clean(r.shift),...labels,prompt,options,correct:answer,explanation:clean(r.explanation),difficulty:['easy','medium','hard'].includes(difficulty)?difficulty:'',
      ...(hiPrompt?{hi:{prompt:hiPrompt,options:hiOptions,explanation:hiExplanation}}:{})};
    if(!q.exam||!q.prompt||options.length!==4||options.some(x=>!x)||new Set(options.map(x=>x.toLowerCase())).size!==4||answer<0||answer>3){
      errors.push('Row '+(i+1)+': exam, question, four distinct options and a valid answer are required.');return;
    }
    if(JSON.stringify(q).length>12000){errors.push('Row '+(i+1)+': question is too long.');return;}
    const key=signature(q);
    if(!keepRepeats&&seen.has(key)){errors.push('Row '+(i+1)+': duplicate question.');return;}
    seen.add(key); const row={...q,id:uid(),updated_at:stamp()};
    onValid?.(row,i); valid.push(row);
  });
  return {valid,errors};
}

export function groupQuestions(questions, kind) {
  const groups=new Map();
  for(const q of questions){
    const parts=kind==='shift'?[q.exam,q.year,q.shift]:[q.exam,q.subject,q.chapter];
    const key=JSON.stringify(parts);
    if(!groups.has(key)) groups.set(key,{key,parts,questions:[]});
    groups.get(key).questions.push(q);
  }
  return [...groups.values()].sort((a,b)=>a.parts.join().localeCompare(b.parts.join()));
}
export function scoreAttempt(attempt) {
  let correct=0,wrong=0,blank=0;
  attempt.questions.forEach((q,i)=>{
    const a=attempt.answers[i];
    if(a===null || a===undefined) blank++;
    else if(a===q.correct) correct++;
    else wrong++;
  });
  return {correct,wrong,blank,score:Math.round((correct*attempt.positive-wrong*attempt.negative)*100)/100};
}
function shuffleQuestionOptions(question, random=Math.random) {
  const count=Array.isArray(question.options)?question.options.length:0;
  const snapshot=structuredClone(question);
  if(count<2)return snapshot;
  const order=Array.from({length:count},(_,i)=>i);
  for(let i=count-1;i>0;i--){
    const value=Number(random());
    const j=Math.max(0,Math.min(i,Math.floor((Number.isFinite(value)?value:0)*(i+1))));
    [order[i],order[j]]=[order[j],order[i]];
  }
  const previous=Array.isArray(question.optionOrder)&&question.optionOrder.length===count&&
    question.optionOrder.every(index=>Number.isInteger(index)&&index>=0&&index<count)&&
    new Set(question.optionOrder).size===count
      ?question.optionOrder:Array.from({length:count},(_,i)=>i);
  snapshot.options=order.map(index=>question.options[index]);
  if(Number.isInteger(question.correct)&&question.correct>=0&&question.correct<count){
    snapshot.correct=order.indexOf(question.correct);
  }
  if(Array.isArray(question.hi?.options)&&question.hi.options.length===count){
    snapshot.hi={...snapshot.hi,options:order.map(index=>question.hi.options[index])};
  }
  // Map the displayed options back to the original paper-image positions.
  snapshot.optionOrder=order.map(index=>previous[index]);
  return snapshot;
}

export function makeAttempt(questions, settings, random=Math.random) {
  if(!questions.length) throw Error('Choose at least one question.');
  const now=Date.now();
  let ordered=[...questions],sections=null;
  if(settings.sectionMinutes>0 && settings.mode==='exam'){
    const groups=new Map();
    for(const q of ordered){const key=q.subject||'Section';if(!groups.has(key))groups.set(key,[]);groups.get(key).push(q);}
    ordered=[];sections=[];
    for(const [name,items] of groups){
      const start=ordered.length;ordered.push(...items);
      sections.push({name,start,end:ordered.length-1,minutes:settings.sectionMinutes});
    }
  }
  return {id:uid(),title:settings.title,mode:settings.mode,positive:settings.positive,negative:settings.negative,
    questions:ordered.map(q=>shuffleQuestionOptions(q,random)),answers:Array(ordered.length).fill(null),marked:Array(ordered.length).fill(false),
    times:Array(ordered.length).fill(0),...(sections?{sections,sectionIndex:0}:{}),
    index:0,started:now,deadline:settings.mode==='exam'?now+(sections?settings.sectionMinutes:settings.minutes)*60000:null,status:'active',updated_at:stamp()};
}

export function demoQuestions() {
  const rows=[
    ['Quantitative Aptitude','Percentage','What is 25% of 240?',['40','50','60','80'],2,'Multiply 240 by 0.25.'],
    ['Quantitative Aptitude','Percentage','A price rises from 80 to 100. What is the percentage increase?',['20%','25%','30%','40%'],1,'The increase is 20 out of 80.'],
    ['Quantitative Aptitude','Ratio','Two quantities are in the ratio 3:5 and total 64. What is the smaller quantity?',['16','24','32','40'],1,'Divide 64 into eight equal parts.'],
    ['Reasoning',' Analogy','Bird is to nest as bee is to _____.',['Den','Hive','Web','Burrow'],1,'A bee lives in a hive.'],
    ['Reasoning','Number Series','Find the next number: 3, 6, 12, 24, _____.',['36','42','48','52'],2,'Each term is doubled.'],
    ['English','Grammar','Choose the correct sentence.',['She go daily.','She goes daily.','She going daily.','She gone daily.'],1,'A third-person singular subject takes goes.'],
    ['English','Vocabulary','Choose the synonym of “brief”.',['Long','Short','Late','Wide'],1,'Brief means short.'],
    ['General Awareness','Polity','Which institution is the lower house of India’s Parliament?',['Rajya Sabha','Lok Sabha','Supreme Court','NITI Aayog'],1,'Lok Sabha is the House of the People.']
  ];
  return rows.map(([subject,chapter,prompt,options,correct,explanation],i)=>({
    id:'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),exam:'Demo',year:'',shift:'Sample',
    subject,chapter:chapter.trim(),prompt,options,correct,explanation,updated_at:'2026-01-01T00:00:00.000Z',demo:true
  }));
}
