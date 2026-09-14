import os

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

os.environ.update(JIRA_SITE="https://example.atlassian.net", JIRA_EMAIL="a@b.c", JIRA_API_TOKEN="t")

import app as app_module  # noqa: E402

SITE = "https://example.atlassian.net"


@pytest.fixture
def client():
    app_module._meta.update(at=0.0, data=None)
    with TestClient(app_module.app) as c:
        yield c


def test_rejects_paths_outside_allowlist(client):
    assert client.get("/api/jira/rest/api/2/myself").status_code == 404
    assert client.get("/api/jira/secure/admin").status_code == 404


@respx.mock
def test_proxy_forwards_auth_status_and_body(client):
    route = respx.post(f"{SITE}/rest/api/3/search/jql").mock(
        return_value=httpx.Response(400, json={"errorMessages": ["bad jql"]})
    )
    r = client.post("/api/jira/rest/api/3/search/jql", json={"jql": "x"})
    assert r.status_code == 400
    assert r.json() == {"errorMessages": ["bad jql"]}
    sent = route.calls.last.request
    assert sent.headers["Authorization"].startswith("Basic ")
    assert sent.content == b'{"jql":"x"}'


@respx.mock
def test_retries_once_on_429(client):
    route = respx.get(f"{SITE}/rest/api/3/myself").mock(
        side_effect=[
            httpx.Response(429, headers={"Retry-After": "0"}),
            httpx.Response(200, json={"displayName": "T"}),
        ]
    )
    r = client.get("/api/jira/rest/api/3/myself")
    assert r.status_code == 200
    assert r.json()["displayName"] == "T"
    assert route.call_count == 2


@respx.mock
def test_meta_is_cached_and_unwraps_values(client):
    routes = {}
    for name, url in app_module.META_ENDPOINTS.items():
        path = url.split("?")[0]
        body = {"values": [{"n": name}]} if name in ("projects", "priorities", "labels") else [{"n": name}]
        routes[name] = respx.get(f"{SITE}/{path}").mock(return_value=httpx.Response(200, json=body))
    first = client.get("/api/meta").json()
    second = client.get("/api/meta").json()
    assert first == second
    assert first["projects"] == [{"n": "projects"}]
    assert first["fields"] == [{"n": "fields"}]
    assert all(r.call_count == 1 for r in routes.values())
    client.get("/api/meta?refresh=1")
    assert all(r.call_count == 2 for r in routes.values())
