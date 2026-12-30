"use strict";
const $=s=>document.querySelector(s);
let data=null,bound=null,fields=[],tabId=null,tabUrl=null,activeTab=null;
function msg(s,err=false){$("#message").textContent=s;$("#message").classList.toggle("error",err)}
function redirectNeedsConfirmation(){if(!bound)return false;try{return new URL(activeTab.url).hostname!==new URL(bound.destination).hostname}catch{return true}}
function render(){const p=data?.profile;$("#profile-state").textContent=p?(data.profile_name||((p.first_name||"")+" "+(p.last_name||"")).trim())+" · "+(data.answers||[]).length+" approved answers":"No profile imported.";
  $("#bound-job").hidden=!bound;$("#bound-job").textContent=bound?"Bound to this tab: "+bound.job.title+" at "+bound.job.company:"";
  $("#manual-import").hidden=!!bound;$("#clear").hidden=!!bound;$("#confirm-destination").hidden=!redirectNeedsConfirmation();$("#confirm-site").checked=false;
  $("#scan").disabled=!data||redirectNeedsConfirmation();$("#apply").disabled=true;$("#results").replaceChildren();fields=[];tabId=null;tabUrl=null;
}
async function loadActive(){[activeTab]=await chrome.tabs.query({active:true,currentWindow:true});let context=await chrome.storage.session.get("application:"+activeTab?.id);bound=context["application:"+activeTab?.id]||null;
  if(bound)data=bound.candidate;else {let s=await chrome.storage.local.get("candidate");data=s.candidate||null}render()}
loadActive().catch(e=>msg(e.message,true));
$("#confirm-site").onchange=()=>$("#scan").disabled=!data||!$("#confirm-site").checked;
$("#file").onchange=async e=>{try{if(bound)throw new Error("This tab already has an application-specific profile.");let f=e.target.files[0];if(!f)return;if(f.size>1000000)throw new Error("Profile too large.");
  let j=JSON.parse(await f.text());if(j.version!==1||!j.profile||!Array.isArray(j.answers))throw new Error("Use a profile exported by Remote Role Studio.");data=j;await chrome.storage.local.set({candidate:data});render();msg("Profile imported. Verify that it belongs to the applicant.")}catch(e){msg(e.message,true)}finally{e.target.value=""}};
$("#clear").onclick=async()=>{if(bound)return;await chrome.storage.local.remove("candidate");data=null;render();msg("Stored manual profile removed.")};
$("#scan").onclick=async()=>{try{let [tab]=await chrome.tabs.query({active:true,currentWindow:true});if(!tab?.id||tab.id!==activeTab.id||tab.url!==activeTab.url)throw new Error("The tab changed. Reopen the extension.");if(redirectNeedsConfirmation()&&!$("#confirm-site").checked)throw new Error("Verify the redirected application first.");
  let r=await chrome.scripting.executeScript({target:{tabId:tab.id},func:inspectOrFill,args:[data,null]});fields=r[0].result?.fields||[];tabId=tab.id;tabUrl=tab.url;let list=$("#results");list.replaceChildren();
  for(let i=0;i<fields.length;i++){let f=fields[i],label=document.createElement("label");label.className="field";let c=document.createElement("input");c.type="checkbox";c.checked=true;c.dataset.index=i;let div=document.createElement("div"),title=document.createElement("strong"),value=document.createElement("small");title.textContent=f.label;value.textContent=f.value;div.append(title,value);label.append(c,div);list.append(label)}
  $("#apply").disabled=!fields.length;msg(fields.length?fields.length+" fields ready for review.":"No matching empty fields. Use manual entry.")
}catch(e){msg(e.message||"Cannot scan this form.",true)}};
$("#apply").onclick=async()=>{try{let [t]=await chrome.tabs.query({active:true,currentWindow:true});if(t.id!==tabId||t.url!==tabUrl)throw new Error("The page changed. Preview again.");let selected=[...document.querySelectorAll("#results input:checked")].map(c=>fields[Number(c.dataset.index)]);if(!selected.length)throw new Error("Select at least one field.");let r=await chrome.scripting.executeScript({target:{tabId},func:inspectOrFill,args:[data,selected]});$("#apply").disabled=true;msg("Filled "+(r[0].result?.filled||0)+" fields. Review and submit the application yourself.")}catch(e){msg(e.message,true)}};
