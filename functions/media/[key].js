import {serveMedia} from '../../lib/cms-media.mjs';
export async function onRequest({request,env,params}){try{return await serveMedia(request,env,params.key);}catch{return new Response('Media is temporarily unavailable',{status:503,headers:{'Cache-Control':'no-store'}});}}
