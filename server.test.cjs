const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {createResearchServer}=require('./server.cjs');
function sample(){return {id:randomUUID(),study_id:'financial-adventure-5sec-v1',started_at:new Date(Date.now()-12000).toISOString(),completed_at:new Date().toISOString(),answers:{about:'Игра',remembered:'<script>alert(1)</script>',action:'Строить',audience:'Детям',interest:5,clarity:4},metrics:{videoCompleted:true,videoAttempts:1,interruptions:0,totalSeconds:12,videoDuration:5,answerSeconds:{about:2}}};}
test('database persistence, validation, private admin API, sessions and static/media routes',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'adventure-research-'));
 const options={sqliteFile:path.join(dir,'responses.sqlite'),adminPassword:'test-password-only-123',sessionSecret:'test-session-secret-longer-than-thirty-two-characters',production:false};
 let app;
 try{
  app=await createResearchServer(options);await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
  let base='http://127.0.0.1:'+app.server.address().port;
  const post=(route,body,extra={})=>fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json',...extra},body:JSON.stringify(body)});
  assert.equal((await fetch(base+'/api/health')).status,200);
  assert.equal((await fetch(base+'/api/admin/responses')).status,401);
  assert.equal((await fetch(base+'/server.cjs')).status,404);
  assert.equal((await fetch(base+'/backend/schema.sql')).status,404);
  assert.equal((await fetch(base+'/.env')).status,404);
  const range=await fetch(base+'/assets/adventure-5sec.mp4',{headers:{Range:'bytes=0-99'}});assert.equal(range.status,206);assert.equal((await range.arrayBuffer()).byteLength,100);
  assert.equal((await post('/api/responses',{})).status,400);
  const bad=sample();bad.answers.interest=9;assert.equal((await post('/api/responses',bad)).status,400);
  const unseen=sample();unseen.metrics.videoCompleted=false;assert.equal((await post('/api/responses',unseen)).status,400);
  assert.equal((await post('/api/responses',sample(),{Origin:'https://outside.test'})).status,403);
  const valid=sample();assert.equal((await post('/api/responses',valid)).status,200);assert.equal((await post('/api/responses',valid)).status,200);
  assert.equal((await post('/api/admin/login',{password:'wrong'})).status,401);
  const login=await post('/api/admin/login',{password:options.adminPassword});assert.equal(login.status,200);
  const cookie=login.headers.get('set-cookie').split(';')[0];assert.match(login.headers.get('set-cookie'),/HttpOnly/);
  const results=await fetch(base+'/api/admin/responses',{headers:{Cookie:cookie}});const rows=await results.json();assert.equal(rows.length,1);assert.equal(rows[0].answers.interest,5);assert.equal(rows[0].id,valid.id);
  assert.equal((await fetch(base+'/api/admin/responses',{headers:{Cookie:cookie+'forged'}})).status,401);
  await app.close();app=null;
  app=await createResearchServer(options);await new Promise(r=>app.server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+app.server.address().port;
  assert.equal((await app.db.query('select * from research_responses')).length,1);
  assert.equal((await fetch(base+'/api/admin/responses',{headers:{Cookie:cookie}})).status,200);
 }finally{if(app)await app.close();fs.rmSync(dir,{recursive:true,force:true});}
});
test('production refuses filesystem storage when DATABASE_URL is missing',async()=>{
 await assert.rejects(createResearchServer({production:true,databaseUrl:'',adminPassword:'test-password-only-123',sessionSecret:'test-session-secret-longer-than-thirty-two-characters'}),/DATABASE_URL/);
});
