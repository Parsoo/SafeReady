import test from 'node:test';
import assert from 'node:assert/strict';
import {streamAiChat} from '../dist/ai-stream.mjs';

test('web chat parses chunked crisis, token and completion events in order',async()=>{
  const parts=['event: crisis\ndata: {"calls":[{"number":"119"}]}\n\nevent: to','ken\ndata: {"text":"Hello"}\n\nevent: done\ndata: {}\n\n'];
  const body=new ReadableStream({start(controller){for(const part of parts)controller.enqueue(new TextEncoder().encode(part));controller.close();}});
  const seen=[];
  await streamAiChat({message:'help',memoryOptIn:false,onEvent:(name,data)=>seen.push([name,data]),fetcher:async(_url,options)=>{assert.deepEqual(JSON.parse(options.body),{message:'help',history:[],memoryOptIn:false});return new Response(body,{status:200});}});
  assert.deepEqual(seen.map(item=>item[0]),['crisis','token','done']);
  assert.equal(seen[1][1].text,'Hello');
});

test('web chat reports verified-login errors without exposing provider details',async()=>{
  await assert.rejects(streamAiChat({message:'hi',onEvent:()=>{},fetcher:async()=>new Response('{"error":"sign_in_required"}',{status:401})}),/sign_in_required/);
});

test('browser sends report separately from the question to the SafeReady server',async()=>{
  let request;
  const events=[];
  await streamAiChat({
    message:'What should I do first?',
    report:'The building is shaking.',
    reportLanguage:'en',
    history:[],
    memoryOptIn:false,
    fetcher:async(_url,options)=>{
      request=JSON.parse(options.body);
      return new Response('event: done\ndata: {}\n\n',{status:200,headers:{'Content-Type':'text/event-stream'}});
    },
    onEvent:(name,data)=>events.push({name,data})
  });
  assert.equal(request.message,'What should I do first?');
  assert.equal(request.report,'The building is shaking.');
  assert.equal(request.reportLanguage,'en');
  assert.equal(request.memoryOptIn,false);
  assert.deepEqual(events.map(event=>event.name),['done']);
});

test('general Groq chat omits optional report fields',async()=>{
  let request;
  await streamAiChat({
    message:'I feel anxious.',
    fetcher:async(_url,options)=>{
      request=JSON.parse(options.body);
      return new Response('event: done\ndata: {}\n\n',{status:200,headers:{'Content-Type':'text/event-stream'}});
    },
    onEvent:()=>{}
  });
  assert.equal(request.message,'I feel anxious.');
  assert.equal(Object.hasOwn(request,'report'),false);
  assert.equal(Object.hasOwn(request,'reportLanguage'),false);
});
