(function () {
    'use strict';
    if(window.TTTMeta || /^\/(?:admin|api\/|ttt-client-intake)/.test(location.pathname) || !['talkthetaste.com','www.talkthetaste.com'].includes(location.hostname))return;
    const dataset='4512104002403990', consentName='ttt_meta_consent', version='1';
    const arabic=document.documentElement.lang==='ar';
    const cookie=name=>(document.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))?.slice(name.length+1)||'';
    const privateBrowser=()=>navigator.doNotTrack==='1'||navigator.globalPrivacyControl===true;
    let consent=cookie(consentName)==='granted.v1'?'granted':cookie(consentName)==='denied.v1'?'denied':'';
    let initialised=false,pageviewSent=false;
    const sent=new Set(),pending=window.TTTMetaConfirmed||[];
    const allowed=()=>cookie(consentName)==='granted.v1'&&!privateBrowser();
    function pixel(){
        if(!allowed())return false;
        if(!window.fbq){
            const fbq=function(){fbq.callMethod?fbq.callMethod.apply(fbq,arguments):fbq.queue.push(arguments);};
            fbq.push=fbq;fbq.loaded=true;fbq.version='2.0';fbq.queue=[];window.fbq=fbq;window._fbq ||= fbq;
        }
        window.fbq('consent','grant');
        if(!initialised){
            window.fbq('set','autoConfig',false,dataset);
            window.fbq('init',dataset);initialised=true;
            if(!document.querySelector('script[src*="connect.facebook.net"][src*="fbevents.js"]')){
                const script=document.createElement('script');script.async=true;script.src='https://connect.facebook.net/en_US/fbevents.js';document.head.appendChild(script);
            }
        }
        return true;
    }
    function pageview(){
        if(pageviewSent||!pixel())return;
        pageviewSent=true;
        window.fbq('track','PageView',{}, {eventID:'pageview-'+crypto.randomUUID()});
    }
    function schedule(result){
        const id=result?.metaEventId;
        if(!/^schedule-[a-z0-9_-]{8,100}$/i.test(id||'')||!allowed()||!pixel())return;
        if(Number.isFinite(result.metaConfirmedAt)&&(Date.now()-result.metaConfirmedAt*1000>47*3600000||result.metaConfirmedAt*1000>Date.now()+60000))return;
        let stored=[];
        try{const value=JSON.parse(localStorage.getItem('ttt_meta_schedules_v1')||'[]');if(Array.isArray(value))stored=value.filter(v=>typeof v==='string').slice(-199);}catch{}
        if(sent.has(id)||stored.includes(id))return;
        window.fbq('track','Schedule',{value:1,currency:'AED'},{eventID:id});sent.add(id);
        try{localStorage.setItem('ttt_meta_schedules_v1',JSON.stringify([...stored,id]));}catch{}
    }
    function bookingContext(){
        if(!allowed())return {marketingConsent:false,consentVersion:version};
        return {marketingConsent:true,consentVersion:version,consentDecidedAt:cookie('ttt_meta_decided_at'),fbp:cookie('_fbp'),fbc:cookie('_fbc')};
    }
    function choose(value){
        consent=privateBrowser()?'denied':value;
        document.cookie=consentName+'='+consent+'.v1; Path=/; Max-Age=15552000; SameSite=Lax'+(location.protocol==='https:'?'; Secure':'');
        document.cookie='ttt_meta_decided_at='+Date.now()+'; Path=/; Max-Age=15552000; SameSite=Lax'+(location.protocol==='https:'?'; Secure':'');
        banner.hidden=true;
        window.dispatchEvent(new CustomEvent('ttt:marketing-consent',{detail:{allowed:consent==='granted'}}));
        if(consent==='granted'){if(initialised)window.fbq('consent','grant');pageview();pending.forEach(schedule);}
        else {
            if(window.fbq)window.fbq('consent','revoke');
            for(const name of ['_fbp','_fbc'])for(const domain of ['', '; Domain='+location.hostname,'; Domain=.talkthetaste.com'])document.cookie=name+'=; Max-Age=0; Path=/'+domain;
        }
    }
    window.TTTMeta={allowed,bookingContext,schedule};
    const banner=document.createElement('section');banner.id='tttMetaConsent';banner.className='ttt-meta-consent';banner.setAttribute('aria-label','Marketing cookie preferences');
    banner.innerHTML=arabic?'<strong>السماح بقياس الحملات؟</strong><p>السماح بملفات Meta وحفظ تفاصيل الحملات لقياس الزيارات وحجوزات الاستشارة. هذا اختياري ولا يؤثر على حجزك. <a href="/privacy-policy">سياسة الخصوصية</a></p><div><button type="button" data-meta-allow>السماح</button><button type="button" data-meta-decline>الرفض</button></div>':'<strong>Allow campaign measurement?</strong><p>Allow Meta cookies and save campaign details to measure visits and consultation bookings. This is optional; your booking works either way. <a href="/privacy-policy">Privacy Policy</a></p><div><button type="button" data-meta-allow>Allow</button><button type="button" data-meta-decline>Decline</button></div>';
    document.body.appendChild(banner);
    banner.querySelector('[data-meta-allow]').addEventListener('click',()=>choose('granted'));
    banner.querySelector('[data-meta-decline]').addEventListener('click',()=>choose('denied'));
    const preference=document.createElement('button');preference.type='button';preference.className='ttt-meta-preferences';preference.textContent=arabic?'تفضيلات ملفات Meta':'Meta cookie preferences';
    const footer=document.querySelector('.footer-bottom > span')||document.querySelector('footer');
    if(footer)footer.appendChild(preference);
    preference.addEventListener('click',()=>{
        banner.hidden=false;
        if(privateBrowser()){
            banner.querySelector('strong').textContent='Meta tracking is off';
            banner.querySelector('p').textContent='Your browser’s privacy preference is enabled.';
            banner.querySelector('[data-meta-allow]').hidden=true;
            banner.querySelector('[data-meta-decline]').textContent='Close';
        }
        banner.querySelector('button:not([hidden])')?.focus();
    });
    const menu=document.getElementById('mobileMenu');
    const visibility=()=>banner.hidden=!!consent||privateBrowser()||menu?.getAttribute('aria-hidden')==='false';
    if(menu)new MutationObserver(visibility).observe(menu,{attributes:true,attributeFilter:['aria-hidden']});
    visibility();
    if(allowed()){pageview();pending.forEach(schedule);}
    window.addEventListener('pageshow',event=>{
        if(!event.persisted)return;
        consent=cookie(consentName)==='granted.v1'?'granted':cookie(consentName)==='denied.v1'?'denied':'';
        pageviewSent=false;visibility();
        if(allowed())pageview();else if(window.fbq)window.fbq('consent','revoke');
    });
})();
