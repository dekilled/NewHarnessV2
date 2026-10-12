"""SFW / NSFW profiles (nsfw_profile.py): conversations and memories of one never show in the other;
going to NSFW asks for the password; the Emma's personality follows the profile. Live backend."""
import os
import uuid

import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://127.0.0.1:8001").rstrip("/")
API = f"{BASE_URL}/api"
FAKE = os.environ.get("FAKE_PROVIDER_URL", "http://127.0.0.1:8765")
PASSWORD = os.environ.get("ADMIN_PASSWORD", "")


@pytest.fixture(scope="module")
def api():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json", "Origin": BASE_URL})
    r = s.post(f"{API}/auth/login", json={"email": os.environ.get("ADMIN_EMAIL", "admin@harness.app"), "password": PASSWORD}, timeout=15)
    if r.status_code != 200:
        pytest.skip(f"login: {r.status_code}")
    yield s
    s.post(f"{API}/profile", json={"nsfw": False})  # leave it as the app opens


def to_nsfw(api):
    r = api.post(f"{API}/profile", json={"nsfw": True, "password": PASSWORD})
    assert r.status_code == 200 and r.json()["nsfw"] is True, r.text


def ids(api, path, **params):
    return {x["id"] for x in api.get(f"{API}{path}", params=params).json()}


def test_profiles_never_mix(api):
    api.post(f"{API}/profile", json={"nsfw": False})
    sfw = api.post(f"{API}/sessions", json={"project_id": None, "mode": "chat", "title": "sfw " + uuid.uuid4().hex[:6]}).json()
    assert sfw["nsfw"] is False
    assert api.post(f"{API}/profile", json={"nsfw": True, "password": "errada"}).status_code == 403  # the password is needed
    assert api.get(f"{API}/profile").json()["nsfw"] is False
    to_nsfw(api)
    hot = api.post(f"{API}/sessions", json={"project_id": None, "mode": "chat", "title": "nsfw " + uuid.uuid4().hex[:6]}).json()
    assert hot["nsfw"] is True
    listed = ids(api, "/sessions", project_id="none")
    assert hot["id"] in listed and sfw["id"] not in listed
    assert api.get(f"{API}/sessions/{sfw['id']}/messages").status_code == 404  # as if it didn't exist
    # back to SFW: free, and the other way round
    assert api.post(f"{API}/profile", json={"nsfw": False}).json()["nsfw"] is False
    listed = ids(api, "/sessions", project_id="none")
    assert sfw["id"] in listed and hot["id"] not in listed
    assert api.get(f"{API}/sessions/{hot['id']}/messages").status_code == 404
    assert api.delete(f"{API}/sessions/{hot['id']}").status_code == 404  # not even deletable from here
    to_nsfw(api)
    api.delete(f"{API}/sessions/{hot['id']}")
    api.post(f"{API}/profile", json={"nsfw": False})
    api.delete(f"{API}/sessions/{sfw['id']}")


def test_memories_and_search_follow_the_profile(api):
    p = api.post(f"{API}/projects", json={"name": "Perfil teste", "folder": f"profile-test-{uuid.uuid4().hex[:6]}"}).json()
    try:
        api.post(f"{API}/profile", json={"nsfw": False})
        m1 = api.post(f"{API}/projects/{p['id']}/memories", json={"kind": "fact", "content": "gosta de café"}).json()
        to_nsfw(api)
        m2 = api.post(f"{API}/projects/{p['id']}/memories", json={"kind": "preference", "content": "fantasia secreta"}).json()
        assert ids(api, f"/projects/{p['id']}/memories") == {m2["id"]}
        word = "zebrafoo" + uuid.uuid4().hex[:5]
        s = api.post(f"{API}/sessions", json={"project_id": None, "mode": "chat", "title": f"busca {word}"}).json()
        assert any(h["session_id"] == s["id"] for h in api.get(f"{API}/search", params={"q": word}).json())
        api.post(f"{API}/profile", json={"nsfw": False})
        assert ids(api, f"/projects/{p['id']}/memories") == {m1["id"]}
        assert api.delete(f"{API}/memories/{m2['id']}").status_code == 404
        assert not any(h["session_id"] == s["id"] for h in api.get(f"{API}/search", params={"q": word}).json())
        to_nsfw(api)
        api.delete(f"{API}/sessions/{s['id']}")
    finally:
        api.post(f"{API}/profile", json={"nsfw": False})
        api.delete(f"{API}/projects/{p['id']}")


def test_personality_follows_the_profile(api):
    old = api.get(f"{API}/settings").json()
    api.put(f"{API}/settings", json={"personality": "PERSONA-NSFW-XYZ", "personality_sfw": "PERSONA-SFW-XYZ"})
    try:
        for on, mark, other in ((False, "PERSONA-SFW-XYZ", "PERSONA-NSFW-XYZ"), (True, "PERSONA-NSFW-XYZ", "PERSONA-SFW-XYZ")):
            if on:
                to_nsfw(api)
            else:
                api.post(f"{API}/profile", json={"nsfw": False})
            sid = api.post(f"{API}/sessions", json={"project_id": None, "mode": "chat"}).json()["id"]
            r = api.post(f"{API}/sessions/{sid}/chat", json={"content": "oi", "use_rag": False}, stream=True, timeout=60)
            for _ in r.iter_lines():
                pass
            last = [x for x in requests.get(f"{FAKE}/__last", timeout=5).json() if x.get("path") == "chat"]
            if not last:
                pytest.skip("sem o provider falso")
            system = last[-1]["body"]["messages"][0]["content"]
            assert mark in system and other not in system
            api.delete(f"{API}/sessions/{sid}")
    finally:
        api.post(f"{API}/profile", json={"nsfw": False})
        api.put(f"{API}/settings", json={"personality": old.get("personality", ""), "personality_sfw": old.get("personality_sfw", "")})


def test_boot_opens_in_sfw_unless_locked(api):
    to_nsfw(api)
    assert api.post(f"{API}/profile/boot").json()["nsfw"] is False
    api.put(f"{API}/settings", json={"nsfw_on_start": True})
    try:
        to_nsfw(api)
        assert api.post(f"{API}/profile/boot").json()["nsfw"] is True
    finally:
        api.put(f"{API}/settings", json={"nsfw_on_start": False})
        api.post(f"{API}/profile", json={"nsfw": False})


def test_each_profile_keeps_its_own_texts(api):
    """Switching never blanks the other profile's personality/guidelines: each comes back as it was."""
    old_on = api.get(f"{API}/profile").json()["nsfw"]
    to_nsfw(api)
    keep = api.get(f"{API}/settings").json()
    api.put(f"{API}/settings", json={"personality": "EMMA-PRIVADA", "system_prompt": "REGRAS-PRIVADAS"})
    api.post(f"{API}/profile", json={"nsfw": False})
    try:
        s = api.get(f"{API}/settings").json()
        assert s["profile_nsfw"] is False and s["personality"] == "" and s["system_prompt"] == ""  # never sent in SFW
        api.put(f"{API}/settings", json={"personality_sfw": "EMMA-COMUM", "system_prompt_sfw": "REGRAS-COMUNS"})
        to_nsfw(api)
        s = api.get(f"{API}/settings").json()
        assert s["profile_nsfw"] is True and (s["personality"], s["system_prompt"]) == ("EMMA-PRIVADA", "REGRAS-PRIVADAS")
        assert s["personality_sfw"] == ""  # the other one's left out here too
        api.post(f"{API}/profile", json={"nsfw": False})
        s = api.get(f"{API}/settings").json()
        assert (s["personality_sfw"], s["system_prompt_sfw"]) == ("EMMA-COMUM", "REGRAS-COMUNS")
    finally:
        to_nsfw(api)
        api.put(f"{API}/settings", json={"personality": keep.get("personality", ""), "system_prompt": keep.get("system_prompt", "")})
        api.post(f"{API}/profile", json={"nsfw": False})
        api.put(f"{API}/settings", json={"personality_sfw": "", "system_prompt_sfw": ""})
        if old_on:
            to_nsfw(api)
