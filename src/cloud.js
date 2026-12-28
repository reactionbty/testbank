import {config} from './config.js';
const key='testbank.private.session';
let refreshing,locked=false;
function session(){try{return JSON.parse(sessionStorage.getItem(key));}catch{return null;}}
export function currentUser(){return session()?.user;}
function lock(){
 locked=true;
 sessionStorage.removeItem(key);
 document.querySelector('#app').replaceChildren();
 document.querySelector('#overlay').replaceChildren();
 location.replace(location.pathname);
}
async function request(path,{method='GET',body,token,headers={}}={}){
 const res=await fetch(config.supabaseUrl+path,{method,cache:'no-store',signal:AbortSignal.timeout(20000),
  headers:{apikey:config.publishableKey,...(token?{Authorization:'Bearer '+token}:{}),
   ...(body?{'Content-Type':'application/json'}:{}),...headers},
  ...(body?{body:JSON.stringify(body)}:{})});
 if(!res.ok){
  if((token&&[401,403].includes(res.status))||(path.includes('refresh_token')&&[400,401].includes(res.status)))lock();
  throw Error(res.status===429?'Too many requests. Please wait and try again.':
   path.includes('grant_type=password')?'Check your email and password.':'Could not sync. Check your connection and retry.');
 }
 const raw=await res.text();
 return raw?JSON.parse(raw):null;
}
function record(data){
 if(locked||!data.access_token||!data.user?.id)throw Error('Please sign in again.');
 const {id,email}=data.user;
 sessionStorage.setItem(key,JSON.stringify({user:{id,email},access:data.access_token,refresh:data.refresh_token,expires:Date.now()+data.expires_in*1000}));
}
export async function signIn(email,password){
 const data=await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}});
 record(data);
}
async function access(){
 const s=session();
 if(!s||locked)throw Error('Sign in again.');
 if(s.expires>Date.now()+60000)return s.access;
 refreshing??=request('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:s.refresh}})
  .then(record).finally(()=>{refreshing=null;});
 await refreshing;
 return session().access;
}
export async function signOut(){
 const token=session()?.access;
 document.querySelector('#app').replaceChildren();
 document.querySelector('#overlay').replaceChildren();
 sessionStorage.removeItem(key);
 locked=true;
 try{if(token)await request('/auth/v1/logout?scope=local',{method:'POST',token});}catch{}
 finally{lock();}
}
export async function authorize(){
 if(await request('/rest/v1/rpc/tb_is_owner',{method:'POST',body:{},token:await access()})!==true){
  sessionStorage.removeItem(key);
  throw Error('This account cannot open this workspace.');
 }
}
async function rpc(name,body={}){
 return request('/rest/v1/rpc/'+name,{method:'POST',body,token:await access()});
}

// Only the current signed-in tab holds these rows. Never persist diagram placeholders.
export async function loadDiagrams(rows){
 const pending=new Map(rows.filter(q=>q.diagramsPending).map(q=>[q.id,q]));
 const ids=[...pending.keys()];
 for(let i=0;i<ids.length;i+=64){
  const batch=ids.slice(i,i+64);
  const images=await rpc('tb_question_diagrams',{ids:batch});
  for(const id of batch){
   const parts=images?.[id];
   if(!Array.isArray(parts)||parts.length!==5||!parts.some(Boolean))
    throw Error('Diagram unavailable. Refresh the workspace and retry.');
   const q=pending.get(id);
   q.paperImages=parts;
   delete q.diagramsPending;
  }
 }
}

export async function read(table){
 if(table==='tb_questions'){
  const catalog=await rpc('tb_question_catalog');
  return catalog.map(([id,updated_at,images,data])=>({
   ...data,id,updated_at,...(images?{diagramsPending:true}:{})
  }));
 }
 const rows=[];
 const limit=50;
 for(let offset=0;;offset+=limit){
  const page=await request('/rest/v1/'+table+'?select=id,data,updated_at&order=id.asc&limit='+limit+'&offset='+offset,{token:await access()});
  rows.push(...page.map(r=>({...r.data,id:r.id,updated_at:r.updated_at})));
  if(page.length<limit)return rows;
 }
}
export async function readTestCompletions(){
 const rows=await request('/rest/v1/tb_test_completions?select=test_key,completed_at&order=completed_at.desc',{token:await access()});
 return rows||[];
}
export async function setTestCompletion(testKey,completed){
 const token=await access(),userId=currentUser().id;
 if(completed){
  await request('/rest/v1/tb_test_completions?on_conflict=user_id,test_key',{
   token,method:'POST',body:{user_id:userId,test_key:testKey,completed_at:new Date().toISOString()},
   headers:{Prefer:'resolution=merge-duplicates,return=minimal'}
  });
 }else{
  await request('/rest/v1/tb_test_completions?user_id=eq.'+encodeURIComponent(userId)+'&test_key=eq.'+encodeURIComponent(testKey),{
   token,method:'DELETE',headers:{Prefer:'return=minimal'}
  });
 }
}
export async function write(table,items){
 const token=await access();
 if(table==='tb_questions'&&items.some(q=>q.diagramsPending))
  throw Error('Load diagrams before saving questions.');
 const body=items.map(item=>{
  const data=table==='tb_attempts'&&item.questions?{...item,questions:item.questions.map(q=>{
   if(!q.paperImages&&!q.diagramsPending)return q;
   const {paperImages,diagramsPending,...snapshot}=q;
   return {...snapshot,paperRef:true};
  })}:item;
  return {id:data.id,user_id:currentUser().id,data,updated_at:data.updated_at};
 });
 await request('/rest/v1/'+table+'?on_conflict=user_id,id',{token,method:'POST',body,headers:{Prefer:'resolution=merge-duplicates,return=minimal'}});
}
