"use strict";
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const token=$('meta[name=workspace-token]').content;
let profile={},profiles=[],answerRows=[],drafts=[],libraryJobs=[],activePid=1;
let session=null,tabMode="results",selectedJob=null,busy=false,initializing=false,tailorBinding=null,lastPrepared=null;
let bridgeReady=false;
const pages={jobs:["Discover jobs","Search US-eligible remote roles using the candidate profile that fits the role."],profile:["Candidate profiles","Verified applicant information, preferences and master resumes."],answers:["Answer library","Approved professional answers for the selected applicant profile."],tailor:["Resume studio","Prepare accurate, role-specific drafts and export them locally."],settings:["Setup & extension","Configure providers and connect your local Chrome extension."]};
function msg(t,err=false){let n=$("#notice");n.hidden=false;n.textContent=t;n.classList.toggle("error",err)}
function error(e){msg(e.message||String(e),true)}
async function api(path,data){const res=await fetch("/api/"+path,{method:data===undefined?"GET":"POST",headers:{"X-Workspace-Token":token,"Content-Type":"application/json"},body:data===undefined?undefined:JSON.stringify(data)});if(!res.ok){let e=await res.json().catch(()=>({error:"Request failed"}));throw new Error(e.error)}return res}
async function json(path,data){return (await api(path,data)).json()}
function el(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n}
function empty(parent,title,detail){let n=el("div",undefined,"empty");n.append(el("strong",title),el("div",detail));parent.append(n)}
function button(label,cls,fn){let b=el("button",label,cls);b.type="button";b.addEventListener("click",e=>{e.stopPropagation();fn(e)});return b}
function setPage(key){$$(".page").forEach(p=>p.hidden=p.id!=="page-"+key);$$(".nav").forEach(n=>n.classList.toggle("active",n.dataset.page===key));$("#page-title").textContent=pages[key][0];$("#page-subtitle").textContent=pages[key][1];$("#notice").hidden=true;if(key==="settings")loadConfig().catch(error);if(key==="tailor")loadDrafts().catch(error)}
$$(".nav").forEach(n=>n.onclick=()=>setPage(n.dataset.page));
$$("[data-close]").forEach(n=>n.onclick=()=>$("#"+n.dataset.close).close());
function profileName(pid){return profiles.find(p=>p.id===Number(pid))?.name||"Candidate profile"}
async function loadProfiles(){profiles=(await json("profiles")).profiles;if(!profiles.some(p=>p.id===activePid))activePid=profiles[0]?.id||1;const sel=$("#active-profile");sel.replaceChildren();for(let p of profiles){let o=el("option",p.name);o.value=p.id;sel.append(o)}sel.value=String(activePid)}
async function selectProfile(pid,{resetDraft=true}={}){activePid=Number(pid);localStorage.setItem("rrs_active_pid",String(activePid));$("#active-profile").value=String(activePid);const mypid=activePid;let r=await json("profile?profile_id="+mypid);if(mypid!==activePid)return;profile=r.profile;answerRows=r.answers;
  for(const [k,v] of Object.entries(profile)){let field=$("#profile-form").elements.namedItem(k);if(field)field.value=v}
  if(resetDraft){tailorBinding=null;$("#draft").value="";$("#tailor-desc").value="";$("#tailor-job").value=""}
  renderAnswers();await loadLibrary();await loadDrafts();updateTailor();
}
$("#active-profile").onchange=()=>selectProfile($("#active-profile").value).catch(error);
$("#new-profile").onclick=()=>$("#profile-dialog").showModal();
$("#create-profile-form").onsubmit=async e=>{e.preventDefault();try{let r=await json("profile/create",{name:e.target.elements.name.value});e.target.reset();$("#profile-dialog").close();await loadProfiles();await selectProfile(r.id);setPage("profile");msg("Profile created. Add verified candidate information.")}catch(e){error(e)}};
$("#profile-form").onsubmit=async e=>{e.preventDefault();try{await json("profile",{...Object.fromEntries(new FormData(e.target)),profile_id:activePid});await loadProfiles();await selectProfile(activePid,{resetDraft:false});msg("Profile saved.")}catch(e){error(e)}};
$("#resume-file").onchange=async e=>{const f=e.target.files[0];if(!f)return;try{if(f.size>1000000)throw new Error("File is too large. Paste resume text instead.");if(f.name.toLowerCase().endsWith(".txt"))$("#profile-form").elements.resume.value=await f.text();else{let data=new Uint8Array(await f.arrayBuffer()),str="";for(let i=0;i<data.length;i++)str+=String.fromCharCode(data[i]);let r=await json("resume/import",{base64:btoa(str)});$("#profile-form").elements.resume.value=r.text}msg("Resume text imported. Review and save the profile.")}catch(e){error(e)}finally{e.target.value=""}};
function setProfileSearchDefaults(pid,previous=false){
  const p=profiles.find(x=>x.id===Number(pid));if(!p)return;const f=$("#search-form");
  f.elements.roles.value=p.target_titles||"";f.elements.keywords.value=p.search_keywords||p.skills||"";
  $("#profile-help").textContent="Defaults from this profile’s target titles and saved search keywords. You may override them for this search.";
  if(previous&&session&&Number(session.profile_id)===Number(pid)){
    let c=session.criteria;for(let k of ["roles","keywords","required","excluded","companies"])f.elements[k].value=(c[k]||[]).join(", ");
    for(let k of ["source","level","employment","industry","posted","min_salary","order"])f.elements[k].value=c[k]??"";
    f.elements.new_only.checked=!!c.new_only;
  }else{
    for(let k of ["required","excluded","companies","min_salary"])f.elements[k].value="";
    f.elements.posted.value="week";f.elements.employment.value="full-time";f.elements.industry.value="engineering";f.elements.level.value="";f.elements.source.value="Jobicy";f.elements.order.value="newest";f.elements.new_only.checked=false;
  }
}
function openSearch(){let sel=$("#search-profile-select");sel.replaceChildren();for(let p of profiles){let option=el("option",p.name);option.value=p.id;sel.append(option)}
  const pid=session?.profile_id||activePid;sel.value=String(pid);setProfileSearchDefaults(pid,true);$("#search-dialog").showModal()}
$("#new-search").onclick=openSearch;$("#refine-search").onclick=openSearch;
$("#search-profile-select").onchange=()=>setProfileSearchDefaults($("#search-profile-select").value,false);
$("#search-form").onsubmit=async e=>{e.preventDefault();if(busy||initializing)return;initializing=true;let b=$("#start-search");b.disabled=true;b.textContent="Starting…";try{
  const c=Object.fromEntries(new FormData(e.target));c.new_only=e.target.elements.new_only.checked;
  let next=await json("search/start",{profile_id:Number($("#search-profile-select").value),criteria:c});
  session=next;localStorage.setItem("rrs_search_id",session.id);selectedJob=null;$("#search-dialog").close();switchTab("results");renderResults();await nextPage(true);
}catch(e){error(e)}finally{initializing=false;b.disabled=false;b.textContent="Find jobs"}};
function switchTab(mode){tabMode=mode;selectedJob=null;$("#results-tab").classList.toggle("selected",mode==="results");$("#saved-tab").classList.toggle("selected",mode==="library");$("#results-tab").setAttribute("aria-selected",String(mode==="results"));$("#saved-tab").setAttribute("aria-selected",String(mode==="library"));$("#library-filters").hidden=mode!=="library";renderResults()}
$("#results-tab").onclick=()=>switchTab("results");$("#saved-tab").onclick=()=>switchTab("library");
async function nextPage(first=false){
  if(busy||!session?.has_more||tabMode!=="results")return;busy=true;let id=session.id;$("#load-more").disabled=true;$("#load-more").textContent="Loading…";$("#load-info").textContent="Getting the next provider page using the same profile and filters…";$("#new-search").disabled=true;$("#refine-search").disabled=true;
  try{let r=await json("search/next",{id});if(session?.id!==id)return;session=r;renderResults();await loadLibrary(false);if(!r.added&&r.has_more)$("#load-info").textContent="No new matching jobs in this batch. Scroll or click Load more to check the next page.";if(first)msg("Search started for "+r.profile_name+". "+r.added+" matching jobs in the first batch.");}
  catch(e){error(e);$("#load-info").textContent="The provider request failed. Retry when it is available; no cursor was advanced."}
  finally{busy=false;$("#load-more").disabled=!session?.has_more;$("#load-more").textContent=session?.has_more?"Load more jobs":"End of results";$("#new-search").disabled=false;$("#refine-search").disabled=false}
}
$("#load-more").onclick=()=>nextPage();
let scrollTimer=0;
function onNearBottom(){if(scrollTimer)return;scrollTimer=setTimeout(()=>{scrollTimer=0;if($("#page-jobs").hidden||tabMode!=="results"||busy||!session?.has_more||$("#search-dialog").open||$("#apply-dialog").open||$("#profile-dialog").open)return;const a=$("#load-area");if(!a.hidden&&a.getBoundingClientRect().top<window.innerHeight+220)nextPage()},180)}
// Fetch one page on a real user scroll or downward wheel near the end. No unattended auto-loop.
window.addEventListener("scroll",onNearBottom,{passive:true});window.addEventListener("wheel",e=>{if(e.deltaY>0&&!e.target.closest(".detail-panel"))onNearBottom()},{passive:true});
function tagsFor(j){return [j.employment||"Remote",j.salary,j.posted?j.posted.slice(0,10):"",j.matched_skills?.length?j.matched_skills.length+" matching skills":""].filter(Boolean)}
function initials(s){return s.split(/\s+/).filter(Boolean).slice(0,2).map(v=>v[0]).join("").toUpperCase().slice(0,2)}
function listJobs(){if(tabMode==="results")return session?.jobs||[];const q=$("#filter-query").value.toLowerCase().trim().split(/\s+/).filter(Boolean),status=$("#filter-status").value;return libraryJobs.filter(j=>(status==="All"||j.status===status)&&q.every(t=>(j.title+" "+j.company+" "+j.description).toLowerCase().includes(t)))}
function renderResults(){
  const jobs=listJobs(), list=$("#job-list");list.replaceChildren();$("#result-count").textContent=session?.jobs.length||0;
  $("#active-search").hidden=!session;$("#search-summary").textContent=session?session.criteria.queries.join(" · "):"Choose an applicant profile and search criteria to start.";
  if(session){$("#search-profile").textContent=session.profile_name;let chips=$("#search-chips");chips.replaceChildren();for(let s of ["US remote",session.criteria.employment||"Any type",session.criteria.level||"Any level",session.criteria.posted==="all"?"Any date":session.criteria.posted,session.criteria.source,...(session.criteria.new_only?["New to profile"]:[])])chips.append(el("span",s,"tag"))}
  $("#result-label").textContent=tabMode==="results"?(session?jobs.length+" matching jobs":"No search started"):jobs.length+" jobs · "+profileName(activePid);
  $("#result-provider").textContent=tabMode==="results"&&session?session.requests+" provider pages":"";
  $("#load-area").hidden=tabMode!=="results"||!session;
  $("#load-more").disabled=busy||!session?.has_more;
  $("#load-more").textContent=busy?"Loading…":session?.has_more?"Load more jobs":"End of results";
  $("#load-info").textContent=session?.has_more?"Scroll near the bottom or click Load more. Same profile and filters.":session?.requests>=session?.request_cap?"Session request limit reached. Start a new search to continue.":"Provider pages exhausted. New searches refresh the source.";
  if(!jobs.length){empty(list,tabMode==="results"?(session?"No matching jobs in loaded pages":"Start your search"):"No jobs for this profile",session&&session.has_more&&tabMode==="results"?"Scroll or load more to check the next provider page.":tabMode==="results"?"Choose a profile, target titles, technologies and filters.":"Discover new roles or add a job manually.");selectedJob=null;renderDetail();return}
  if(!selectedJob||!jobs.some(j=>j.id===selectedJob.id&&j.profile_id===selectedJob.profile_id))selectedJob=jobs[0];else selectedJob=jobs.find(j=>j.id===selectedJob.id&&j.profile_id===selectedJob.profile_id);
  for(let j of jobs){let card=el("article",undefined,"job-card"+(selectedJob?.id===j.id?" active":""));card.tabIndex=0;card.setAttribute("aria-label",j.title+" at "+j.company);
    let top=el("div",undefined,"job-top"),icon=el("div",initials(j.company),"company-symbol"),main=el("div",undefined,"job-main");main.append(el("div",j.title,"job-title"),el("div",j.company,"company"),el("div",j.location+" · "+(j.publisher||j.source),"job-sub"));top.append(icon,main);
    let bottom=el("div",undefined,"job-bottom"),tags=el("div",undefined,"tags");for(let s of tagsFor(j).slice(0,3))tags.append(el("span",s,"tag"));
    const acts=el("div",undefined,"job-actions-inline");const star=button(j.status==="Saved"?"★":"☆","save-button",()=>updateStatus(j,j.status==="Saved"?"New":"Saved"));star.setAttribute("aria-label",j.status==="Saved"?"Unsave job":"Save job");
    acts.append(star,button("Apply ↗","primary job-apply",()=>applyFor(j)));bottom.append(tags,acts);card.append(top,bottom);
    const choose=()=>{selectedJob=j;renderResults()};card.addEventListener("click",choose);card.addEventListener("keydown",e=>{if(e.target===card&&(e.key==="Enter"||e.key===" ")){e.preventDefault();choose()}});list.append(card)
  }
  renderDetail();
}
function renderDetail(){const panel=$("#job-detail");panel.replaceChildren();let j=selectedJob;if(!j){let n=el("div",undefined,"detail-empty");n.append(el("span","⌕"),el("h2","No job selected"),el("p","Select a result to see its description and application options."));panel.append(n);return}
  let head=el("div",undefined,"detail-head"),ico=el("div",initials(j.company),"company-symbol");head.append(ico,el("h2",j.title),el("div",j.company+" · "+j.location,"detail-meta"));
  let tags=el("div",undefined,"tags");for(let s of [...tagsFor(j),j.publisher||j.source,j.level].filter(Boolean))tags.append(el("span",s,"tag"));head.append(tags);
  let banner=el("div",undefined,"profile-banner");banner.append(el("span","Application profile: "),el("strong",profileName(j.profile_id)));head.append(banner);
  let actions=el("div",undefined,"detail-buttons"),link=el("a","View listing ↗","secondary");link.href=j.url;link.target="_blank";link.rel="noopener noreferrer";
  actions.append(button("Apply ↗","primary",()=>applyFor(j)),button("Tailor resume","secondary",()=>openTailor(j)),link);head.append(actions);
  let status=el("label","Status");let select=el("select");for(let v of ["New","Saved","Applied","Archived"]){let o=el("option",v);o.selected=v===j.status;select.append(o)}select.onchange=()=>updateStatus(j,select.value);status.append(select);head.append(status);
  panel.append(head);let body=el("div",undefined,"detail-body");if(j.matched_skills?.length){body.append(el("h3","Profile skill matches"));let skills=el("div",undefined,"tags");j.matched_skills.forEach(k=>skills.append(el("span",k,"tag")));body.append(skills,el("p","These are keyword matches, not a qualification decision.","muted"))}
  body.append(el("h3","Job description"),el("div",j.description||"No job description supplied. Open the listing for full details.","description-text"));panel.append(body);
}
async function loadLibrary(render=true){let pid=activePid;let r=await json("jobs?profile_id="+pid);if(pid!==activePid)return;libraryJobs=r.jobs;if(tabMode==="library"&&render)renderResults();updateTailorOptions()}
$("#filter-query").oninput=renderResults;$("#filter-status").onchange=renderResults;
$("#show-add").onclick=()=>$("#add-form").hidden=!$("#add-form").hidden;
$("#add-form").onsubmit=async e=>{e.preventDefault();try{let f=Object.fromEntries(new FormData(e.target));f.remote_confirmed=!!f.remote_confirmed;f.profile_id=activePid;await json("job/add",f);e.target.reset();e.target.hidden=true;await loadLibrary();switchTab("library");msg("Job added to "+profileName(activePid)+".")}catch(e){error(e)}};
async function updateStatus(j,status){try{await json("job/status",{id:j.id,status,profile_id:j.profile_id});j.status=status;if(session&&session.profile_id===j.profile_id)session.jobs.forEach(x=>{if(x.id===j.id)x.status=status});await loadLibrary(false);renderResults()}catch(e){error(e)}}
let applying=false;
window.addEventListener("message",e=>{if(e.source===window&&e.origin===location.origin&&e.data?.type==="RRS_BRIDGE_READY")bridgeReady=true});
window.postMessage({type:"RRS_BRIDGE_PING"},location.origin);
function handoff(prepared){return new Promise((resolve,reject)=>{const req=crypto.randomUUID();const onMessage=e=>{if(e.source!==window||e.origin!==location.origin||e.data?.type!=="RRS_BRIDGE_RESULT"||e.data.requestId!==req)return;window.removeEventListener("message",onMessage);clearTimeout(timer);e.data.ok?resolve(e.data):reject(new Error(e.data.error||"Extension could not open the tab."))};const timer=setTimeout(()=>{window.removeEventListener("message",onMessage);reject(new Error("Extension did not confirm the new tab. Check your tabs before opening manually."))},5000);window.addEventListener("message",onMessage);window.postMessage({type:"RRS_OPEN_APPLICATION",requestId:req,prepared},location.origin)})}
async function applyFor(j){
  if(applying)return;applying=true;
  try{const prepared=await json("apply/prepare",{profile_id:j.profile_id,job_id:j.id,search_id:j.search_id||null});lastPrepared=prepared;
    if(bridgeReady){try{await handoff(prepared);msg("Opened application for "+prepared.profile.profile_name+". Use the extension in that tab to preview fields; submission is manual.");return}catch(e){$("#handoff-message").textContent=e.message}}
    else $("#handoff-message").textContent="Extension handoff is not connected. Update and reload the extension, or use this manual handoff.";
    $("#apply-profile").textContent=prepared.profile.profile_name;$("#apply-job").textContent=prepared.job.title+" · "+prepared.job.company+(prepared.direct?" · Direct employer link":" · Provider application link (may redirect)");$("#open-apply").href=prepared.url;$("#apply-dialog").showModal();
  }catch(e){error(e)}finally{applying=false}
}
$("#export-apply").onclick=()=>{if(lastPrepared)download(new Blob([JSON.stringify(lastPrepared.profile,null,2)],{type:"application/json"}),"application-profile.json")};
function renderAnswers(){let list=$("#answer-list");list.replaceChildren();if(!answerRows.length){empty(list,"No approved answers yet","Add recurring professional questions for this profile.");return}for(let a of answerRows){let row=el("div",undefined,"answer-row"),text=el("div");text.append(el("strong",a.question),el("p",a.answer));row.append(text,button("Delete","secondary",async()=>{try{await json("answer/delete",{id:a.id,profile_id:activePid});await selectProfile(activePid,{resetDraft:false});msg("Answer removed.")}catch(e){error(e)}}));list.append(row)}}
$("#answer-form").onsubmit=async e=>{e.preventDefault();try{await json("answer",{...Object.fromEntries(new FormData(e.target)),profile_id:activePid});e.target.reset();await selectProfile(activePid,{resetDraft:false});msg("Answer saved to this profile.")}catch(e){error(e)}};
function updateTailorOptions(){const sel=$("#tailor-job"),v=sel.value;sel.replaceChildren();let o=el("option","Paste job description");o.value="";sel.append(o);let jobs=[...libraryJobs,...(session?.profile_id===activePid?session.jobs:[])];let seen=new Set();for(let j of jobs){if(seen.has(j.id))continue;seen.add(j.id);let o=el("option",j.title+" — "+j.company);o.value=j.id;sel.append(o)}sel.value=v;if(sel.selectedIndex<0)sel.value="";updateTailor()}
function updateTailor(){$("#desc-wrap").hidden=!!$("#tailor-job").value;$("#question-wrap").hidden=$("#draft-kind").value!=="answer";$("#tailor-profile-note").textContent="Applicant: "+profileName(activePid)+(tailorBinding?" · Bound to the selected discovery job.":" · Uses this profile’s verified resume and notes.")+" AI requests send the relevant professional information and description to OpenAI."}
async function openTailor(j){try{await selectProfile(j.profile_id);tailorBinding={job_id:j.id,profile_id:j.profile_id,search_id:j.search_id||null};updateTailorOptions();$("#tailor-job").value=String(j.id);if(!$("#tailor-job").value){let o=el("option",j.title+" — "+j.company);o.value=j.id;$("#tailor-job").append(o);$("#tailor-job").value=String(j.id)}setPage("tailor");updateTailor()}catch(e){error(e)}}
$("#tailor-job").onchange=()=>{if(tailorBinding&&Number($("#tailor-job").value)!==tailorBinding.job_id)tailorBinding=null;updateTailor()};$("#draft-kind").onchange=updateTailor;
$("#tailor-form").onsubmit=async e=>{e.preventDefault();let b=$("#generate");b.disabled=true;b.textContent="Generating…";let pid=activePid;try{let r=await json("ai",{profile_id:pid,job_id:$("#tailor-job").value||null,description:$("#tailor-desc").value,kind:$("#draft-kind").value,question:$("#tailor-question").value,search_id:tailorBinding?.search_id||null});if(pid===activePid){$("#draft").value=r.draft;await loadDrafts();msg("Draft created for "+profileName(pid)+". Review it before use.")}else msg("Draft saved under "+profileName(pid)+".")}catch(e){error(e)}finally{b.disabled=false;b.textContent="Generate with AI"}};
$("#copy-master").onclick=()=>{$("#draft").value=profile.resume||"";msg("Copied the selected profile’s master resume.")};
function download(blob,filename){let a=document.createElement("a"),url=URL.createObjectURL(blob);a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
$("#docx").onclick=async()=>{try{let r=await api("export/docx",{text:$("#draft").value});download(await r.blob(),"tailored-resume.docx")}catch(e){error(e)}};
$("#print").onclick=()=>{if(!$("#draft").value.trim())return msg("Draft is empty.",true);$("#print-document").textContent=$("#draft").value;window.print()};
async function loadDrafts(){const pid=activePid;let r=await json("drafts?profile_id="+pid);if(pid!==activePid)return;drafts=r.drafts;let list=$("#draft-list");list.replaceChildren();if(!drafts.length){empty(list,"No AI drafts for this profile","Generated drafts are saved locally by applicant profile.");return}for(let d of drafts){let row=el("div",undefined,"answer-row"),info=el("div");info.append(el("strong",d.kind==="resume"?"Resume draft":"Application answer"),el("p",d.created.slice(0,16).replace("T"," ")+" · "+d.text.slice(0,100)+"…"));row.append(info,button("Open","secondary",()=>$("#draft").value=d.text));list.append(row)}}
async function loadConfig(){let c=await json("config");let list=$("#provider-status");list.replaceChildren();for(const [name,v] of [["Jobicy","Ready · no key"],["JSearch",c.jsearch?"Key configured":"Not configured"],["OpenAI",c.openai?"Key configured · "+c.model:"Not configured"],["Extension handoff",bridgeReady?"Connected":"Update / reload extension"]]){let r=el("div",undefined,"provider-line");r.append(el("strong",name),el("span",v,v==="Not configured"?"status-off":"status-on"));list.append(r)}}
$("#export-profile").onclick=()=>{let p={};for(let k of ["first_name","last_name","email","phone","city","state","country","linkedin","github","portfolio","current_title"])p[k]=profile[k]||"";download(new Blob([JSON.stringify({version:1,profile_id:activePid,profile_name:profile.profile_name,profile:p,answers:answerRows.map(a=>({question:a.question,answer:a.answer}))},null,2)],{type:"application/json"}),"autofill-profile.json");msg("Exported "+profileName(activePid)+". Keep the file private.")};
(async()=>{activePid=Number(localStorage.getItem("rrs_active_pid")||1);await loadProfiles();await selectProfile(activePid);let sid=localStorage.getItem("rrs_search_id");if(sid){try{session=await json("search?id="+encodeURIComponent(sid))}catch{localStorage.removeItem("rrs_search_id")}}renderResults();await loadConfig()})().catch(error);
