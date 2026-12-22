import test from 'node:test';
import assert from 'node:assert/strict';
import {Models,selectModel,guardLocalSpawn} from '../src/models.mjs';
const catalog={defaultModel:'local-sol',defaultEffort:'medium',models:[{id:'local-sol',efforts:['low','medium','high'],defaultEffort:'low'},{id:'local-terra',efforts:['low','high'],defaultEffort:'high'}]};
test('model selection preserves effective desktop default and validates each model effort',()=>{
  assert.deepEqual(selectModel(catalog),{model:'local-sol',effort:'medium'});
  assert.deepEqual(selectModel(catalog,'local-terra'),{model:'local-terra',effort:'high'});
  assert.throws(()=>selectModel(catalog,'claude-opus-5-5'),/可选列表/);
  assert.throws(()=>selectModel(catalog,'local-terra','medium'),/思考强度/);
});
test('model catalogs share in-flight queries and failed queries can be retried',async()=>{
  let calls=0;const models=new Models({},async()=>{calls++;if(calls===1)throw new Error('offline');return catalog;});
  await assert.rejects(models.catalog('/work'),/offline/);
  const results=await Promise.all([models.catalog('/work'),models.catalog('/work')]);assert.equal(calls,2);assert.equal(results[0],results[1]);
});
test('both remote creation paths reject unsupported agents before loading config or spawning',async()=>{
  for(const agent of ['claude','gemini',undefined])await assert.rejects(guardLocalSpawn({agent,directory:'/work',modelMode:'Opus'}),/本开发机使用 Codex/);
});
