// The bridge only accepts explicit application handoff from the local dashboard.
(()=> {
  if(window.top!==window||location.pathname!=="/"||location.port!=="8765"||!document.querySelector('meta[name="workspace-token"]'))return;
  function ready(){window.postMessage({type:"RRS_BRIDGE_READY"},location.origin)}
  window.addEventListener("message",e=>{
    if(e.source!==window||e.origin!==location.origin)return;
    if(e.data?.type==="RRS_BRIDGE_PING"){ready();return}
    if(e.data?.type!=="RRS_OPEN_APPLICATION"||typeof e.data.requestId!=="string")return;
    const id=e.data.requestId;
    chrome.runtime.sendMessage({type:"OPEN_APPLICATION",prepared:e.data.prepared}).then(r=>{
      window.postMessage({type:"RRS_BRIDGE_RESULT",requestId:id,ok:r?.ok===true,error:r?.error||""},location.origin)
    }).catch(e=>window.postMessage({type:"RRS_BRIDGE_RESULT",requestId:id,ok:false,error:String(e.message||e)},location.origin));
  });
  ready();
})();
