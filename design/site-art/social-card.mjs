import {chromium} from '../../apps/glasses/node_modules/playwright/index.mjs';
import {readFileSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const S=fileURLToPath(new URL('../../apps/site/',import.meta.url));
const d=(p,t)=>`data:${t};base64,${readFileSync(S+p).toString('base64')}`;
const a=n=>d(`media/art/${n}.webp`,'image/webp');
const b=await chromium.launch({executablePath:process.env.CHROME_PATH||(existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':undefined),headless:true});
const p=await b.newPage({viewport:{width:1200,height:630}});
await p.setContent(`<!doctype html><meta charset=utf-8><style>
@font-face{font-family:IS;src:url(${d('media/instrument-serif-regular.woff2','font/woff2')})}
@font-face{font-family:IS;font-style:italic;src:url(${d('media/instrument-serif-italic.woff2','font/woff2')})}
@font-face{font-family:Inter;font-weight:100 900;src:url(${d('media/inter-var-latin.woff2','font/woff2')})}
*{box-sizing:border-box}body{margin:0;width:1200px;height:630px;background:#fff;color:#211613;font-family:Inter;position:relative;overflow:hidden}
.b{position:absolute;left:64px;top:52px;display:flex;align-items:center;gap:12px;font-size:25px;font-weight:700;letter-spacing:-.03em}.b img{width:40px}
h1{position:absolute;left:60px;top:178px;margin:0;font:400 92px/.98 IS;letter-spacing:-.02em}h1 em{display:block;color:#c9482a;margin-top:.05em}
p{position:absolute;left:64px;bottom:54px;margin:0;font-size:23px;color:#66574f}
.n{position:absolute;right:36px;top:30px;width:610px;aspect-ratio:1.83/1.62}.n img{position:absolute}
.r{top:1.54%;left:-1.09%;width:102.19%}.c{top:0;width:28.415%;filter:drop-shadow(12px 18px 16px #5a22103d)}.g{top:65.4%;left:8.5%;width:83%;filter:drop-shadow(0 20px 18px #2a0c0466)}
</style><div class=b><img src="${d('favicon.svg','image/svg+xml')}">Omotenashi</div><h1>Eyes on<br>your guests.<em>Details in view.</em></h1><p>For Even G2 smart glasses</p>
<div class=n><img class=r src="${a('noren-rod')}"><img class=c style="left:4.372%" src="${a('noren-left')}"><img class=c style="left:35.792%" src="${a('noren-mid')}"><img class=c style="left:67.213%" src="${a('noren-right')}"><img class=g src="${a('glasses')}"></div>`);
await p.evaluate(()=>document.fonts.ready); await p.evaluate(()=>Promise.all([...document.images].map(i=>i.decode())));
await p.screenshot({path:S+'media/art/social-noren.jpg',type:'jpeg',quality:88});
await b.close(); console.log('social card written');
