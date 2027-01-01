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

EYE = r"""(function(){
if(window.__lumnaEye)return;window.__lumnaEye=1;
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
tell({kind:kind,title:document.title,text:t.replace(/\s+\n/g,'\n').slice(0,1500),things:b?b.querySelectorAll('img,svg,canvas,video,input,button,a,iframe').length:0,width:innerWidth,wide:document.documentElement.scrollWidth})}
function ready(){setTimeout(function(){look('open')},900)}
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
                    js = EYE.encode()
                    writer.write(_raw("HTTP/1.1 200 OK", [("Content-Type", "application/javascript; charset=utf-8"), ("Cache-Control", "no-store"), ("Content-Length", str(len(js))), ("Connection", "close")]) + js)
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
