(function(root){
  'use strict';
  // Validation only. External references are never fetched by the server.
  function valid(value,{upload=false}={}){
    const source=String(value||'').trim();
    if(upload&&/^data:image\/(jpeg|png|webp|avif);base64,[a-z0-9+/=\s]+$/i.test(source))return source;
    if(/^(?:\/(?!\/)|assets\/|images\/)[^\\\s<>"']+$/.test(source))return source;
    try{
      const u=new URL(source),h=u.hostname.toLowerCase();
      if(u.protocol!=='https:'||u.username||u.password||u.port&&u.port!=='443'||h==='localhost'||h.endsWith('.local')||h.endsWith('.internal')||h.includes(':')||/^\d+(?:\.\d+){3}$/.test(h)||!h.includes('.'))return '';
      if([...u.searchParams.keys()].some(k=>/^(?:expires|signature|sig|token|x-amz-.+|x-goog-.+|se|sv)$/i.test(k)))return '';
      return u.href;
    }catch{return '';}
  }
  const api={valid};root.TTTJournalMedia=api;
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
