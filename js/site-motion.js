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
        let context;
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
            ScrollTrigger.refresh();
        }
        media.add({motion:'(prefers-reduced-motion: no-preference)',wide:'(min-width:769px)'}, match => {
            if (!match.conditions.motion) return;
            build();
            window.addEventListener('ttt:work-layout', build);
            return () => { window.removeEventListener('ttt:work-layout', build); context?.revert(); };
        });
        const loaded = () => ScrollTrigger.refresh();
        root.addEventListener('load', loaded, true);
        cleanup = () => { media.revert(); root.removeEventListener('load', loaded, true); };
    }
    window.TTTSiteMotion = {refresh: () => window.ScrollTrigger?.refresh()};
    preference.addEventListener('change', init);
    window.addEventListener('pagehide', () => cleanup?.());
    window.addEventListener('pageshow', event => { if (event.persisted) init(); });
    window.addEventListener('ttt:page-ready', init);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, {once:true});
    else init();
})();
