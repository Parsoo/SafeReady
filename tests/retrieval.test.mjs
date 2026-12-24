import test from 'node:test';
import assert from 'node:assert/strict';
import {mayRetrieveEvidence, retrieveEvidence} from '../integration/retrieval.mjs';

const now=Date.parse('2026-12-21T10:00:00.000Z');
const recent=new Date(now-30000).toISOString();
const fetched=new Date(now-10000).toISOString();
const snapshot={sources:[
  {id:'cwa',state:'ok',fetchedAt:fetched,items:[
    {title:'發布地震資訊：花蓮附近發生有感地震',url:'https://www.cwa.gov.tw/V8/C/E/EQ/EQ.html',issuedAt:recent},
    {title:'發布豪雨特報',url:'https://www.cwa.gov.tw/V8/C/P/Typhoon/TY_WARN.html',issuedAt:recent}
  ]},
  {id:'usgs',state:'ok',fetchedAt:fetched,items:[
    {title:'M 4.2 - Hualien, Taiwan',url:'https://earthquake.usgs.gov/earthquakes/eventpage/test',issuedAt:recent}
  ]},
  {id:'cna',state:'ok',fetchedAt:fetched,items:[
    {title:'花蓮地震相關新聞',url:'https://www.cna.com.tw/news/ahel/000000.aspx',issuedAt:recent}
  ]}
]};

test('retrieval is limited to hazards with a relevant public update source',()=>{
  assert.equal(mayRetrieveEvidence({hazards:['earthquake']}),true);
  assert.equal(mayRetrieveEvidence({hazards:['medical']}),false);
  assert.deepEqual(retrieveEvidence({hazards:['medical']},snapshot,now),[]);
});

test('earthquake retrieval returns CWA and USGS records with provenance and unknown status',()=>{
  const records=retrieveEvidence({hazards:['earthquake']},snapshot,now);
  assert.equal(records.length,2);
  assert.deepEqual(new Set(records.map(row=>row.issuer)),new Set([
    'Taiwan Central Weather Administration (CWA)',
    'US Geological Survey (USGS) earthquake catalog'
  ]));
  for(const row of records){
    assert.equal(row.state,'unknown');
    assert.equal(row.area,null);
    assert.equal(row.expiresAt,null);
    assert.equal(row.fetchedAt,fetched);
    assert.ok(row.url.startsWith('https://'));
  }
  assert.ok(records.every(row=>!row.headline.includes('豪雨')));
  assert.ok(records.every(row=>!row.issuer.includes('Central News Agency')));
});

test('stale, unavailable, future-dated and malformed public records are excluded',()=>{
  const invalid={sources:[
    {id:'cwa',state:'ok',fetchedAt:new Date(now-5*60*1000).toISOString(),items:[{title:'地震資訊',url:'https://www.cwa.gov.tw/a',issuedAt:recent}]},
    {id:'usgs',state:'unavailable',fetchedAt:fetched,items:[{title:'M 4.2 Taiwan',url:'https://earthquake.usgs.gov/x',issuedAt:recent}]},
    {id:'usgs',state:'ok',fetchedAt:fetched,items:[{title:'M 4.2 Taiwan',url:'https://earthquake.usgs.gov/x',issuedAt:new Date(now+6*60*1000).toISOString()}]},
    {id:'usgs',state:'ok',fetchedAt:fetched,items:[{title:'M 4.2 Taiwan',url:'http://earthquake.usgs.gov/x',issuedAt:recent}]}
  ]};
  assert.deepEqual(retrieveEvidence({hazards:['earthquake']},invalid,now),[]);
});
