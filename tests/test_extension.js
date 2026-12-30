"use strict";
const fs=require("fs"),vm=require("vm"),assert=require("assert");
const input=(label,name,type="text",value="")=>({labels:[{textContent:label}],name,type,value,disabled:false,readOnly:false,maxLength:1000,
  getClientRects:()=>[{}],closest:()=>null,getAttribute:()=>null,dispatchEvent:()=>{}});
let fields=[input("First name","first_name"),input("Email address","email","email"),input("Do you require sponsorship?","sponsor"),input("Expected salary","salary"),input("Describe your Python experience","question","textarea"),input("Last name","last_name","text","Existing")];
const sandbox={document:{querySelectorAll:()=>fields,getElementById:()=>null},HTMLInputElement:{prototype:{}},HTMLTextAreaElement:{prototype:{}},HTMLSelectElement:{prototype:{}},Event:class{},Map};
vm.createContext(sandbox);vm.runInContext(fs.readFileSync(require("path").join(__dirname,"../extension/engine.js"),"utf8"),sandbox);
let data={profile:{first_name:"Example",last_name:"Person",email:"example@example.com"},answers:[{question:"Describe your Python experience",answer:"Verified project example"},{question:"Expected salary",answer:"Should never fill"}]};
let results=sandbox.inspectOrFill(data,null).fields;
assert.equal(results.length,3);
assert.deepEqual([...results.map(f=>f.index)],[0,1,4]);
let applied=sandbox.inspectOrFill(data,results);
assert.equal(applied.filled,3);
assert.equal(fields[0].value,"Example");assert.equal(fields[2].value,"");assert.equal(fields[3].value,"");assert.equal(fields[5].value,"Existing");
console.log("Autofill matching, preview, and sensitive-field exclusions passed.");
