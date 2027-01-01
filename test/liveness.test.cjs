const test = require('node:test');
const assert = require('node:assert/strict');
const { newOrder, evaluate, initializeLiveness, startScan, acceptRecording } = require('../src/services/liveness');
const samples = steps => steps.map((code,i)=>({code,frames:5,endMs:1000*(i+1),quality:.82}));

test('ordered three-step scan and calculated quality',()=>{
  const steps=newOrder();
  assert.deepEqual(steps,['center_face','turn_right','turn_left']);
  const rows=samples(steps);
  assert.equal(evaluate(steps,rows,8100),82);
  assert.equal(evaluate(steps,rows.slice(1),8100),null);
  assert.equal(evaluate(steps,rows.toReversed(),8100),null);
  assert.equal(evaluate(steps,rows,2000),null);
  const wrong=['center_face','turn_left','turn_right'];
  assert.equal(evaluate(wrong,samples(wrong),8100),null);
  rows[2].quality=1.5;
  assert.equal(evaluate(steps,rows,8100),null);
});
test('user binding, one-time nonce, invalid media and exact replay',async()=>{
  const map=new Map();
  initializeLiveness({
    set:async(k,v,opt)=>{if(opt.NX&&map.has(k))return null;map.set(k,v);return 'OK'},
    getDel:async k=>{const v=map.get(k);map.delete(k);return v}
  });
  const issue=async()=>{
    const scan=await startScan('test');
    const key='scan:test:'+scan.id;
    map.set(key,JSON.stringify({steps:scan.steps,started:Date.now()-10000}));
    return scan;
  };
  const {id,steps}=await issue();
  const rows=samples(steps);
  const file={size:2048,buffer:Buffer.alloc(2048)};
  assert.equal(await acceptRecording('test',id,rows,file),null);
  file.buffer.write('ftypmdatmoov',4);
  assert.equal(await acceptRecording('other',id,rows,file),null);
  const accepted=await acceptRecording('test',id,rows,file);
  try{
    assert.equal(accepted.documents.livenessScore,82);
    assert.equal(await acceptRecording('test',id,rows,file),null);
    const next=await issue();
    assert.equal(await acceptRecording('test',next.id,samples(next.steps),file),null);
  }finally{await accepted.discard()}
});
