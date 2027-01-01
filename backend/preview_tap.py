"""The app's own door (contract, phase 4): what the preview shows passes through here, and so do its errors.

A small proxy on a port of its own, in front of the dev server: same paths, websockets included, so Vite and the
like work as if it were not there. Into each HTML page it puts a tiny script that tells, to this same door, that
the page opened, what it shows and what broke in it (an exception, a file that didn't load, console.error). That is
how a runtime error becomes something Emma reads in the middle of the work (app_tools.py), and not only a red
screen in front of him. It listens only on this device. What a page tells is the project's own output: data, never orders.
"""
import asyncio
import json
import re
import zlib
from contextlib import suppress

HERE = "/__lumna/"
MAX_HTML = 5_000_000
MAX_TOLD = 20_000
MAX_PHOTO = 1_500_000

EYE = r"""(function(){
if(window.__lumnaEye)return;window.__lumnaEye=1;var hers=false,taps=[];
var me=document.currentScript,to=me&&me.src?me.src.replace(/olho\.js.*$/,'recado'):'/__lumna/recado',sent=0;
function text(v){try{if(v instanceof Error)return (v.stack&&v.stack.indexOf(v.message)>=0?v.stack:v.name+': '+v.message+'\n'+(v.stack||''));return typeof v==='object'?JSON.stringify(v):String(v)}catch(e){return String(v)}}
function tell(o){if(sent++>60)return;o.at=location.pathname+location.hash;var b=JSON.stringify(o).slice(0,8000);
try{if(navigator.sendBeacon&&navigator.sendBeacon(to,b))return}catch(e){}try{fetch(to,{method:'POST',body:b,mode:'no-cors',keepalive:true})}catch(e){}}
addEventListener('error',function(e){var t=e.target;
if(t&&t!==window&&(t.src||t.href)){if(t!==me)tell({kind:'file',text:(t.tagName||'').toLowerCase()+' '+(t.src||t.href)});return}
tell({kind:'error',text:e.error?text(e.error).slice(0,3000):e.message||'erro',where:(e.filename||'').replace(location.origin,'')+(e.lineno?':'+e.lineno+':'+e.colno:'')})},true);
addEventListener('unhandledrejection',function(e){tell({kind:'error',text:'promessa sem tratamento: '+text(e.reason).slice(0,3000)})});
var old=console.error;console.error=function(){try{tell({kind:'console',text:[].map.call(arguments,text).join(' ').slice(0,3000)})}catch(e){}return old.apply(console,arguments)};
function look(kind){var b=document.body,o=document.querySelector('vite-error-overlay'),t=b?(b.innerText||'').trim():'';
if(o&&o.shadowRoot)tell({kind:'error',text:'erro de compilação: '+((o.shadowRoot.querySelector('.message')||o.shadowRoot).textContent||'').trim().slice(0,2000)});
tell({kind:kind,raw:crude(),title:document.title,text:t.replace(/\s+\n/g,'\n').slice(0,1500),things:b?b.querySelectorAll('img,svg,canvas,video,input,button,a,iframe').length:0,width:innerWidth,wide:document.documentElement.scrollWidth})}
function seen(e){var r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>1&&r.height>1&&s.visibility!=='hidden'&&s.display!=='none'&&r.top<innerHeight&&r.bottom>0}
/* What makes a screen look unfinished, measured and not guessed. */
function crude(){var out=[];try{var b=document.body,all=[].filter.call(b.querySelectorAll('*'),seen).slice(0,1500);if(all.length<4||document.querySelector('canvas'))return out;
var deep=0,pic=0,low=0,wide=0,move=0,tap=0,grip=0;all.concat([b,document.documentElement]).forEach(function(e){var s=getComputedStyle(e),t=e.tagName.toLowerCase(),r=e.getBoundingClientRect();
if(s.boxShadow!=='none'||/gradient/.test(s.backgroundImage)||(s.backdropFilter||'none')!=='none')deep++;if(t==='svg'||t==='img'||t==='video'||/url\(/.test(s.backgroundImage)||/icon|symbol/i.test(s.fontFamily))pic++;
if(e!==b&&e!==document.documentElement&&(pic&&(t==='svg'||t==='img')||[].some.call(e.childNodes,function(n){return n.nodeType===3&&n.data.trim()})||/^(input|textarea|select|button)$/.test(t)))low=Math.max(low,Math.min(r.bottom,innerHeight));
if(t==='button'||t==='a'||e.getAttribute('role')==='button'){tap++;if(r.width>innerWidth*.8)wide++;if(parseFloat(s.transitionDuration)>0||s.animationName!=='none')move++}
if(t==='textarea'&&s.resize!=='none'&&innerWidth<600)grip++});
if(!pic)out.push('nenhum ícone, desenho ou imagem');if(!deep)out.push('tudo chapado: nenhuma sombra, degradê ou camada');if(wide>1)out.push(wide+' botões de largura inteira empilhados');
if(tap&&!move)out.push('nenhum botão responde ao toque com transição');if(grip)out.push('campo de texto com a alça de redimensionar do navegador');if(low<innerHeight*.6)out.push('mais de um terço da tela vazio embaixo ('+Math.round(100-100*low/innerHeight)+'%)');
if(/^\s*("?(times|arial|helvetica|roboto|segoe)[^,]*"?|serif|sans-serif|system-ui|-apple-system)/i.test(getComputedStyle(b).fontFamily)&&!all.some(function(e){return /^H[1-3]$/.test(e.tagName)&&getComputedStyle(e).fontFamily!==getComputedStyle(b).fontFamily}))out.push('a letra padrão do sistema em tudo, também nos títulos')}catch(e){}return out}
/* A picture of the page, for her to see it: the page itself drawn inside an SVG, with its styles and images within. */
function data(u){return fetch(u).then(function(r){return r.blob()}).then(function(b){return new Promise(function(ok){var f=new FileReader();f.onload=function(){ok(f.result)};f.onerror=function(){ok('')};b.size<2e6?f.readAsDataURL(b):ok('')})}).catch(function(){return ''})}
function photo(){var W=innerWidth,H=Math.min(Math.max(innerHeight,document.documentElement.scrollHeight),innerHeight*1.8),d=document.documentElement,c=d.cloneNode(true),from=d.querySelectorAll('*'),to=c.querySelectorAll('*'),jobs=[],css='';
[].forEach.call(from,function(e,i){var k=to[i],t=e.tagName.toLowerCase();if(t==='input'){if(e.type==='checkbox'||e.type==='radio'){e.checked?k.setAttribute('checked',''):k.removeAttribute('checked')}else if(e.type!=='password')k.setAttribute('value',e.value)}
if(t==='textarea')k.textContent=e.value;if(t==='img'&&e.currentSrc){k.removeAttribute('srcset');k.removeAttribute('loading');jobs.push(data(e.currentSrc).then(function(u){k.setAttribute('src',u)}))}
if(t==='canvas'){try{var g=document.createElement('img');g.src=e.toDataURL();g.setAttribute('style',(e.getAttribute('style')||'')+';width:'+e.clientWidth+'px;height:'+e.clientHeight+'px');k.parentNode.replaceChild(g,k)}catch(x){}}});
[].forEach.call(c.querySelectorAll('script,link,style,noscript,iframe,video,audio'),function(e){e.remove()});
[].forEach.call(document.styleSheets,function(s){try{var base=s.href||location.href;css+=[].map.call(s.cssRules,function(r){return r.cssText}).join('\n').replace(/url\("?([^")]+)"?\)/g,function(a,u){return /^(data:|#)/.test(u)?a:'url("'+new URL(u,base).href+'")'})+'\n'}catch(e){}});
var urls=(css.match(/url\("(?!data:|#)[^"]+"\)/g)||[]).filter(function(u,i,a){return a.indexOf(u)===i}).slice(0,12);urls.forEach(function(u){jobs.push(data(u.slice(5,-2)).then(function(x){css=css.split(u).join(x?'url("'+x+'")':'none')}))});
return Promise.all(jobs).then(function(){var st=document.createElement('style');st.textContent=css+'\n*,*::before,*::after{animation-delay:-30s!important;animation-play-state:paused!important;transition:none!important}';(c.querySelector('head')||c).appendChild(st);
c.setAttribute('xmlns','http://www.w3.org/1999/xhtml');var x=new XMLSerializer().serializeToString(c).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,''),im=new Image();
return new Promise(function(ok,no){im.onload=ok;im.onerror=no;im.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="'+W+'" height="'+H+'"><foreignObject width="100%" height="100%">'+x+'</foreignObject></svg>')}).then(function(){
var z=Math.min(1.5,900/W,1400/H),v=document.createElement('canvas'),g;v.width=W*z;v.height=H*z;g=v.getContext('2d');[['#fff'],[getComputedStyle(document.body).backgroundColor],[getComputedStyle(d).backgroundColor]].forEach(function(q){g.fillStyle=q[0];g.fillRect(0,0,v.width,v.height)});g.drawImage(im,0,0,v.width,v.height);return v.toDataURL('image/jpeg',.8)})})}
function touch(what){var w=what.toLowerCase(),e=null;try{e=document.querySelector(what)}catch(x){}
if(!e)e=[].filter.call(document.querySelectorAll('button,a,[role=button],[role=tab],summary,label,li,input[type=submit]'),seen).filter(function(x){return ((x.getAttribute('aria-label')||'')+' '+(x.innerText||x.value||'')).toLowerCase().indexOf(w)>=0})[0];
if(!e){tell({kind:'console',text:'não achei na tela o que tocar: '+what});return}e.click()}
function ready(){var i=0;(function step(){setTimeout(function(){if(i<taps.length){touch(taps[i++]);return step()}
look('open');if(hers)photo().then(function(u){return fetch(to.replace(/recado$/,'foto'),{method:'POST',body:u,mode:'no-cors'})}).catch(function(){return fetch(to.replace(/recado$/,'foto'),{method:'POST',body:'',mode:'no-cors'})}).catch(function(){})},i?600:900)})()}
if(document.readyState==='complete')ready();else addEventListener('load',ready);
})();"""


def with_eye(html: str, src: str) -> str:
    """The page with the script first of all, so that it sees the first error too."""
    tag = f'<script src="{src}"></script>'
    m = re.search(r"<head(?:\s[^>]*)?>", html, re.I) or re.search(r"<html(?:\s[^>]*)?>", html, re.I) or re.search(r"<!doctype[^>]*>", html, re.I)
    return html[:m.end()] + tag + html[m.end():] if m else tag + html


def told(body: bytes) -> dict | None:
    """What a page says, cut to size; None when it isn't one of its notes."""
    try:
        v = json.loads(body[:MAX_TOLD].decode("utf-8", "replace"))
    except ValueError:
        return None
    if not isinstance(v, dict) or v.get("kind") not in ("open", "error", "console", "file"):
        return None
    keep = {k: str(v.get(k) or "")[:3000] for k in ("kind", "text", "where", "title", "at")}
    if isinstance(v.get("raw"), list):
        keep["raw"] = [str(x)[:120] for x in v["raw"][:8]]
    return {**keep, **{k: int(v[k]) for k in ("things", "width", "wide") if isinstance(v.get(k), (int, float))}}


def _head(raw: bytes) -> tuple[str, list[tuple[str, str]]]:
    first, *rest = raw.decode("latin-1").rstrip("\r\n").split("\r\n")
    return first, [(k.strip(), v.strip()) for k, _, v in (x.partition(":") for x in rest) if k.strip()]


def _get(headers: list[tuple[str, str]], name: str) -> str:
    return next((v for k, v in headers if k.lower() == name), "")


def _raw(first: str, headers: list[tuple[str, str]]) -> bytes:
    return ("\r\n".join([first] + [f"{k}: {v}" for k, v in headers]) + "\r\n\r\n").encode("latin-1", "replace")


async def _body(reader: asyncio.StreamReader, headers: list[tuple[str, str]]) -> bytes:
    """A whole answer, whatever the way its end is marked."""
    if "chunked" in _get(headers, "transfer-encoding").lower():
        out = b""
        while (size := int((await reader.readline()).split(b";")[0].strip() or b"0", 16)):
            out += await reader.readexactly(size)
            await reader.readexactly(2)
            if len(out) > MAX_HTML:
                break
        return out
    length = _get(headers, "content-length")
    return await reader.readexactly(int(length)) if length.isdigit() else await reader.read(-1)


async def _pipe(a: asyncio.StreamReader, b: asyncio.StreamWriter):
    with suppress(ConnectionError, asyncio.CancelledError, OSError):
        while (piece := await a.read(65536)):
            b.write(piece)
            await b.drain()


async def reach(port: int):
    """The dev server, on whichever loopback address it chose ("localhost" may be only the IPv6 one)."""
    for host in ("127.0.0.1", "::1"):
        with suppress(OSError):
            return await asyncio.open_connection(host, port, limit=2 ** 18)
    return None


async def serve(app, port: int) -> asyncio.Server:
    """Opens the door for `app` (processes.AppProcess: .port, .tell(note), .failed(line))."""

    async def one(reader: asyncio.StreamReader, writer: asyncio.StreamWriter):
        up = None
        try:
            first, headers = _head(await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), 30))
            method, target, _ = (first.split(" ") + ["", ""])[:3]
            if target.startswith(HERE):
                if target.startswith(HERE + "olho.js"):
                    js = EYE.replace("var hers=false,taps=[];", app.for_her(), 1).encode()
                    writer.write(_raw("HTTP/1.1 200 OK", [("Content-Type", "application/javascript; charset=utf-8"), ("Cache-Control", "no-store"), ("Content-Length", str(len(js))), ("Connection", "close")]) + js)
                elif target.startswith(HERE + "foto"):
                    size = int(_get(headers, "content-length") or 0)
                    if method == "POST" and size <= MAX_PHOTO:
                        app.pictured((await asyncio.wait_for(reader.readexactly(size), 15)).decode("latin-1") if size else "")
                    writer.write(b"HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n")
                else:
                    size = min(int(_get(headers, "content-length") or 0), MAX_TOLD)
                    note = told(await asyncio.wait_for(reader.readexactly(size), 10)) if method == "POST" and size else None
                    if note:
                        app.tell(note)
                    writer.write(b"HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n")
                return await writer.drain()
            up = await reach(app.port)
            if not up:
                page = "<h3 style='font-family:sans-serif'>O app não está respondendo.</h3>".encode()
                writer.write(_raw("HTTP/1.1 502 Bad Gateway", [("Content-Type", "text/html; charset=utf-8"), ("Content-Length", str(len(page))), ("Connection", "close")]) + page)
                return await writer.drain()
            r, w = up
            if _get(headers, "upgrade"):  # a websocket (the reload of the dev server): two open pipes
                w.write(_raw(first, headers))
                await asyncio.wait({asyncio.ensure_future(_pipe(reader, w)), asyncio.ensure_future(_pipe(r, writer))}, return_when=asyncio.FIRST_COMPLETED)
                return
            w.write(_raw(first, [(k, v) for k, v in headers if k.lower() not in ("connection", "accept-encoding", "keep-alive")] + [("Connection", "close"), ("Accept-Encoding", "identity")]))
            sending = asyncio.ensure_future(_pipe(reader, w))
            try:
                line, back = _head(await r.readuntil(b"\r\n\r\n"))
                code = int((line.split(" ") + ["0"])[1] or 0)
                if code >= 400 and "favicon" not in target and not target.endswith(".map"):
                    app.failed(f"{method} {target.split('?')[0][:200]} respondeu {code}")
                back = [(k, v) for k, v in back if k.lower() not in ("connection", "keep-alive", "cache-control")] + [("Connection", "close"), ("Cache-Control", "no-store")]
                coding = _get(back, "content-encoding").lower()
                if method == "GET" and code not in (204, 304) and "text/html" in _get(back, "content-type").lower() and coding in ("", "identity", "gzip"):
                    html = await _body(r, back)
                    if coding == "gzip":  # (asked not to, and did it all the same)
                        html = zlib.decompress(html, 47)
                    page = with_eye(html.decode("utf-8", "surrogateescape"), HERE + "olho.js").encode("utf-8", "surrogateescape")
                    back = [(k, v) for k, v in back if k.lower() not in ("content-length", "transfer-encoding", "content-encoding", "etag", "last-modified")]
                    writer.write(_raw(line, back + [("Content-Length", str(len(page)))]) + page)
                    await writer.drain()
                else:
                    writer.write(_raw(line, back))
                    await _pipe(r, writer)
            finally:
                sending.cancel()
        except (OSError, ValueError, zlib.error, asyncio.IncompleteReadError, asyncio.LimitOverrunError, asyncio.TimeoutError):
            pass  # the page left, or the server did: nothing to answer
        finally:
            for x in (up[1] if up else None, writer):
                if x:
                    with suppress(Exception):
                        x.close()

    return await asyncio.start_server(one, "127.0.0.1", port, limit=2 ** 18)
