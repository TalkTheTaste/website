(function(){
 'use strict';
 const dock=document.getElementById('homeBookingDock'),hero=document.querySelector('[data-home-consultation="hero"]');
 if(!dock||!hero)return;
 // Preserve inbound campaign attribution; internal links do not invent a new campaign.
 const incoming=new URLSearchParams(location.search);
 for(const link of document.querySelectorAll('a[data-home-consultation]')){
  const url=new URL(link.getAttribute('href'),location.href);
  for(const key of ['utm_source','utm_medium','utm_campaign','utm_content','utm_term','gclid','fbclid','msclkid','ttclid'])if(incoming.has(key))url.searchParams.set(key,incoming.get(key).slice(0,500));
  link.href=url.pathname+url.search;
 }
 const mobile=matchMedia('(max-width: 640px)'),menu=document.getElementById('mobileMenu'),footer=document.querySelector('footer');
 const links=[...document.querySelectorAll('#main-content a[data-home-consultation]')];
 function onScreen(element){const r=element.getBoundingClientRect();return r.width>0&&r.height>0&&r.bottom>88&&r.top<innerHeight;}
 function update(){
  const editing=document.activeElement?.matches('input,textarea,select,[contenteditable="true"]');
  const menuOpen=menu&&menu.getAttribute('aria-hidden')==='false';
  dock.hidden=!mobile.matches||menuOpen||editing||hero.getBoundingClientRect().bottom>88||links.some(onScreen)||footer&&onScreen(footer);
 }
 const observer=new IntersectionObserver(update,{rootMargin:'-88px 0px 0px',threshold:0});
 links.forEach(link=>observer.observe(link));if(footer)observer.observe(footer);
 if(menu)new MutationObserver(update).observe(menu,{attributes:true,attributeFilter:['aria-hidden','class']});
 mobile.addEventListener('change',update);window.addEventListener('resize',update,{passive:true});
 document.addEventListener('focusin',update);document.addEventListener('focusout',()=>requestAnimationFrame(update));
 update();
})();
