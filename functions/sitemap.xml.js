import {fetchAsset,journalUnavailable} from '../lib/page-assets.mjs';
import {loadPosts,articleURL,SITE,escapeHTML,cover,iso} from '../lib/journal-data.mjs';
export async function onRequestGet({request,env}){
 const asset=await fetchAsset(request,env,'/assets/pages/sitemap-base.xml.txt');
 if(!asset.ok)return new Response('Sitemap unavailable',{status:503,headers:{'Cache-Control':'no-store'}});
 let base=(await asset.text()).replace(/<url>\s*<loc>https:\/\/talkthetaste\.com\/blog\/[\s\S]*?<\/url>/g,'');
 if(!base.includes('xmlns:image='))base=base.replace('<urlset ','<urlset xmlns:image="http://www.google.com/schemas/sitemap-image/1.1" ');
 let posts;try{posts=await loadPosts(request,env);}catch{return journalUnavailable();}
 const entries=await Promise.all(posts.map(async p=>{const image=await cover(p);return `<url><loc>${SITE+articleURL(p)}</loc>${iso(p.updatedAt||p.date)?`<lastmod>${iso(p.updatedAt||p.date)}</lastmod>`:''}${image?`<image:image><image:loc>${escapeHTML(new URL(image.src,SITE).href)}</image:loc><image:caption>${escapeHTML(p.thumbnailAlt||p.title)}</image:caption></image:image>`:''}</url>`;}));
 return new Response(base.replace('</urlset>',entries.join('')+'</urlset>'),{headers:{'Content-Type':'application/xml; charset=utf-8','Cache-Control':'no-store'}});
}
export async function onRequestHead(context){const response=await onRequestGet(context);return new Response(null,{status:response.status,headers:response.headers});}
