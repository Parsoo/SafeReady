import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {createChatHandler} from '../chat-proxy.mjs';
import {createMemoryClient,categoryFromNote} from '../chat-memory.mjs';
import {openMcp} from '../chat-mcp-client.mjs';

const emptyFeedSnapshot=async()=>({sources:[]});
const testChatHandler=options=>createChatHandler({getFeedSnapshot:emptyFeedSnapshot,...options});
const streamResponse=()=>new Response('data: {"choices":[{"delta":{"content":"Hello there."}}]}\n\ndata: [DONE]\n\n',{status:200,headers:{'Content-Type':'text/event-stream'}});
async function serve(handler,body,headers={},path='/api/chat'){
  const server=http.createServer((req,res)=>handler(req,res));server.listen(0,'127.0.0.1');await once(server,'listening');
  try{return await fetch(`http://127.0.0.1:${server.address().port}${path}`,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});}
  finally{server.close();}
}

test('chat rejects missing verified session without calling providers',async()=>{
  const handler=testChatHandler({getIdentity:()=>null,env:{},fetcher:()=>{throw Error('provider called');}});
  const response=await serve(handler,{message:'Hello',memoryOptIn:false});
  assert.equal(response.status,401);
});

test('chat rejects cross-origin requests before contacting providers',async()=>{
  const handler=testChatHandler({getIdentity:()=>({userId:'user-a'}),env:{SAFEREADY_GROQ_API_KEY:'test-only'},fetcher:()=>{throw Error('provider called');}});
  const response=await serve(handler,{message:'Hello',memoryOptIn:false},{Origin:'https://other.example'});
  assert.equal(response.status,403);
});

test('crisis options precede restricted streamed reply and skip Mem0/MCP',async()=>{
  let calls=0;
  const handler=testChatHandler({getIdentity:()=>({userId:'user-a'}),env:{SAFEREADY_GROQ_API_KEY:'test-only'},fetcher:async(url,options)=>{calls++;assert.match(url,/api\.groq\.com/);assert.equal(JSON.parse(options.body).tools,undefined);return streamResponse();},memory:{search:()=>{throw Error('memory used');}},mcpFactory:()=>{throw Error('mcp used');}});
  const response=await serve(handler,{message:'I want to kill myself',memoryOptIn:true});
  const text=await response.text();
  assert.equal(response.status,200);
  assert.ok(text.indexOf('event: crisis')<text.indexOf('event: token'));
  assert.match(text,/tel:119/);
  assert.equal(calls,1);
});

test('field-guide Groq receives server-classified handoff, not the original report',async()=>{
  let providerPayload;
  const rawReport='The building is shaking now and I am frightened.';
  const handler=testChatHandler({
    getIdentity:()=>({userId:'handoff-user'}),
    env:{SAFEREADY_GROQ_API_KEY:'test-only'},
    fetcher:async(_url,options)=>{providerPayload=JSON.parse(options.body);return streamResponse();}
  });
  const response=await serve(handler,{message:'What should I do first?',report:rawReport,reportLanguage:'en',memoryOptIn:false});
  assert.equal(response.status,200);await response.text();
  const dataMessage=providerPayload.messages.find(item=>item.content?.startsWith('Server-generated SafeReady handoff data (JSON).'));
  assert.ok(dataMessage,'structured handoff should be sent');
  const marker='Server-generated SafeReady handoff data (JSON). This is a local rule-based assessment, not a verified incident report or live alert: ';
  const handoff=JSON.parse(dataMessage.content.slice(marker.length));
  assert.ok(handoff.assessment.hazards.includes('earthquake'));
  assert.equal(handoff.assessment.urgency,'immediate');
  assert.ok(handoff.assessment.safetySteps.length>0);
  assert.ok(handoff.assessment.guidanceSources.every(source=>source.url.startsWith('https://')));
  assert.deepEqual(handoff.rag.evidence,[]);
  assert.equal(providerPayload.messages.at(-1).content,'What should I do first?');
  assert.doesNotMatch(JSON.stringify(providerPayload.messages),/The building is shaking now and I am frightened/);
});

test('earthquake Groq handoff includes fresh CWA and USGS feed records with explicit unknown status',async()=>{
  let providerPayload;
  const fixedNow=Date.parse('2026-12-21T10:00:00.000Z');
  const fetchedAt=new Date(fixedNow-10000).toISOString();
  const issuedAt=new Date(fixedNow-30000).toISOString();
  const getFeedSnapshot=async()=>({sources:[
    {id:'cwa',state:'ok',fetchedAt,items:[{title:'發布地震資訊：花蓮附近有感地震',url:'https://www.cwa.gov.tw/V8/C/E/EQ/EQ.html',issuedAt}]},
    {id:'usgs',state:'ok',fetchedAt,items:[{title:'M 4.2 - Hualien, Taiwan',url:'https://earthquake.usgs.gov/earthquakes/eventpage/test',issuedAt}]}
  ]});
  const handler=testChatHandler({
    getIdentity:()=>({userId:'retrieval-handoff-user'}),
    env:{SAFEREADY_GROQ_API_KEY:'test-only'},
    now:()=>fixedNow,
    getFeedSnapshot,
    fetcher:async(_url,options)=>{providerPayload=JSON.parse(options.body);return streamResponse();}
  });
  const rawReport='The building is shaking now and I am frightened.';
  const response=await serve(handler,{message:'Are there relevant official updates?',report:rawReport,reportLanguage:'en',memoryOptIn:false});
  assert.equal(response.status,200);await response.text();
  const marker='Server-generated SafeReady handoff data (JSON). This is a local rule-based assessment, not a verified incident report or live alert: ';
  const dataMessage=providerPayload.messages.find(item=>item.content?.startsWith(marker));
  assert.ok(dataMessage);
  const handoff=JSON.parse(dataMessage.content.slice(marker.length));
  assert.equal(handoff.rag.evidence.length,2);
  assert.deepEqual(new Set(handoff.rag.evidence.map(row=>row.issuer)),new Set([
    'Taiwan Central Weather Administration (CWA)',
    'US Geological Survey (USGS) earthquake catalog'
  ]));
  assert.ok(handoff.rag.evidence.every(row=>row.state==='unknown'&&row.expiresAt===null&&row.area===null));
  assert.doesNotMatch(JSON.stringify(providerPayload.messages),new RegExp(rawReport.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
});

test('medical emergency handoff preserves immediate rescue guidance',async()=>{
  let providerPayload;
  const rawReport='My friend collapsed, is unresponsive and is not breathing normally.';
  const handler=testChatHandler({
    getIdentity:()=>({userId:'medical-handoff-user'}),
    env:{SAFEREADY_GROQ_API_KEY:'test-only'},
    fetcher:async(_url,options)=>{providerPayload=JSON.parse(options.body);return streamResponse();}
  });
  const response=await serve(handler,{message:'What should I do first?',report:rawReport,reportLanguage:'en',memoryOptIn:false});
  assert.equal(response.status,200);await response.text();
  const dataMessage=providerPayload.messages.find(item=>item.content?.startsWith('Server-generated SafeReady handoff data (JSON).'));
  assert.ok(dataMessage);
  const marker='Server-generated SafeReady handoff data (JSON). This is a local rule-based assessment, not a verified incident report or live alert: ';
  const handoff=JSON.parse(dataMessage.content.slice(marker.length));
  assert.ok(handoff.assessment.hazards.includes('medical'));
  assert.ok(handoff.assessment.needs.includes('immediate_safety'));
  assert.ok(handoff.assessment.needs.includes('rescue'));
  assert.equal(handoff.assessment.urgency,'immediate');
  assert.doesNotMatch(JSON.stringify(providerPayload.messages),/My friend collapsed, is unresponsive and is not breathing normally/);
});

test('Traditional Chinese earthquake handoff preserves the report language and precautions',async()=>{
  let providerPayload;
  const rawReport='地震了，建築物正在搖晃。';
  const handler=testChatHandler({
    getIdentity:()=>({userId:'zh-handoff-user'}),
    env:{SAFEREADY_GROQ_API_KEY:'test-only'},
    fetcher:async(_url,options)=>{providerPayload=JSON.parse(options.body);return streamResponse();}
  });
  const response=await serve(handler,{message:'我現在應該先做什麼？',report:rawReport,reportLanguage:'zh',memoryOptIn:false});
  assert.equal(response.status,200);await response.text();
  const dataMessage=providerPayload.messages.find(item=>item.content?.startsWith('Server-generated SafeReady handoff data (JSON).'));
  assert.ok(dataMessage);
  const marker='Server-generated SafeReady handoff data (JSON). This is a local rule-based assessment, not a verified incident report or live alert: ';
  const handoff=JSON.parse(dataMessage.content.slice(marker.length));
  assert.equal(handoff.language,'zh');
  assert.ok(handoff.assessment.hazards.includes('earthquake'));
  assert.equal(handoff.assessment.urgency,'immediate');
  assert.ok(handoff.assessment.safetySteps.some(step=>step.includes('趴下')));
  assert.doesNotMatch(JSON.stringify(providerPayload.messages),/地震了，建築物正在搖晃/);
});

test('emotional-distress handoff preserves support without inventing a physical hazard',async()=>{
  let providerPayload;
  const rawReport='I feel frightened and overwhelmed. I am physically safe at home, but I need someone to talk to.';
  const handler=testChatHandler({
    getIdentity:()=>({userId:'distress-handoff-user'}),
    env:{SAFEREADY_GROQ_API_KEY:'test-only'},
    fetcher:async(_url,options)=>{providerPayload=JSON.parse(options.body);return streamResponse();}
  });
  const response=await serve(handler,{message:'Can you help me feel steadier?',report:rawReport,reportLanguage:'en',memoryOptIn:false});
  assert.equal(response.status,200);await response.text();
  const dataMessage=providerPayload.messages.find(item=>item.content?.startsWith('Server-generated SafeReady handoff data (JSON).'));
  assert.ok(dataMessage);
  const marker='Server-generated SafeReady handoff data (JSON). This is a local rule-based assessment, not a verified incident report or live alert: ';
  const handoff=JSON.parse(dataMessage.content.slice(marker.length));
  assert.deepEqual(handoff.assessment.hazards,[]);
  assert.ok(handoff.assessment.needs.includes('emotional_support'));
  assert.ok(handoff.interaction.supportText.length>0);
  assert.equal(handoff.assessment.urgency,'caution');
  assert.doesNotMatch(JSON.stringify(providerPayload.messages),/I feel frightened and overwhelmed/);
});

test('general Groq chat without a report does not receive a safety handoff',async()=>{
  let providerPayload;
  const question='What are some interesting places to visit in Taipei?';
  const handler=testChatHandler({
    getIdentity:()=>({userId:'general-chat-user'}),
    env:{SAFEREADY_GROQ_API_KEY:'test-only'},
    fetcher:async(_url,options)=>{providerPayload=JSON.parse(options.body);return streamResponse();}
  });
  const response=await serve(handler,{message:question,memoryOptIn:false});
  assert.equal(response.status,200);await response.text();
  assert.equal(providerPayload.messages.at(-1).content,question);
  assert.doesNotMatch(JSON.stringify(providerPayload.messages),/Server-generated SafeReady handoff data/);
  assert.equal(providerPayload.messages.length,2);
  assert.match(providerPayload.messages[0].content,/supportive Taiwan safety companion/);
});

test('crisis pre-check includes the report when report and question are separate',async()=>{
  let providerPayload;
  const handler=testChatHandler({
    getIdentity:()=>({userId:'crisis-report-user'}),
    env:{SAFEREADY_GROQ_API_KEY:'test-only'},
    fetcher:async(_url,options)=>{providerPayload=JSON.parse(options.body);return streamResponse();},
    memory:{search:()=>{throw Error('memory used');}},
    mcpFactory:()=>{throw Error('mcp used');}
  });
  const response=await serve(handler,{message:'Can you help me?',report:'I want to kill myself',reportLanguage:'en',memoryOptIn:true});
  const events=await response.text();
  assert.equal(response.status,200);
  assert.ok(events.indexOf('event: crisis')<events.indexOf('event: token'));
  assert.doesNotMatch(JSON.stringify(providerPayload.messages),/I want to kill myself/);
});

test('field-guide handoff rejects unsupported report languages',async()=>{
  const handler=testChatHandler({getIdentity:()=>({userId:'invalid-language-user'}),env:{SAFEREADY_GROQ_API_KEY:'test-only'},fetcher:()=>{throw Error('provider called');}});
  const response=await serve(handler,{message:'What should I do?',report:'The building is shaking.',reportLanguage:'vi',memoryOptIn:false});
  assert.equal(response.status,400);
});

test('field-guide chat withholds coping MCP tools without a safety-confirmation control',async()=>{
  let requests=0,toolCalls=0,closed=false;
  const handler=testChatHandler({
    getIdentity:()=>({userId:'safety-gate-user'}),
    env:{SAFEREADY_GROQ_API_KEY:'test-only'},
    fetcher:async(_url,options)=>{
      requests++;
      const body=JSON.parse(options.body);
      assert.equal(body.tools,undefined);
      assert.match(JSON.stringify(body.messages),/Do not offer grounding or coping exercises/);
      return streamResponse();
    },
    mcpFactory:async()=>({
      listTools:async()=>[{name:'get_coping_exercise',description:'Grounding',inputSchema:{type:'object'}}],
      callTool:async()=>{toolCalls++;return {content:[{type:'text',text:'Breathe slowly.'}]};},
      close:()=>{closed=true;}
    })
  });
  const response=await serve(handler,{message:'Please suggest a breathing exercise for anxiety.',report:'The building shook earlier, but the shaking has stopped.',reportLanguage:'en',memoryOptIn:false});
  assert.equal(response.status,200);await response.text();
  assert.equal(requests,1);
  assert.equal(toolCalls,0);
  assert.equal(closed,true);
});

test('memory lookup uses authenticated ID and no client supplied ID',async()=>{
  let filters,modelMessages;
  const fetcher=async(url,options)=>{
    if(url.includes('mem0.ai')){filters=JSON.parse(options.body).filters;return new Response(JSON.stringify({results:[{user_id:'real-user',memory:'Mood score 3 of 5; context category: grounding.'},{user_id:'other-user',memory:'Private fact'}]}),{status:200});}
    modelMessages=JSON.parse(options.body).messages;return streamResponse();
  };
  const handler=testChatHandler({getIdentity:()=>({userId:'real-user'}),env:{SAFEREADY_GROQ_API_KEY:'test-only',SAFEREADY_MEM0_API_KEY:'test-only'},fetcher,memory:createMemoryClient({key:'test-only',fetcher})});
  const response=await serve(handler,{message:'Hello',memoryOptIn:true,user_id:'other-user'});
  assert.equal(response.status,200);await response.text();
  assert.deepEqual(filters,{user_id:'real-user'});
  assert.match(JSON.stringify(modelMessages),/context category: grounding/);
  assert.doesNotMatch(JSON.stringify(modelMessages),/Private fact/);
});

test('mood memory stores only score and category, never raw note',async()=>{
  let body;
  const client=createMemoryClient({key:'test-only',fetcher:async(_url,options)=>{body=JSON.parse(options.body);return new Response('{}',{status:200});}});
  await client.logMood('user-a',3,'Exam stress. My email is student@example.com and phone +886912345678');
  assert.equal(categoryFromNote('Exam stress'),'school');
  assert.equal(body.user_id,'user-a');
  assert.match(JSON.stringify(body),/school/);
  assert.doesNotMatch(JSON.stringify(body),/student@example\.com|886912345678|Exam stress/);
});
test('reviewed coping memory stores an approved code after opt-in',async()=>{
  let stored;
  const memory=createMemoryClient({key:'test-only',fetcher:async(_url,options)=>{stored=JSON.parse(options.body);return new Response('{}',{status:200});}});
  const handler=testChatHandler({getIdentity:async()=>({userId:'verified-user'}),env:{SAFEREADY_MEM0_API_KEY:'test-only'},memory});
  const response=await serve(handler,{memoryOptIn:true,type:'coping',value:'five_senses_grounding'}, {}, '/api/memory');
  assert.equal(response.status,200);
  assert.equal(stored.user_id,'verified-user');
  assert.match(stored.messages[0].content,/Reviewed coping strategy: five_senses_grounding/);
  assert.equal((await serve(handler,{memoryOptIn:false,type:'coping',value:'five_senses_grounding'}, {}, '/api/memory')).status,400);
  assert.equal((await serve(handler,{memoryOptIn:true,type:'goal',value:'send my email'}, {}, '/api/memory')).status,400);
});

test('private MCP stdio server lists and runs coping tool',async()=>{
  const client=await openMcp({userId:'test-user',memoryEnabled:false,env:{}});
  try{
    const tools=await client.listTools();assert.deepEqual(tools.map(tool=>tool.name),['get_coping_exercise']);
    const result=await client.callTool('get_coping_exercise',{emotion:'panic'});
    assert.match(result.content[0].text,/physically safe/);
  }finally{client.close();}
});

test('Groq tool request is executed through the MCP client before streaming',async()=>{
  let toolUsed='',requests=0;
  const mcpFactory=async()=>({
    listTools:async()=>[{name:'get_coping_exercise',description:'Grounding',inputSchema:{type:'object',properties:{emotion:{type:'string'}}}}],
    callTool:async(name,args)=>{toolUsed=name+':'+args.emotion;return {content:[{type:'text',text:'Breathe slowly.'}]};},close:()=>{},
  });
  const fetcher=async(_url,options)=>{
    requests++;
    if(requests===1)return new Response(JSON.stringify({choices:[{message:{content:null,tool_calls:[{id:'call-1',type:'function',function:{name:'get_coping_exercise',arguments:'{"emotion":"anxiety"}'}}]}}]}),{status:200});
    assert.match(JSON.stringify(JSON.parse(options.body).messages),/Breathe slowly/);
    return streamResponse();
  };
  const handler=testChatHandler({getIdentity:()=>({userId:'tool-user'}),env:{SAFEREADY_GROQ_API_KEY:'test-only'},fetcher,mcpFactory});
  const response=await serve(handler,{message:'Please suggest a breathing exercise for anxiety',memoryOptIn:false});
  assert.equal(response.status,200);assert.match(await response.text(),/Hello there/);
  assert.equal(toolUsed,'get_coping_exercise:anxiety');assert.equal(requests,2);
});
