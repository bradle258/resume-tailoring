"use strict";
const fs=require("fs"),vm=require("vm"),assert=require("assert");
let onMessage,removed,tab=100,storage={},urls=[];
const chrome={runtime:{onMessage:{addListener:f=>onMessage=f}},tabs:{create:async()=>({id:++tab}),update:async(id,opts)=>urls.push([id,opts.url]),remove:async()=>{},onRemoved:{addListener:f=>removed=f}},storage:{session:{set:async obj=>Object.assign(storage,obj),remove:async key=>delete storage[key]}}};
const ctx={chrome,URL,JSON,Number,Array,Promise};vm.createContext(ctx);vm.runInContext(fs.readFileSync(require("path").join(__dirname,"../extension/worker.js"),"utf8"),ctx);
function prep(id,name){return {url:"https://example.com/job/"+id,application_id:"id-"+id,job:{id,title:"Developer",company:"Example"},profile:{version:1,profile_id:id,profile_name:name,profile:{first_name:name,last_name:"Applicant"},answers:[]}}}
function send(p){return new Promise(resolve=>onMessage({type:"OPEN_APPLICATION",prepared:p},{frameId:0,url:"http://127.0.0.1:8765/"},resolve))}
(async()=>{assert.equal(onMessage({type:"OPEN_APPLICATION",prepared:prep(1,"Alpha")},{frameId:0,url:"https://not-local.example/"},()=>{}),false);
assert.equal((await send(prep(1,"Alpha"))).ok,true);assert.equal((await send(prep(2,"Beta"))).ok,true);
assert.equal(storage["application:101"].candidate.profile_name,"Alpha");assert.equal(storage["application:102"].candidate.profile_name,"Beta");
assert.equal(urls[0][1],"https://example.com/job/1");removed(101);assert.equal(storage["application:101"],undefined);assert.equal(storage["application:102"].candidate.profile_name,"Beta");
console.log("Tab-scoped extension handoff: two independent profiles; local origin guard and cleanup passed.");})().catch(e=>{console.error(e);process.exit(1)})
