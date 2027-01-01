const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { randomBytes } = require('crypto');
const fs = require('fs/promises');
const path = require('path');

test('local scan, private video range, manual approval and refreshed status', async t => {
  process.env.NODE_ENV='test';
  process.env.JWT_SECRET=randomBytes(32).toString('hex');
  const { User } = require('../src/models/User');
  const { initializeLiveness } = require('../src/services/liveness');
  const { generateTokens } = require('../src/utils/jwt');
  const router = require('../src/routes/authRoutes').default;
  const id='123456789012345678901234';
  const user={_id:id, username:'test', verificationStatus:'unverified',save:async()=>{}};
  t.mock.method(User,'findOneAndUpdate',(_query,op)=>({select:()=>Object.assign(user,op.$set)}));
  t.mock.method(User,'findById',()=>Object.assign(user,{select:()=>user}));
  const map = new Map();
  initializeLiveness({
    set:async(k,v)=>{map.set(k,v);return 'OK'},
    getDel:async k=>{const data=JSON.parse(map.get(k));map.delete(k);return JSON.stringify({...data,started:Date.now()-10000})}
  });
  const app=express();
  app.use(express.json());
  app.use('/api/auth',router);
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await new Promise(resolve=>server.once('listening',resolve));
  const base='http://127.0.0.1:'+server.address().port+'/api/auth';
  const headers=role=>({Authorization:'Bearer '+generateTokens({id,role,email:'test@example.invalid'}).accessToken});
  const member=headers('user'), admin=headers('admin');
  const start=await fetch(base+'/user/liveness',{method:'POST',headers:member});
  assert.equal(start.status,200);
  const {data}=await start.json();
  const form=new FormData();
  form.set('scanId',data.id);
  form.set('realName','Test');
  form.set('evidence',JSON.stringify(data.steps.map((code,i)=>({code,endMs:1000*(i+1),frames:7,quality:.78}))));
  const buf=Buffer.alloc(4096);
  buf.write('ftypmdatmoov',4);
  form.set('recording',new Blob([buf],{type:'video/mp4'}),'test.mp4');
  t.after(()=>fs.rm(path.join(__dirname,'../.local/verification',data.id+'.mp4'),{force:true}));
  const submitted=await fetch(base+'/user/submit-verification',{method:'POST',headers:member,body:form});
  assert.equal(submitted.status,200);
  const result=(await submitted.json()).data;
  assert.equal(result.status,'pending');
  assert.equal(result.livenessScore,78);
  const review=base+'/admin/verifications/'+id;
  assert.equal((await fetch(review+'/recording',{headers:member})).status,403);
  const bytes=await fetch(review+'/recording',{headers:{...admin,Range:'bytes=0-15'}});
  assert.equal(bytes.status,206);
  assert.equal((await bytes.arrayBuffer()).byteLength,16);
  assert.equal((await fetch(review+'/approve',{method:'POST',headers:admin})).status,200);
  const status=await fetch(base+'/user/verification-status',{headers:member});
  assert.equal((await status.json()).data.status,'verified');
});
