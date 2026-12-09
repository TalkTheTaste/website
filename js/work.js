(function(){
 'use strict';
 function init(page){
  const root=document.getElementById('work-page');if(!root)return;
  const on=page?.on?((target,event,handler,options)=>page.on(target,event,handler,options)):((target,event,handler,options)=>target.addEventListener(event,handler,options));
  const cards=[...root.querySelectorAll('[data-work-card]')];
  const jump=root.querySelector('.wk-website-jump');
  if(jump)on(jump,'click',event=>{
   if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
   const target=root.querySelector('#websites');if(!target)return;
   // A direct section jump avoids image-load ScrollTrigger refreshes interrupting a long smooth scroll.
   event.preventDefault();target.scrollIntoView({behavior:'instant',block:'start'});
   history.replaceState(history.state,'',jump.hash);target.setAttribute('tabindex','-1');target.focus({preventScroll:true});
  });
  const deck=root.querySelector('[data-website-deck]');
  if(deck){
   const websites=[...deck.querySelectorAll('[data-website-card]')];let view='stack',filter='all',active=0;
   const render=()=>{
    const selected=websites.filter(card=>filter==='all'||card.dataset.types===filter);active=selected.length?(active+selected.length)%selected.length:0;
    deck.dataset.view=view;deck.dataset.enhanced='true';
    websites.forEach(card=>{card.hidden=!selected.includes(card)||(view==='stack'&&card!==selected[active]);});
    root.querySelectorAll('[data-work-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.workView===view)));
    root.querySelectorAll('[data-website-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.websiteFilter===filter)));
    const count=root.querySelector('[data-website-count]');count.textContent=view==='stack'&&selected.length?String(active+1).padStart(2,'0')+' / '+String(selected.length).padStart(2,'0'):selected.length+' '+(selected.length===1?'website':'websites');
    root.querySelector('[data-website-empty]').hidden=selected.length!==0;
    const controls=root.querySelector('[data-website-controls]');controls.hidden=false;controls.querySelector('div').hidden=view!=='stack'||selected.length<2;
    window.dispatchEvent(new Event('ttt:work-layout'));
   };
   try{view=localStorage.getItem('ttt_website_view')==='list'?'list':'stack';}catch{}
   root.querySelectorAll('[data-work-view]').forEach(button=>on(button,'click',()=>{view=button.dataset.workView;try{localStorage.setItem('ttt_website_view',view);}catch{}render();}));
   root.querySelectorAll('[data-website-filter]').forEach(button=>on(button,'click',()=>{filter=button.dataset.websiteFilter;active=0;render();}));
   on(root.querySelector('[data-website-prev]'),'click',()=>{active--;render();});
   on(root.querySelector('[data-website-next]'),'click',()=>{active++;render();});
   render();
  }
  root.querySelectorAll('[data-work-filter]').forEach(button=>on(button,'click',()=>{
   const filter=button.dataset.workFilter;let count=0;
   root.querySelectorAll('[data-work-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
   cards.forEach(card=>{card.hidden=filter!=='all'&&!card.dataset.types.split(' ').includes(filter);if(!card.hidden)count++;});
   root.querySelector('[data-work-grid]').dataset.activeFilter=filter;
   root.querySelector('[data-work-count]').textContent=count+' '+(count===1?'project':'projects');
   const empty=root.querySelector('[data-work-empty]');if(empty)empty.hidden=count!==0;
   window.dispatchEvent(new Event('ttt:work-layout'));
  }));
  const dialog=document.querySelector('.wk-lightbox');if(!dialog||!dialog.showModal)return;
  const items=[...root.querySelectorAll('[data-work-media]')];const viewer=dialog.querySelector('[data-work-viewer]');let active=0,trigger=null,previousOverflow='';
  const show=index=>{
   active=(index+items.length)%items.length;const item=items[active];viewer.replaceChildren();
   const element=document.createElement(item.dataset.workMedia==='video'?'video':'img');
   element.src=item.href;
   if(element.tagName==='VIDEO'){element.controls=true;element.preload='metadata';element.poster=item.dataset.workPoster;element.setAttribute('playsinline','');}
   else element.alt=item.dataset.workCaption;
   viewer.appendChild(element);dialog.querySelector('[data-work-viewer-caption]').textContent=item.dataset.workCaption+' · '+(active+1)+' / '+items.length;
  };
  items.forEach((item,index)=>on(item,'click',event=>{if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault();trigger=item;show(index);previousOverflow=document.body.style.overflow;document.body.style.overflow='hidden';dialog.showModal();}));
  on(dialog.querySelector('[data-work-close]'),'click',()=>dialog.close());
  on(dialog.querySelector('[data-work-prev]'),'click',()=>show(active-1));
  on(dialog.querySelector('[data-work-next]'),'click',()=>show(active+1));
  on(dialog,'keydown',event=>{if(event.key==='ArrowLeft'){event.preventDefault();show(active-1);}if(event.key==='ArrowRight'){event.preventDefault();show(active+1);}});
  on(dialog,'close',()=>{viewer.replaceChildren();document.body.style.overflow=previousOverflow;trigger?.focus({preventScroll:true});});
  page?.signal?.addEventListener('abort',()=>{if(dialog.open)dialog.close();viewer.replaceChildren();document.body.style.overflow=previousOverflow;},{once:true});
 }
 if(window.TTTPage?.run)window.TTTPage.run(init);else init();
})();
