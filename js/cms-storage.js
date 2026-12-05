/* Server-confirmed CMS writes. Images live in the shared server media library. */
(() => {
 let queue=Promise.resolve();
 const collection=kind=>kind==='posts'?TTT.getAllPosts():TTT.getProjects();
 async function upload(value){
  const response=await fetch(value),blob=await response.blob();
  const result=await fetch('/api/media',{method:'POST',credentials:'same-origin',headers:{'Content-Type':blob.type},body:blob,signal:AbortSignal.timeout(90000)});
  const data=await result.json().catch(()=>({}));if(!result.ok)throw Error(data.error||'Image upload failed. Your editor content has been kept.');return data.url;
 }
 async function prepare(list,kind){
  const converted=new Map(),image=async value=>{if(!converted.has(value))converted.set(value,await upload(value));return converted.get(value);};
  const output=[];for(const original of list){const item={...original},field=kind==='posts'?'thumbnail':'image',rich=kind==='posts'?'content':'fullDesc';
   if(String(item[field]||'').startsWith('data:')){if(kind==='posts')item.thumbnailSourceHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(item[field]))),v=>v.toString(16).padStart(2,'0')).join('');item[field]=await image(item[field]);}
   if(typeof item[rich]==='string')for(const m of [...item[rich].matchAll(/(<img\b[^>]*\bsrc\s*=\s*)(["'])(data:image\/[^"']+)\2/gi)])item[rich]=item[rich].replace(m[0],m[1]+m[2]+await image(m[3])+m[2]);
   output.push(item);
  }return output;
 }
 async function save(kind,list){
  if(!TTT.API.adminSynced)throw Error('The server content has not loaded. Your editor content is safe; reconnect and retry.');
  const prepared=await prepare(list,kind),result=await TTT.API.post('/api/'+kind+'/save',prepared);
  if(result.ok!==true)throw Error('The server did not confirm this save. Your editor content has been kept.');
  const confirmed=Array.isArray(result.data)?result.data:prepared;TTT.cache.set(TTT.KEYS[kind],JSON.stringify(confirmed));return confirmed;
 }
 function transaction(kind,fn){const work=queue.then(()=>fn(collection(kind)));queue=work.catch(()=>{});return work;}
 TTT.CMS={
  prepare,
  upsert(kind,id,data){return transaction(kind,async list=>{
   const existing=list.find(p=>p.id===id);let slug=data.slug;
   if(kind==='posts'){slug=TTT._slug(slug||data.title||'post')||'post';const base=slug;let n=2;while(list.some(p=>p.id!==id&&p.slug===slug))slug=base+'-'+n++;}
   const record={...existing,...data,...(kind==='posts'?{slug}:{}),id:id||TTT._uid(),createdAt:existing?.createdAt||Date.now(),updatedAt:Date.now()};
   if(kind==='posts'&&existing?.thumbnail!==data.thumbnail&&!String(data.thumbnail||'').startsWith('data:'))delete record.thumbnailSourceHash;
   const index=list.findIndex(p=>p.id===record.id);if(index<0)list.unshift(record);else list[index]=record;
   const confirmed=(await save(kind,list)).find(p=>p.id===record.id);if(!confirmed)throw Error('The server did not return the saved record. Your editor content has been kept.');return confirmed;
  });},
  remove(kind,id){return transaction(kind,list=>save(kind,list.filter(p=>p.id!==id)));},
  replace(kind,list){return transaction(kind,()=>save(kind,list));},
  async settings(data){const result=await TTT.API.post('/api/settings/save',data);if(result.ok!==true)throw Error('Settings could not be saved.');TTT.cache.set(TTT.KEYS.settings,JSON.stringify(data));},
  async usage(){return TTT.API.get('/api/storage');},
  clearBrowserCache(){for(const key of Object.values(TTT.KEYS))try{localStorage.removeItem(key);}catch{};},
 };
})();
