"use strict";
function validLocalSender(sender){
  try{const u=new URL(sender.url);return sender.frameId===0&&u.protocol==="http:"&&["localhost","127.0.0.1"].includes(u.hostname)&&u.port==="8765"&&u.pathname==="/"}catch{return false}
}
function validPrepared(p){
  try{
    const u=new URL(p.url),data=p.profile;
    return (u.protocol==="https:"||u.protocol==="http:")&&!u.username&&!u.password&&typeof p.application_id==="string"&&data.version===1&&Number.isInteger(data.profile_id)&&typeof data.profile_name==="string"&&data.profile?.first_name&&data.profile?.last_name&&Array.isArray(data.answers)&&JSON.stringify(p).length<1000000;
  }catch{return false}
}
chrome.runtime.onMessage.addListener((m,sender,sendResponse)=>{
  if(m?.type!=="OPEN_APPLICATION"||!validLocalSender(sender))return false;
  (async()=>{
    if(!validPrepared(m.prepared))return {ok:false,error:"Invalid application handoff."};
    const p=m.prepared;let tab;
    try{
      tab=await chrome.tabs.create({url:"about:blank",active:false});
      await chrome.storage.session.set({["application:"+tab.id]:{candidate:p.profile,job:p.job,context_id:p.application_id,destination:p.url}});
      await chrome.tabs.update(tab.id,{url:p.url,active:true});
      return {ok:true};
    }catch(e){
      if(tab?.id!==undefined){await chrome.storage.session.remove("application:"+tab.id).catch(()=>{});await chrome.tabs.remove(tab.id).catch(()=>{})}
      return {ok:false,error:"Could not open an application tab."}
    }
  })().then(sendResponse).catch(()=>sendResponse({ok:false,error:"Application handoff failed."}));
  return true;
});
chrome.tabs.onRemoved.addListener(id=>chrome.storage.session.remove("application:"+id).catch(()=>{}));
