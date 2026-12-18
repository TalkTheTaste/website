'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vectorArrows = require('./vector-arrows.cjs');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const invocationRoutes=require('./render-function-routes.cjs')();
fs.writeFileSync(path.join(root,'_routes.json'),JSON.stringify(invocationRoutes,null,2)+'\n');
const output = path.join(root, 'dist');
fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(output, { recursive: true });
const files = fs.readdirSync(root).filter(file => file.endsWith('.html'));
files.push('.well-known', 'assets', 'css', 'js', 'images', 'ar', 'TTTprofile.pdf', 'robots.txt', 'sitemap.xml', 'llms.txt', '_headers', '_redirects', '_routes.json', 'post-template.asset');
for (const file of files) fs.cpSync(path.join(root, file), path.join(output, file), { recursive: true });
const metaVersion=crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'js/meta.js'))).update(fs.readFileSync(path.join(root,'css/meta.css'))).update(fs.readFileSync(path.join(root,'js/attribution.js'))).digest('hex').slice(0,12);
function metaTracking(html,filename){if(/(?:^|\/)admin\.html$|ttt-client-intake/.test(filename))return html;if(!html.includes('/js/meta.js')&&html.includes('<body'))html=html.replace('</head>',`<link rel="stylesheet" href="/css/meta.css?v=${metaVersion}"></head>`).replace('</body>',`<script src="/js/meta.js?v=${metaVersion}" defer></script><script src="/js/attribution.js?v=${metaVersion}" defer></script></body>`);return html;}
const styleVersion=crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'css/main.css'))).digest('hex').slice(0,12);
const motionVersion=crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'js/site-motion.js'))).digest('hex').slice(0,12);
const vendor=path.join(output,'js/vendor');fs.mkdirSync(vendor,{recursive:true});
for(const file of ['gsap.min.js','ScrollTrigger.min.js'])fs.copyFileSync(require.resolve('gsap/dist/'+file),path.join(vendor,file));
function finishing(html,filename){
 if(/(?:^|\/)admin\.html$|ttt-client-intake/.test(filename))return html;
 if(html.includes('class="footer-bottom"')&&!html.includes('class="footer-credit"')){
  const credit=/<html[^>]+lang="ar"/.test(html)?'صُمّم وطُوّر داخل TalkTheTaste':'Designed & developed in-house by TalkTheTaste';
  html=html.replace(/(<div class="footer-bottom">[\s\S]*?<\/span\s*>)/,(_,first)=>first+'<span class="footer-credit">'+credit+'</span>');
 }
 if(html.includes('<body')&&!html.includes('src="/js/site-motion.js'))html=html.replace('</body>',`<script src="/js/site-motion.js?v=${motionVersion}" defer></script></body>`);
 return metaTracking(html,filename);
}
function icons(directory){for(const entry of fs.readdirSync(directory,{withFileTypes:true})){const filename=path.join(directory,entry.name);if(entry.isDirectory()){if(!['fonts','site'].includes(entry.name))icons(filename);}else if(/\.(html|asset|txt)$/.test(entry.name)){const html=fs.readFileSync(filename,'utf8');if(html.includes('<html'))fs.writeFileSync(filename,finishing(vectorArrows(html).replace(/(href=["'][^"']*css\/main(?:\.min)?\.css)(?:\?[^"']*)?(["'])/gi,'$1?v='+styleVersion+'$2'),filename));}}}
icons(output);
console.log('Prepared public assets in dist/ (private data and source excluded).');
