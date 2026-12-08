import {fetchAsset,notFound,journalUnavailable} from '../../lib/page-assets.mjs';
import {loadPosts} from '../../lib/journal-data.mjs';
import {renderJournalArticle} from '../../lib/journal-view.mjs';
export async function onRequestGet({request,env}){
 let slug;try{slug=decodeURIComponent(new URL(request.url).pathname.replace(/^\/blog\/+/, '').replace(/\/+$/,''));}catch{return notFound(request,env);}
 if(/^social-media-management-cost-dubai-[2-6]$/.test(slug))return Response.redirect(new URL('/blog/social-media-management-cost-dubai/',request.url),301);
 let posts;try{posts=await loadPosts(request,env);}catch{return journalUnavailable();}
 const post=posts.find(p=>p.slug===slug);if(!post)return notFound(request,env);
 const asset=await fetchAsset(request,env,'/assets/pages/journal-shell.txt');if(!asset.ok)return asset;
 return new Response(await renderJournalArticle(await asset.text(),post,posts),{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
}
export async function onRequestHead(context){const response=await onRequestGet(context);return new Response(null,{status:response.status,headers:response.headers});}
