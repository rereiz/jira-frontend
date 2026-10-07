import asyncio
import os
import time
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.staticfiles import StaticFiles

import claude_term

ALLOWED_PREFIXES = ("rest/api/3/", "rest/agile/1.0/")
META_ENDPOINTS = {
    "myself": "rest/api/3/myself",
    "projects": "rest/api/3/project/search?maxResults=100",
    "statuses": "rest/api/3/status",
    "priorities": "rest/api/3/priority/search?maxResults=100",
    "issueTypes": "rest/api/3/issuetype",
    "fields": "rest/api/3/field",
    "labels": "rest/api/3/label?maxResults=1000",
    "filters": "rest/api/3/filter/my",
}
META_TTL = 600
_meta = {"at": 0.0, "data": None}


@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        site, email, token = (os.environ[k] for k in ("JIRA_SITE", "JIRA_EMAIL", "JIRA_API_TOKEN"))
    except KeyError as e:
        raise RuntimeError(f"missing env var {e.args[0]}; see .env.example") from None
    app.state.client = httpx.AsyncClient(
        base_url=site.rstrip("/") + "/",
        auth=(email, token),
        headers={"Accept": "application/json"},
        timeout=30,
    )
    yield
    await app.state.client.aclose()


app = FastAPI(lifespan=lifespan)
app.include_router(claude_term.router)


async def jira(client: httpx.AsyncClient, method: str, url: str, **kw) -> httpx.Response:
    r = await client.request(method, url, **kw)
    if r.status_code in (429, 503):
        await asyncio.sleep(min(float(r.headers.get("Retry-After", "1")), 10))
        r = await client.request(method, url, **kw)
    return r


@app.api_route("/api/jira/{path:path}", methods=["GET", "POST", "PUT", "DELETE"])
async def proxy(path: str, request: Request):
    if not path.startswith(ALLOWED_PREFIXES):
        raise HTTPException(404, "path not proxied")
    r = await jira(
        request.app.state.client,
        request.method,
        path,
        params=request.query_params,
        content=await request.body(),
        headers={"Content-Type": request.headers.get("content-type", "application/json")},
    )
    return Response(r.content, r.status_code, media_type=r.headers.get("content-type"))


@app.get("/api/meta")
async def meta(request: Request, refresh: bool = False):
    if refresh or _meta["data"] is None or time.time() - _meta["at"] > META_TTL:
        client = request.app.state.client
        responses = await asyncio.gather(*(jira(client, "GET", u) for u in META_ENDPOINTS.values()))
        data = {}
        for name, r in zip(META_ENDPOINTS, responses):
            if r.is_error:
                raise HTTPException(r.status_code, f"{name}: {r.text}")
            body = r.json()
            data[name] = body["values"] if isinstance(body, dict) and "values" in body else body
        _meta.update(at=time.time(), data=data)
    return _meta["data"]


dist = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if dist.is_dir():
    app.mount("/", StaticFiles(directory=dist, html=True))
