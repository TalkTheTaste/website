(function(){
 'use strict';
 const $=id=>document.getElementById(id),escape=s=>String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const field=(label,type='text')=>{const wrap=document.createElement('label');wrap.className='editorial-field';wrap.append(document.createTextNode(label));const input=document.createElement('input');input.type=type;wrap.append(input);return {wrap,input};};
 function picker(host,value={},change=()=>{}){
  host.replaceChildren();host.classList.add('editorial-picker');let model=typeof value==='string'?{src:value}: {...value};
  const upload=document.createElement('label');upload.className='btn-sm';upload.textContent='Upload Image';const file=document.createElement('input');file.type='file';file.accept='image/jpeg,image/png,image/webp,image/avif';file.hidden=true;upload.append(file);
  const url=field('Use Image URL (HTTPS)','url'),alt=field('Alt text'),credit=field('Photographer / attribution (optional)'),source=field('Original source page URL (optional)','url');
  const img=document.createElement('img');img.alt='Image preview';const error=document.createElement('p');error.setAttribute('role','status');const remove=document.createElement('button');remove.type='button';remove.className='btn-sm danger';remove.textContent='Remove image';
  function emit(){change({...model});}
  function preview(){img.hidden=!model.src;if(model.src)img.src=model.src;else img.removeAttribute('src');url.input.value=model.src?.startsWith('https:')?model.src:'';alt.input.value=model.alt||'';credit.input.value=model.credit||'';source.input.value=model.source||'';error.textContent='';}
  img.onerror=()=>{error.textContent='Image could not be loaded. Check the direct image URL or upload a copy you are licensed to use.';img.hidden=true;};
  file.onchange=()=>{const f=file.files[0];if(!f)return;TTT.resizeImage(f,1200,900,.82,src=>{if(!src){error.textContent='Unable to read this image.';return;}model.src=src;preview();emit();});file.value='';};
  url.input.onchange=()=>{const raw=url.input.value.trim(),valid=TTTJournalMedia.valid(raw);if(raw&&!valid){error.textContent='Use a stable public HTTPS image URL without credentials or expiring tokens.';url.input.setCustomValidity(error.textContent);return;}url.input.setCustomValidity('');model.src=valid;preview();emit();};
  for(const [entry,key]of [[alt,'alt'],[credit,'credit'],[source,'source']]){entry.input.oninput=()=>{model[key]=entry.input.value.trim();emit();};}
  remove.onclick=()=>{model={src:'',alt:'',credit:'',source:''};preview();emit();};
  const help=document.createElement('p');help.textContent='Use a licensed, stable direct image URL. External images remain hosted by their provider.';
  host.append(upload,url.wrap,help,img,alt.wrap,credit.wrap,source.wrap,remove,error);preview();return {get:()=>({...model})};
 }
 const imageHTML=m=>`<figure><img src="${escape(m.src)}" alt="${escape(m.alt)}" width="1200" height="630">${m.credit?`<figcaption>${m.source&&TTTJournalMedia.valid(m.source)?`<a href="${escape(m.source)}">${escape(m.credit)}</a>`:escape(m.credit)}</figcaption>`:''}</figure>`;
 function load(post){
  for(const key of ['seoTitle','metaDescription','ogTitle','ogDescription','thumbnailAlt','thumbnailCredit','thumbnailSource','editorialVariant'])if($('ed-'+key))$('ed-'+key).value=post?.[key]||'';
  picker($('editorial-thumbnail'),{src:post?.thumbnail||'',alt:post?.thumbnailAlt||'',credit:post?.thumbnailCredit||'',source:post?.thumbnailSource||''},m=>{$('postThumbData').value=m.src;$('ed-thumbnailAlt').value=m.alt;$('ed-thumbnailCredit').value=m.credit;$('ed-thumbnailSource').value=m.source;});
 }
 function save(){const data={};for(const key of ['seoTitle','metaDescription','ogTitle','ogDescription','thumbnailAlt','thumbnailCredit','thumbnailSource','editorialVariant'])data[key]=$('ed-'+key)?.value.trim()||'';data.layoutBlocks=[...$('postContent').querySelectorAll('section')].map(el=>({layout:el.className,heading:el.querySelector('h2,h3')?.textContent||'',text:el.querySelector('p')?.textContent||'',images:[...el.querySelectorAll('img')].map(i=>({src:i.getAttribute('src'),alt:i.alt}))}));return data;}
 function init(){
  const old=$('postThumbInput')?.closest('.fg');if(!old)return;
  const host=document.createElement('div');host.id='editorial-thumbnail';old.after(host);old.hidden=true;
  const details=document.createElement('details');details.className='editorial-seo';const title=document.createElement('summary');title.textContent='Search and sharing settings';details.append(title);
  for(const [key,label]of [['seoTitle','SEO meta title'],['metaDescription','Meta description'],['ogTitle','Social title (optional override)'],['ogDescription','Social description (optional override)'],['thumbnailAlt','Thumbnail alt text'],['thumbnailCredit','Thumbnail photographer'],['thumbnailSource','Thumbnail source URL'],['editorialVariant','Editorial style (pricing, journey, technology, clinic, hospitality, diagnostic, roadmap)']]){const f=field(label);f.input.id='ed-'+key;details.append(f.wrap);}host.after(details);
  const inline=document.createElement('details');inline.className='editorial-seo';inline.innerHTML='<summary>Insert / replace an inline image</summary><p>Select an image in the article to replace it, or place the cursor where the new image belongs.</p>';
  const slot=document.createElement('div'),button=document.createElement('button'),remove=document.createElement('button');button.type=remove.type='button';button.className=remove.className='btn-sm';button.textContent='Insert / replace image';remove.textContent='Remove selected image';inline.append(slot,button,remove);$('postContent').before(inline);
  let p=picker(slot),selection=null,image=null;$('postContent').addEventListener('mouseup',e=>{image=e.target.closest('img');selection=window.getSelection()?.rangeCount?window.getSelection().getRangeAt(0).cloneRange():null;if(image)p=picker(slot,{src:image.getAttribute('src'),alt:image.alt});});
  button.onclick=()=>{const m=p.get();if(!m.src||!m.alt){alert('Choose an image and enter descriptive alt text.');return;}if(image&&image.isConnected){image.closest('figure')?.replaceWith(document.createRange().createContextualFragment(imageHTML(m)))||image.replaceWith(document.createRange().createContextualFragment(imageHTML(m)));image=null;}else{const editor=$('postContent');editor.focus();if(selection&&editor.contains(selection.commonAncestorContainer)){const s=window.getSelection();s.removeAllRanges();s.addRange(selection);}document.execCommand('insertHTML',false,imageHTML(m));}};
  remove.onclick=()=>{if(image?.isConnected)(image.closest('figure')||image).remove();image=null;};
 }
 window.TTTEditorial={picker,imageHTML,load,save};
 document.addEventListener('DOMContentLoaded',init);
})();
