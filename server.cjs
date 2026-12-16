'use strict';
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {pipeline}=require('node:stream');
const STUDY='financial-adventure-5sec-v1';
const PUBLIC=new Set(['index.html','admin.html','styles.css','participant.css','app.js','admin.js','shared.js','config.js']);
const MIME={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mp4':'video/mp4','.png':'image/png','.svg':'image/svg+xml','.ttf':'font/ttf'};

function validateResponse(input){
  const invalid=()=>{throw Object.assign(new Error('Invalid response'),{status:400});};
  if(!input || input.study_id!==STUDY || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.id))invalid();
  const answers={};
  for(const field of ['about','remembered','action','audience']){
    const text=input.answers?.[field];if(typeof text!=='string'||!text.trim()||text.length>1500)invalid();answers[field]=text.trim();
  }
  for(const field of ['interest','clarity']){const rating=input.answers?.[field];if(!Number.isInteger(rating)||rating<1||rating>5)invalid();answers[field]=rating;}
  const start=Date.parse(input.started_at), end=Date.parse(input.completed_at);
  if(!Number.isFinite(start)||!Number.isFinite(end)||end-start<5000||end-start>604800000||end>Date.now()+300000)invalid();
  const m=input.metrics;if(!m||m.videoCompleted!==true||!Number.isInteger(m.videoAttempts)||m.videoAttempts<1||m.videoAttempts>100||!Number.isInteger(m.interruptions)||m.interruptions<0||m.interruptions>100)invalid();
  const metrics={videoCompleted:true,videoAttempts:m.videoAttempts,interruptions:m.interruptions,totalSeconds:Math.round((end-start)/1000),answerSeconds:{}};
  for(const k of Object.keys(answers)){const seconds=m.answerSeconds?.[k];if(Number.isFinite(seconds)&&seconds>=0&&seconds<=604800)metrics.answerSeconds[k]=seconds;}
  if(Number.isFinite(m.videoDuration)&&m.videoDuration>=4.8&&m.videoDuration<=5.2)metrics.videoDuration=m.videoDuration;
  if(Number.isInteger(m.viewport?.width)&&Number.isInteger(m.viewport?.height))metrics.viewport={width:Math.max(1,Math.min(m.viewport.width,20000)),height:Math.max(1,Math.min(m.viewport.height,20000))};
  metrics.reducedMotion=Boolean(m.reducedMotion);
  return {id:input.id,study_id:STUDY,started_at:new Date(start).toISOString(),completed_at:new Date(end).toISOString(),answers,metrics};
}
async function openDatabase({databaseUrl,sqliteFile,production}){
  const schema=fs.readFileSync(path.join(__dirname,'backend/schema.sql'),'utf8');
  if(databaseUrl){
    const {Pool}=require('pg');
    const pool=new Pool({connectionString:databaseUrl,max:5,connectionTimeoutMillis:10000,idleTimeoutMillis:30000});
    pool.on('error',()=>console.error('Database connection interrupted'));
    try {await pool.query(schema);}catch(e){await pool.end();throw e;}
    return {kind:'postgres',async query(text,values=[]){return (await pool.query(text,values)).rows;},close:()=>pool.end()};
  }
  if(production)throw Error('DATABASE_URL is required in production. Attach Render Postgres.');
  const {DatabaseSync}=require('node:sqlite');
  if(sqliteFile!==':memory:')fs.mkdirSync(path.dirname(sqliteFile),{recursive:true});
  const db=new DatabaseSync(sqliteFile);db.exec(schema.replaceAll('jsonb','text'));
  return {kind:'sqlite',async query(text,values=[]){const stmt=db.prepare(text.replace(/\$\d+/g,'?'));if(/^\s*select/i.test(text)){return stmt.all(...values).map(row=>{if(row.answers)row.answers=JSON.parse(row.answers);if(row.metrics)row.metrics=JSON.parse(row.metrics);return row;});}stmt.run(...values);return [];},async close(){db.close();}};
}
async function createResearchServer(options={}){
  const production=options.production??process.env.NODE_ENV==='production';
  const password=options.adminPassword??process.env.ADMIN_PASSWORD;
  const secret=options.sessionSecret??process.env.SESSION_SECRET;
  if(!password || password.length<12 || !secret || secret.length<32)throw Error('Set ADMIN_PASSWORD (12+ characters) and SESSION_SECRET (32+ characters).');
  const salt=crypto.randomBytes(16),passwordHash=crypto.scryptSync(password,salt,32);
  const db=await openDatabase({databaseUrl:options.databaseUrl??process.env.DATABASE_URL,sqliteFile:options.sqliteFile??path.join(__dirname,'.data/responses.sqlite'),production});
  const buckets=new Map();let lastSweep=0;
  function limited(req,group,max,windowMs){
    const now=Date.now();if(now-lastSweep>60000){for(const [k,v]of buckets)if(v.until<now)buckets.delete(k);lastSweep=now;}
    // Render appends its trusted forwarding hop. No IP addresses go into the response table.
    const ip=production?String(req.headers['x-forwarded-for']||req.socket.remoteAddress).split(',').at(-1).trim():req.socket.remoteAddress;
    const key=group+':'+ip;let b=buckets.get(key);if(!b||b.until<now){b={count:0,until:now+windowMs};buckets.set(key,b);}return ++b.count>max;
  }
  function sign(value){return crypto.createHmac('sha256',secret).update(value).digest('base64url');}
  function loggedIn(req){
    const value=String(req.headers.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith('research_session='))?.slice(17);
    if(!value)return false;const [payload,signature]=value.split('.');if(!payload||!signature)return false;
    const expected=Buffer.from(sign(payload)),actual=Buffer.from(signature);if(actual.length!==expected.length||!crypto.timingSafeEqual(actual,expected))return false;
    try{return JSON.parse(Buffer.from(payload,'base64url')).exp>Date.now();}catch{return false;}
  }
  function json(res,status,data,headers={}){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...headers});res.end(JSON.stringify(data));}
  async function body(req){
    if(!String(req.headers['content-type']||'').startsWith('application/json'))throw Object.assign(Error('JSON required'),{status:415});
    const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>24000)throw Object.assign(Error('Too large'),{status:413});chunks.push(chunk);}try{return JSON.parse(Buffer.concat(chunks).toString());}catch{throw Object.assign(Error('Invalid JSON'),{status:400});}
  }
  const server=http.createServer(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','same-origin');res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self'; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    try{
      const url=new URL(req.url,'http://localhost');const route=url.pathname;
      if(route.startsWith('/api/')){
        if(req.method==='POST'&&req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)return json(res,403,{error:'Origin rejected'});
        if(route==='/api/health'&&req.method==='GET'){await db.query('select 1');return json(res,200,{ok:true});}
        if(route==='/api/responses'&&req.method==='POST'){
          if(limited(req,'submit',120,3600000))return json(res,429,{error:'Попробуйте позднее'});
          const record=validateResponse(await body(req));
          await db.query('insert into research_responses (id,study_id,started_at,completed_at,answers,metrics) values ($1,$2,$3,$4,$5,$6) on conflict(id) do nothing',[record.id,record.study_id,record.started_at,record.completed_at,JSON.stringify(record.answers),JSON.stringify(record.metrics)]);
          return json(res,200,{ok:true,id:record.id});
        }
        if(route==='/api/admin/login'&&req.method==='POST'){
          if(limited(req,'login',10,900000))return json(res,429,{error:'Слишком много попыток. Попробуйте через 15 минут.'});
          const input=await body(req);if(typeof input.password!=='string'||input.password.length>512)return json(res,401,{error:'Неверный пароль'});
          const hash=crypto.scryptSync(input.password,salt,32);if(!crypto.timingSafeEqual(hash,passwordHash))return json(res,401,{error:'Неверный пароль'});
          const payload=Buffer.from(JSON.stringify({exp:Date.now()+8*3600000,nonce:crypto.randomBytes(16).toString('hex')})).toString('base64url');
          return json(res,200,{ok:true},{'Set-Cookie':`research_session=${payload}.${sign(payload)}; HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=28800${production?'; Secure':''}`});
        }
        if(route==='/api/admin/logout'&&req.method==='POST')return json(res,200,{ok:true},{'Set-Cookie':`research_session=; HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=0${production?'; Secure':''}`});
        if(route==='/api/admin/responses'&&req.method==='GET'){
          if(!loggedIn(req))return json(res,401,{error:'Необходим вход'});
          const offset=Number(url.searchParams.get('offset')||0);if(!Number.isSafeInteger(offset)||offset<0)return json(res,400,{error:'Invalid offset'});
          const rows=await db.query('select * from research_responses where study_id=$1 order by received_at desc,id desc limit 1000 offset $2',[STUDY,offset]);return json(res,200,rows);
        }
        return json(res,404,{error:'Not found'});
      }
      if(!['GET','HEAD'].includes(req.method))return json(res,405,{error:'Method not allowed'});
      const relative=decodeURIComponent(route==='/'?'/index.html':route).slice(1);
      if(!PUBLIC.has(relative)&&!/^assets\/[a-zA-Z0-9_-]+\.(png|svg|ttf|mp4)$/.test(relative))return json(res,404,{error:'Not found'});
      const file=path.join(__dirname,relative),stat=await fs.promises.stat(file).catch(()=>null);if(!stat?.isFile())return json(res,404,{error:'Not found'});
      const headers={'Content-Type':MIME[path.extname(file)]||'application/octet-stream','Cache-Control':relative.startsWith('assets/')?'public, max-age=3600':'no-cache','Accept-Ranges':'bytes'};
      let start=0,end=stat.size-1,status=200;
      if(req.headers.range){const match=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range);if(!match)return json(res,416,{error:'Invalid range'});start=Number(match[1]);end=match[2]?Math.min(Number(match[2]),end):end;if(start>end)return json(res,416,{error:'Invalid range'});status=206;headers['Content-Range']=`bytes ${start}-${end}/${stat.size}`;}
      res.writeHead(status,{...headers,'Content-Length':end-start+1});if(req.method==='HEAD')return res.end();pipeline(fs.createReadStream(file,{start,end}),res,()=>{});
    }catch(error){if(!res.headersSent)json(res,error.status||503,{error:error.status?'Некорректный запрос':'Сервис временно недоступен. Повторите отправку.'});else res.destroy();}
  });
  return {server,db,async close(){await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));await db.close();}};
}
if(require.main===module){
  (async()=>{
    if(process.env.NODE_ENV!=='production'){
      if(!process.env.ADMIN_PASSWORD){process.env.ADMIN_PASSWORD=crypto.randomBytes(18).toString('base64url');console.log('Local admin password: '+process.env.ADMIN_PASSWORD);}
      if(!process.env.SESSION_SECRET)process.env.SESSION_SECRET=crypto.randomBytes(32).toString('hex');
    }
    const app=await createResearchServer();app.server.listen(Number(process.env.PORT)||8080,'0.0.0.0',()=>console.log('Research server ready on port '+app.server.address().port+' ('+app.db.kind+')'));
    for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>app.close().then(()=>process.exit(0),()=>process.exit(1)));
  })().catch(()=>{console.error('Cannot start: check DATABASE_URL, ADMIN_PASSWORD and SESSION_SECRET.');process.exitCode=1;});
}
module.exports={createResearchServer,validateResponse};
