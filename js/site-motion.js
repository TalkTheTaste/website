(function () {
    'use strict';
    if (window.TTTSiteMotion || location.pathname.startsWith('/admin')) return;
    const preference = matchMedia('(prefers-reduced-motion: reduce)');
    let loading, cleanup;
    function script(src) {
        return new Promise((resolve, reject) => {
            const element = document.createElement('script');
            element.src = src; element.async = true;
            element.onload = resolve; element.onerror = reject;
            document.head.appendChild(element);
        });
    }
    function libraries() {
        return loading ||= script('/js/vendor/gsap.min.js?v=3.15.1')
            .then(() => script('/js/vendor/ScrollTrigger.min.js?v=3.15.1'));
    }
    async function init() {
        cleanup?.();
        const root = document.querySelector('main');
        if (!root || preference.matches) return;
        try { await libraries(); } catch { return; } // Content stays visible if motion cannot load.
        if (!root.isConnected || preference.matches) return;
        const {gsap, ScrollTrigger} = window;
        gsap.registerPlugin(ScrollTrigger);
        const media = gsap.matchMedia();
        let context, websiteTween;
        const websiteRows=()=>[...root.querySelectorAll('[data-website-item]:not([hidden]) .wk-website')];
        function animateWebsites(){
            websiteTween?.kill();const all=root.querySelectorAll('.wk-website');if(all.length)gsap.set(all,{clearProps:'opacity,visibility,transform'});
            const rows=websiteRows();if(!rows.length)return;
            websiteTween=gsap.fromTo(rows,{autoAlpha:0,y:9},{autoAlpha:1,y:0,duration:.45,stagger:{amount:.22},clearProps:'opacity,visibility,transform',ease:'power2.out',overwrite:true});
        }
        const eligible = element => !element.closest('#hero, #contact-page, #consultation-page, .wk-websites, dialog, [hidden], .motion-heading, .motion-card, .motion-media');
        function build() {
            context?.revert();
            context = gsap.context(() => {
                const reveal = [...root.querySelectorAll('h1,h2,.wk-card-top,.wk-figure figcaption,.sv-row,.ap-principle,.jr-card')]
                    .filter(element => eligible(element) && !(element.matches('h1,h2') && element.closest('.wk-card-top,.sv-row,.ap-principle,.jr-card')))
                    .filter(element => element.getBoundingClientRect().top > innerHeight * .92);
                reveal.forEach(element => gsap.from(element, {
                    y: 28, autoAlpha: 0, duration: .75, ease: 'power2.out',
                    scrollTrigger: {trigger: element, start: 'top 93%', once: true},
                }));
                if (root.querySelector('.wk-index')) {
                    root.querySelectorAll('.wk-card').forEach(card => {
                        const surface=card.querySelector('.wk-card-media'),number=card.querySelector('.wk-card-number');
                        if(!surface||card.hidden)return;
                        // Independent tweens initialize immediately, including when motion is restored below the gallery.
                        gsap.from(surface,{clipPath:'inset(10% 0% 0% 0%)',opacity:.35,duration:.9,ease:'power2.out',clearProps:'clipPath,opacity',scrollTrigger:{trigger:surface,start:'top 91%',once:true}});
                        if(number)gsap.from(number,{y:7,opacity:0,duration:.4,delay:.2,clearProps:'transform,opacity',scrollTrigger:{trigger:surface,start:'top 91%',once:true}});
                    });
                    const intro=root.querySelector('.wk-website-intro'),list=root.querySelector('[data-website-list]');
                    if(intro)gsap.from(intro,{y:16,autoAlpha:0,duration:.7,clearProps:'transform,opacity,visibility',scrollTrigger:{trigger:intro,start:'top 93%',once:true}});
                    if(list)gsap.from(websiteRows(),{y:10,autoAlpha:0,duration:.5,stagger:{amount:.25},clearProps:'transform,opacity,visibility',scrollTrigger:{trigger:list,start:'top 95%',once:true}});
                }
                if (innerWidth > 768) {
                    [...root.querySelectorAll('.wk-card-media > img,.wk-hero-image > img,.wk-figure img,.ap-portrait picture > img')]
                        .filter(eligible).slice(0,60).forEach(image => {
                            // Only the image moves. No fixed menus or containing sections are transformed.
                            if(image.parentElement.tagName==='PICTURE')gsap.set(image.parentElement,{display:'block',overflow:'hidden'});
                            gsap.set(image, {transition:'none'});
                            gsap.fromTo(image, {yPercent:-3, scale:1.075}, {
                                yPercent:3, scale:1.075, ease:'none',
                                scrollTrigger:{trigger:image.parentElement,start:'top bottom',end:'bottom top',scrub:.7,invalidateOnRefresh:true},
                            });
                        });
                }
            }, root);
            ScrollTrigger.refresh(true);
        }
        media.add({motion:'(prefers-reduced-motion: no-preference)',wide:'(min-width:769px)'}, match => {
            if (!match.conditions.motion) return;
            build();
            window.addEventListener('ttt:work-layout', build);
            window.addEventListener('ttt:website-filter', animateWebsites);
            return () => { window.removeEventListener('ttt:work-layout', build);window.removeEventListener('ttt:website-filter', animateWebsites);websiteTween?.kill();context?.revert();const rows=root.querySelectorAll('.wk-website');if(rows.length)gsap.set(rows,{clearProps:'opacity,visibility,transform'}); };
        });
        let refreshFrame=0;
        const loaded = () => {
            if(preference.matches)return;
            cancelAnimationFrame(refreshFrame);refreshFrame=requestAnimationFrame(()=>{refreshFrame=0;ScrollTrigger.refresh(true);});
        };
        root.addEventListener('load', loaded, true);
        cleanup = () => {cancelAnimationFrame(refreshFrame);media.revert(); root.removeEventListener('load', loaded, true); };
    }
    window.TTTSiteMotion = {refresh: () => window.ScrollTrigger?.refresh()};
    preference.addEventListener('change', init);
    window.addEventListener('pagehide', () => cleanup?.());
    window.addEventListener('pageshow', event => { if (event.persisted) init(); });
    window.addEventListener('ttt:page-ready', init);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, {once:true});
    else init();
})();
