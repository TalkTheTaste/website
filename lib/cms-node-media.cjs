// Local preview stores the same media objects outside the public build.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
module.exports=directory=>{
 const root=path.join(directory,'cms-media');
 const object=async key=>{try{const body=await fs.readFile(path.join(root,key));const mime={png:'image/png',jpg:'image/jpeg',webp:'image/webp',gif:'image/gif',avif:'image/avif'}[key.split('.').pop()];return {body,size:body.length,httpMetadata:{contentType:mime},httpEtag:'"'+crypto.createHash('sha256').update(body).digest('hex')+'"'};}catch(e){if(e.code==='ENOENT')return null;throw e;}};
 return {async put(key,bytes){await fs.mkdir(root,{recursive:true});await fs.writeFile(path.join(root,key),bytes);},get:object,head:object};
};
