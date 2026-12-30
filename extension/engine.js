/* Executed only in the active tab after explicit user action.
   This function is self-contained for chrome.scripting.executeScript. */
function inspectOrFill(data, selections=null) {
  const norm=s=>String(s||"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
  const sensitive=/autho[rz]i[sz]|sponsor|citizen|immigration|\bvisa\b|social security|\bssn\b|birth|disabil|veteran|gender|\brace\b|ethnic|religion|salary|compensation|pay expectation|criminal|background check|legal|attest|certify|signature|relocat|availability|start date|password|security|consent|agreement|verification|bank|credit card|passport|nationality|pronoun/i;
  const aliases={
    first_name:["first name","given name","firstname","givenname","given name","first"],
    last_name:["last name","family name","surname","lastname","familyname","last"],
    email:["email","email address","e mail","emailaddress","contact email"],
    phone:["phone","phone number","telephone","mobile phone","mobile number","contact phone","tel","phonenumber"],
    city:["city","current city","address level2","city name"],
    state:["state","province","state province","address level1"],
    country:["country","country name"],
    linkedin:["linkedin","linkedin url","linkedin profile","linkedin profile url","linked in"],
    github:["github","github url","github profile"],
    portfolio:["portfolio","portfolio url","personal website","website","website url","personal website url"],
    current_title:["current job title","current title"]
  };
  const map=new Map();for(const [key,names] of Object.entries(aliases))for(const n of names)map.set(n,key);
  const profile=data?.profile||{},byQuestion=new Map((data?.answers||[]).map(a=>[norm(a.question),String(a.answer||"")]));
  let fields=[...document.querySelectorAll("input,textarea,select")],found=[],filled=0;
  const chosen=selections===null?null:new Map(selections.map(s=>[s.index,s]));
  for(let i=0;i<fields.length;i++){
    let f=fields[i],type=(f.type||"").toLowerCase();
    if(f.disabled||f.readOnly||!f.getClientRects().length||!["text","email","tel","url","textarea","select-one","search"].includes(type))continue;
    if(f.closest("[hidden], [aria-hidden=true]"))continue;
    let labels=[...((f.labels)||[])].map(l=>l.textContent||"");
    let labelledby=(f.getAttribute("aria-labelledby")||"").split(" ").filter(Boolean).map(id=>document.getElementById(id)?.textContent||"").filter(Boolean);
    let visibleLabel=[...labels,...labelledby,f.getAttribute("aria-label")].filter(Boolean).join(" ");
    let candidates=[visibleLabel,f.getAttribute("aria-label"),f.getAttribute("autocomplete"),f.name,f.id,f.placeholder].filter(Boolean);
    if(!candidates.length||sensitive.test(candidates.join(" ")))continue;
    // Do not override an already-completed field. Empty select placeholders are supported.
    if(String(f.value||"").trim())continue;
    let value="",matchedBy="";
    // Prioritize the visible question, then use straightforward exact aliases.
    let q=norm(visibleLabel);
    if(q&&byQuestion.has(q)){value=byQuestion.get(q);matchedBy="Approved answer";}
    if(!value)for(const label of candidates){
      let k=map.get(norm(label));
      if(k&&profile[k]){value=String(profile[k]);matchedBy="Candidate profile";break}
    }
    if(!value)continue;
    if(type==="select-one"){let opt=[...f.options].find(o=>!o.disabled&&(norm(o.text)===norm(value)||norm(o.value)===norm(value)));if(!opt)continue;value=opt.value}
    if(type!=="select-one"&&f.maxLength>=0&&value.length>f.maxLength)continue;
    let label=visibleLabel||candidates[0];
    if(chosen){
      let old=chosen.get(i);
      if(!old||old.label!==label||old.value!==value||old.type!==type)continue;
      // Use native value setter for controlled framework inputs, then send change events.
      let proto=type==="select-one"?HTMLSelectElement.prototype:type==="textarea"?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
      let setter=Object.getOwnPropertyDescriptor(proto,"value")?.set;
      if(setter)setter.call(f,value);else f.value=value;
      f.dispatchEvent(new Event("input",{bubbles:true}));f.dispatchEvent(new Event("change",{bubbles:true}));
      if(f.value===value)filled++;
    }else found.push({index:i,label,value,type,matchedBy});
  }
  return chosen?{filled}:{fields:found};
}
