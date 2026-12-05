export const CMS_MEDIA_LIMIT=2_000_000_000;
export const CMS_IMAGE_LIMIT=20*1024*1024;
const initialized=new WeakMap();
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const urlFor=key=>'/media/'+key;
const validKey=key=>/^[a-f0-9]{64}\.(?:png|jpg|webp|gif|avif)$/.test(key);
export async function initMedia(db){
 if(initialized.has(db))return initialized.get(db);
 const ready=db.exec("CREATE TABLE IF NOT EXISTS cms_media (key TEXT PRIMARY KEY,size INTEGER NOT NULL,mime TEXT NOT NULL,state TEXT NOT NULL,created INTEGER NOT NULL);\nCREATE INDEX IF NOT EXISTS cms_media_state ON cms_media(state);");initialized.set(db,ready);try{await ready;}catch(e){initialized.delete(db);throw e;}
}
function typeOf(bytes){
 const ascii=(start,end)=>String.fromCharCode(...bytes.slice(start,end));
 if(bytes.length>=8&&[137,80,78,71,13,10,26,10].every((n,i)=>bytes[i]===n))return ['png','image/png'];
 if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return ['jpg','image/jpeg'];
 if(ascii(0,4)==='RIFF'&&ascii(8,12)==='WEBP')return ['webp','image/webp'];
 if(['GIF87a','GIF89a'].includes(ascii(0,6)))return ['gif','image/gif'];
 if(ascii(4,8)==='ftyp'&&/avif|avis/.test(ascii(8,32)))return ['avif','image/avif'];
 fail(415,'Upload a PNG, JPEG, WebP, GIF or AVIF image.');
}
export async function storeImage(env,bytes,declared){
 const db=env.BOOKING_DB,bucket=env.CMS_MEDIA;if(!db||!bucket)fail(503,'Media storage is not configured. Your editor content has been kept.');
 if(!bytes.length||bytes.length>CMS_IMAGE_LIMIT)fail(413,'Each image must be smaller than 20 MB.');
 const [extension,mime]=typeOf(bytes),given=String(declared||'').toLowerCase().split(';')[0].replace('image/jpg','image/jpeg');
 if(given&&given!==mime)fail(415,'The image contents do not match its file type.');
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join(''),key=hash+'.'+extension;
 await initMedia(db);
 let row=await db.prepare('SELECT * FROM cms_media WHERE key=?').bind(key).first();
 if(row){
  if(row.state==='ready')return {url:urlFor(key),size:row.size};
  const exists=await bucket.head(key);if(exists){await db.prepare("UPDATE cms_media SET state='ready' WHERE key=?").bind(key).run();return {url:urlFor(key),size:row.size};}
  if(Date.now()-row.created<300000)fail(409,'This image is still uploading. Please try saving again shortly.');
  await db.prepare("DELETE FROM cms_media WHERE key=? AND state='reserved' AND created=?").bind(key,row.created).run();
 }
 // The aggregate and insertion are one atomic SQLite statement, including pending uploads.
 const claim=await db.prepare("INSERT OR IGNORE INTO cms_media (key,size,mime,state,created) SELECT ?,?,?,'reserved',? WHERE (SELECT COALESCE(SUM(size),0) FROM cms_media)+?<=?").bind(key,bytes.length,mime,Date.now(),bytes.length,CMS_MEDIA_LIMIT).run();
 if(claim.meta.changes!==1){row=await db.prepare('SELECT * FROM cms_media WHERE key=?').bind(key).first();if(row?.state==='ready')return {url:urlFor(key),size:row.size};fail(row?409:413,row?'This image is still uploading. Please retry shortly.':'Your 2 GB media allowance is full. Existing content is safe; remove unused media or increase server capacity.');}
 try{await bucket.put(key,bytes,{httpMetadata:{contentType:mime,cacheControl:'public, max-age=31536000, immutable'}});}
 catch{const exists=await bucket.head(key).catch(()=>null);if(!exists)fail(503,'The image upload could not be confirmed. Your editor content has been kept. Retry the save shortly.');}
 await db.prepare("UPDATE cms_media SET state='ready' WHERE key=?").bind(key).run();
 return {url:urlFor(key),size:bytes.length};
}
export async function mediaStats(env){
 if(!env.BOOKING_DB||!env.CMS_MEDIA)return {configured:false,limit:CMS_MEDIA_LIMIT,used:0};await initMedia(env.BOOKING_DB);
 const row=await env.BOOKING_DB.prepare("SELECT COALESCE(SUM(size),0) AS used,COUNT(*) AS images,COALESCE(SUM(CASE WHEN state='reserved' THEN size ELSE 0 END),0) AS pending FROM cms_media").first();return {configured:true,limit:CMS_MEDIA_LIMIT,...row};
}
export async function mediaUpload(request,env){
 try{if(request.method!=='POST')fail(405,'Method not allowed.');if(Number(request.headers.get('Content-Length'))>CMS_IMAGE_LIMIT)fail(413,'Each image must be smaller than 20 MB.');const result=await storeImage(env,new Uint8Array(await request.arrayBuffer()),request.headers.get('Content-Type'));return Response.json(result,{status:201,headers:{'Cache-Control':'no-store'}});}
 catch(e){return Response.json({error:e.status?e.message:'Media storage is temporarily unavailable. Your editor content has been kept.'},{status:e.status||503,headers:{'Cache-Control':'no-store'}});}
}
export async function serveMedia(request,env,key){
 if(!['GET','HEAD'].includes(request.method))return new Response('Method not allowed',{status:405,headers:{Allow:'GET, HEAD'}});
 if(!validKey(key)||!env.CMS_MEDIA)return new Response('Not found',{status:404});
 const object=await env.CMS_MEDIA.get(key);if(!object)return new Response('Not found',{status:404});
 const headers=new Headers({'Content-Type':object.httpMetadata?.contentType||'application/octet-stream','Content-Length':String(object.size),'Cache-Control':'public, max-age=31536000, immutable','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"});if(object.httpEtag)headers.set('ETag',object.httpEtag);
 if(request.headers.get('If-None-Match')===object.httpEtag)return new Response(null,{status:304,headers});
 return new Response(request.method==='HEAD'?null:object.body,{headers});
}
async function dataImage(value,env){
 const match=value.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([a-zA-Z0-9+/=\s]+)$/);if(!match)fail(415,'One of the embedded images is not a supported image file.');
 if(match[2].length>Math.ceil(CMS_IMAGE_LIMIT*4/3)+1024)fail(413,'Each image must be smaller than 20 MB.');let bytes;try{bytes=Uint8Array.from(atob(match[2].replace(/\s/g,'')),c=>c.charCodeAt(0));}catch{fail(400,'An embedded image could not be decoded.');}
 return (await storeImage(env,bytes,match[1])).url;
}
export async function offloadImages(list,kind,env){
 if(!Array.isArray(list))fail(400,'Content must be a list.');const replacements=new Map();
 const convert=async value=>{if(!replacements.has(value))replacements.set(value,await dataImage(value,env));return replacements.get(value);};
 const result=[];for(const original of list){if(!original||typeof original!=='object'||Array.isArray(original))fail(400,'Invalid content record.');const item={...original},field=kind==='posts'?'thumbnail':'image';if(String(item[field]||'').startsWith('data:')){if(kind==='posts')item.thumbnailSourceHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(item[field]))),v=>v.toString(16).padStart(2,'0')).join('');item[field]=await convert(item[field]);}
  const rich=kind==='posts'?'content':'fullDesc';if(typeof item[rich]==='string'){
   const matches=[...item[rich].matchAll(/(<img\b[^>]*\bsrc\s*=\s*)(["'])(data:image\/[^"']+)\2/gi)];for(const m of matches)item[rich]=item[rich].replace(m[0],m[1]+m[2]+await convert(m[3])+m[2]);
  }result.push(item);
 }return result;
}
