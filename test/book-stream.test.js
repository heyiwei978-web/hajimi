import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {extractAnswer} from '../api/_book-answer.js';

const rows=[
  {id:'a',bookId:'volume1',section:['涂色'],text:'蓝色的圆。黄色的星星。'},
  {id:'b',bookId:'volume2',section:['折纸'],text:'绿色的星星。'},
  {id:'c',bookId:'volume2',section:['合并列'],text:'须查看原表的内容',reviewOnly:true}
];
const first={topic:'其他要点',id:'a',n:1};
const second={topic:'其他要点',id:'b',n:0};
const event=(content,finish_reason=null)=>'data: '+JSON.stringify({choices:[{delta:{content},finish_reason}]})+'\r\n\r\n';
const done='data: [DONE]\n\n';
const answer=(fetchImpl,onItem,extra={})=>extractAnswer('星星的颜色',rows,{},{
  env:{NOTE_AI_API_KEY:randomBytes(16).toString('hex')},fetchImpl,onItem,
  quota:async()=>({allowed:true}),timeoutMs:1000,...extra
});

test('book answer streams complete checked citations before the next SSE event, preserving UTF-8 and book identity',async()=>{
  const received=[];
  let writer,body;
  const input=new ReadableStream({start(c){writer=c;}});
  const write=message=>{
    for (const byte of new TextEncoder().encode(message)) writer.enqueue(Uint8Array.of(byte));
  };
  const value=JSON.stringify({...first,text:'模型捏造的文字 } ] " {'});
  const prefix='{"items":[';
  write(': keep-alive\r\n\r\n'+event(prefix+value.slice(0,-1))+event('}'));
  const result=await answer(async(url,opts)=>{
    body=JSON.parse(opts.body);
    return new Response(input);
  },async item=>{
    received.push(item);
    if (received.length===1) {
      // 仅在第一条送达之后再提供第二条及结束帧。
      await Promise.resolve();
      write(event(','+JSON.stringify(first)+','+JSON.stringify(second)+'],"missing":["禁忌症"]}')+event('','stop')+done);
      writer.close();
    }
  });
  assert.equal(body.stream,true);
  assert.ok(!JSON.stringify(body).includes('须查看原表的内容'));
  assert.deepEqual(received,[
    {topic:first.topic,id:'a',text:'黄色的星星。'},
    {topic:second.topic,id:'b',text:'绿色的星星。'}
  ]);
  assert.deepEqual(result,{items:received,missing:['禁忌症']});
});

test('book stream rejects invented source ids, excluded rows, invalid indices, and invalid categories before emission',async()=>{
  for (const bad of [{id:'unknown'},{id:'c'},{n:-1},{n:4},{n:'1'},{topic:'自编答案'}]) {
    const emitted=[];
    const badText=JSON.stringify({items:[{...first,...bad}]});
    await assert.rejects(answer(async()=>new Response(event(badText,'stop')+done),item=>emitted.push(item)),{status:502});
    assert.deepEqual(emitted,[]);
  }
});

test('book stream rejects truncation, changed references, conflicting categories and transport failures',async()=>{
  const items=JSON.stringify({items:[first]});
  for (const incomplete of [
    event(items,'stop'),event(items)+done,event(items,'length')+done,
    event(items.slice(0,-1),'stop')+done,
    event(items.slice(0,-1)+',"items":[]}','stop')+done,
    event(JSON.stringify({items:[first],missing:[first.topic]}),'stop')+done,
    event(items)+'data: {"error":{"message":"故障"}}\n\n'+done
  ]) {
    await assert.rejects(answer(async()=>new Response(incomplete),()=>{}),{status:502});
  }
  await assert.rejects(answer(async()=>new Response(new ReadableStream({})),()=>{},{timeoutMs:25}),{status:504});
});

test('book stream handles multiline SSE and propagates cancellation back to the reader',async()=>{
  const content=JSON.stringify({missing:['禁忌症'],items:[first,second]});
  const frame=event(content,'stop').replace('{"choices":','{\r\ndata: "choices":');
  const items=[];
  const result=await answer(async()=>new Response(frame+'data: {"choices":[]}\n\n'+done),item=>items.push(item));
  assert.equal(items.length,2);
  assert.deepEqual(result.items,items);
  assert.deepEqual(result.missing,['禁忌症']);
  let cancelled=false;
  const stream=new ReadableStream({
    start(c){ c.enqueue(new TextEncoder().encode(frame)); },
    cancel(){ cancelled=true; }
  });
  await assert.rejects(answer(async()=>new Response(stream),async()=>{throw new Error('disconnected');}),{status:502});
  assert.equal(cancelled,true);
});

test('book stream can report no evidence and still supports non-stream responses',async()=>{
  const none={items:[],missing:['其他要点']};
  const emitted=[];
  assert.deepEqual(await answer(async()=>new Response(event(JSON.stringify(none),'stop')+done),item=>emitted.push(item)),none);
  assert.equal(emitted.length,0);
  let request;
  const result=await answer(async(url,opts)=>{
    request=JSON.parse(opts.body);
    return Response.json({choices:[{message:{content:JSON.stringify({items:[first]})}}]});
  });
  assert.equal(request.stream,false);
  assert.equal(result.items[0].text,'黄色的星星。');
});
