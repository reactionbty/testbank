import assert from 'node:assert/strict';
export function database(db,allowed=true){
 const storage=new Map();
 globalThis.sessionStorage={getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
 sessionStorage.setItem('testbank.private.session',JSON.stringify({access:'test',user:{id:'owner'},expires:Date.now()+100000}));
 globalThis.fetch=async(url,init)=>{
  assert.equal(init.headers.Authorization,'Bearer test');
  const {pathname,searchParams}=new URL(url);
  if(pathname.endsWith('rpc/tb_is_owner'))return Response.json(allowed);
  assert.ok(allowed);
  if(pathname.endsWith('rpc/tb_question_catalog'))return Response.json(db.questions.map(q=>{
   const {id,updated_at,paperImages,...data}=q;
   return [id,updated_at||'2026-01-01',!!paperImages,data];
  }));
  if(pathname.endsWith('rpc/tb_question_diagrams')){
   const {ids}=JSON.parse(init.body);
   return Response.json(Object.fromEntries(db.questions.filter(q=>ids.includes(q.id)).map(q=>[q.id,q.paperImages])));
  }
  if(pathname.endsWith('/tb_test_completions')){
   db.completedTests??=[];
   if(init.method==='POST'){
    const row=JSON.parse(init.body);
    const i=db.completedTests.findIndex(x=>x.user_id===row.user_id&&x.test_key===row.test_key);
    db.completedTests[i<0?db.completedTests.length:i]=row;
    return new Response(null,{status:204});
   }
   if(init.method==='DELETE'){
    const key=searchParams.get('test_key')?.replace(/^eq\\./,'');
    db.completedTests=db.completedTests.filter(x=>x.test_key!==key);
    return new Response(null,{status:204});
   }
   return Response.json(db.completedTests);
  }
  const rows=db[pathname.split('tb_')[1]];
  if(init.method==='POST'){
   for(const {user_id,id,data} of JSON.parse(init.body)){
    assert.equal(user_id,'owner');
    const i=rows.findIndex(x=>x.id===id);
    rows[i<0?rows.length:i]=data;
   }
   return new Response(null,{status:204});
  }
  const offset=Number(searchParams.get('offset')),limit=Number(searchParams.get('limit'));
  return Response.json(rows.slice(offset,offset+limit).map(data=>({data,id:data.id,updated_at:data.updated_at||'2026-01-01'})));
 };
 return db;
}
