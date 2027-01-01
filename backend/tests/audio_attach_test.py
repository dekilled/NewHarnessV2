"""An audio file attached to the chat goes along as what was said in it (media.store_file, voice.transcribe)."""
from media import sniff_audio
from reading_test import API, client  # noqa: F401


def test_audio_is_known_by_its_bytes():
    assert sniff_audio(b"OggS" + b"\0" * 20, "PTT-zap.opus") == "audio/ogg"
    assert sniff_audio(b"ID3\x04", "a.mp3") == sniff_audio(b"\xff\xfb\x90", "a.mp3") == "audio/mpeg"
    assert sniff_audio(b"\xff\xf1\x50", "a.aac") == "audio/aac"
    assert sniff_audio(b"\0\0\0\x20ftypM4A ", "a.m4a") == "audio/mp4"
    assert sniff_audio(b"\0\0\0\x20ftypisom", "filme.mp4") is None
    for other in (b"ola", "ação".encode(), b"%PDF-1.7", b"\x89PNG\r\n\x1a\n", b"", b"\xff\xfeo\0i\0"):
        assert sniff_audio(other, "x.txt") is None


def test_audio_without_a_key_says_what_is_missing(client):
    r = client.post(f"{API}/attachments", files={"file": ("recado.ogg", b"OggS" + b"\0" * 50, "audio/ogg")})
    assert r.status_code == 400 and "Voz" in r.json()["detail"]
