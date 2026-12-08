(function(root){
 'use strict';
 let clockOffset=0;
 const now=()=>Date.now()+clockOffset;
 function setServerTime(value){const time=Date.parse(value);if(Number.isFinite(time))clockOffset=time-Date.now();}
 function state(post,options={}){
  if(!post||typeof post!=='object'||!post.slug)return 'invalid';
  if(post.status==='draft'||post.status==='archived')return post.status;
  if(post.status==='scheduled'){
   const due=Date.parse(post.scheduledAt),time=Number.isFinite(options.now)?options.now:now();
   return !Number.isFinite(due)?'invalid':due<=time?'live':'scheduled';
  }
  return !post.status||post.status==='published'?'live':'invalid';
 }
 // Intentionally unary: Array.filter's index argument must never become a clock.
 const isLive=post=>state(post)==='live';
 const publicPosts=posts=>(Array.isArray(posts)?posts:[]).filter(isLive).map(post=>({...post,status:'published'}));
 const timestamp=post=>Date.parse(post.scheduledAt||post.publishedAt||post.date)||0;
 function day(post){if(!post.scheduledAt&&!post.publishedAt&&/^\d{4}-\d{2}-\d{2}$/.test(post.date||''))return post.date;const time=timestamp(post);if(!time)return '';try{return new Intl.DateTimeFormat('en-CA',{timeZone:post.scheduledTimezone||'Asia/Dubai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(time));}catch{return '';}}
 function select(posts,{status='all',from='',to='',search='',sort='newest',now:time=now()}={}){
  const term=String(search).trim().toLowerCase();
  const list=(Array.isArray(posts)?posts:[]).filter(post=>{const s=state(post,{now:time}),date=day(post);return (status==='all'||status==='not-live'&&s!=='live'||s===status)&&(!(from||to)||Boolean(date))&&(!from||date>=from)&&(!to||date<=to)&&(!term||[post.title,post.category,post.author].join(' ').toLowerCase().includes(term));});
  return list.sort((a,b)=>{const order=sort==='updated'?(new Date(b.updatedAt||b.date).getTime()||0)-(new Date(a.updatedAt||a.date).getTime()||0):sort==='oldest'||sort==='upcoming'?timestamp(a)-timestamp(b):timestamp(b)-timestamp(a);return order||String(a.title||'').localeCompare(String(b.title||''));});
 }
 const api={state,isLive,publicPosts,timestamp,day,select,now,setServerTime};root.TTTPublication=api;
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
