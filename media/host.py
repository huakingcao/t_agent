"""Private media worker, reachable only through paired workstation signalling."""
import asyncio
import hmac
import ipaddress
import os
import time
import uuid
import sys
from fractions import Fraction
from aiohttp import web
from aiortc import RTCConfiguration, RTCBundlePolicy, RTCPeerConnection, RTCSessionDescription, RTCRtpSender, VideoStreamTrack
from aiortc.sdp import candidate_from_sdp, SessionDescription as ParsedSdp
from av import VideoFrame
import aiortc.codecs.h264
import mss
from dtls_compat import install
from quality import QualityPolicy
from frame_source import LatestFrameSource
from codec_policy import receiver_preferences
from system_audio import DesktopAudio

install()
aiortc.codecs.h264.PACKET_MAX = 1100
TOKEN = os.environ.get("TARS_MEDIA_TOKEN", "")
if len(TOKEN) != 64:
    raise RuntimeError("Private media authentication required")
if os.environ.get("TARS_MEDIA_TEST_ISOLATED") == "true" and os.environ.get("DISPLAY") not in (":95", ":96", ":97", ":98", ":99"):
    raise RuntimeError("Test media must use an owned isolated display")
private_ip = os.environ.get("TARS_MEDIA_PRIVATE_IP")
if private_ip:
    if ipaddress.ip_address(private_ip) not in ipaddress.ip_network("100.64.0.0/10"):
        raise RuntimeError("Private media address must belong to the workstation VPN")
    import aioice.ice
    aioice.ice.get_host_addresses = lambda use_ipv4, use_ipv6: [private_ip]

peers = {}
tasks = {}
tracks = {}
audio_tracks = {}

@web.middleware
async def authentication(request, handler):
    if not hmac.compare_digest(request.headers.get("Authorization", ""), "Bearer " + TOKEN):
        return web.json_response({"error": "Unauthenticated worker request"}, status=401)
    return await handler(request)

def capture(max_width, max_height):
    with mss.mss(with_cursor=sys.platform.startswith("linux")) as screen:
        monitor = screen.monitors[1]
        if monitor["width"] * monitor["height"] > 16 * 1024 * 1024:
            raise ValueError("Display exceeds media capture limit")
        shot = screen.grab(monitor)
    frame = VideoFrame(shot.width, shot.height, "bgra")
    # MSS exposes the owned BGRA bytearray directly; .bgra copies the full desktop again.
    frame.planes[0].update(shot.raw)
    # Each manual preset bounds dimensions and cadence; hardware encoding remains a separate gate.
    scale = min(1, max_width / shot.width, max_height / shot.height)
    width, height = max(2, int(shot.width * scale) // 2 * 2), max(2, int(shot.height * scale) // 2 * 2)
    return frame.reformat(width=width, height=height, format="yuv420p")

class DesktopVideo(VideoStreamTrack):
    def __init__(self, quality, epoch=None):
        super().__init__()
        self.policy = QualityPolicy(quality, time.monotonic())
        self.sender = None
        self.feedback_at = 0
        self.start = epoch
        async def next_capture(width, height):
            return await asyncio.to_thread(capture, width, height)
        self.presentation_paused = False
        self.source = LatestFrameSource(next_capture, lambda: (*self.policy.preset[:2], 2) if self.presentation_paused else self.policy.preset)
        self.feedback = None
        self.feedback_count = 0
        self.frames = 0
        self.codec = None
        self.quality_sequence = 0

    async def recv(self):
        loop = asyncio.get_running_loop()
        stamp = loop.time()
        if self.start is None:
            self.start = stamp
        if self.sender and not self.presentation_paused and not self.policy.quality and stamp - self.feedback_at >= 2:
            self.feedback_at = stamp
            stats = await self.sender.getStats()
            for report in stats.values():
                if report.type == "remote-inbound-rtp" and report.kind == "video":
                    self.feedback_count += 1
                    self.feedback = {"fractionLost": report.fractionLost / 256, "rtt": report.roundTripTime}
                    self.policy.sample(report.timestamp, report.fractionLost / 256, report.roundTripTime, stamp)
        frame, stamp = await self.source.get()
        frame.pts, frame.time_base = int((stamp-self.start)*90000), Fraction(1,90000)
        self.frames += 1
        return frame

    def stop(self):
        self.source.close()
        super().stop()

async def close_peer(peer_id):
    audio = audio_tracks.pop(peer_id, None)
    if audio:
        await audio.aclose()
    track = tracks.pop(peer_id, None)
    if track:
        track.stop()
    peer = peers.pop(peer_id, None)
    timer = tasks.pop(peer_id, None)
    if timer and timer is not asyncio.current_task():
        timer.cancel()
    if peer:
        await peer.close()

async def offer(request):
    try:
        body = await request.json()
        if not isinstance(body, dict) or body.get("type") != "offer" or not isinstance(body.get("sdp"), str) or not 1 <= len(body["sdp"]) <= 200000:
            raise ValueError()
        audio_requested = body.get("audio", False)
        audio_enabled = body.get("audioEnabled", True)
        if type(audio_requested) is not bool or type(audio_enabled) is not bool:
            raise ValueError()
        quality = body.get("quality", 0)
        if type(quality) is not int or quality not in range(4):
            raise ValueError()
        candidates = body.get("candidates")
        if not isinstance(candidates, list) or len(candidates) > 32 or any(not isinstance(c, dict) or not isinstance(c.get("candidate"), str) or len(c["candidate"]) > 2048 or not isinstance(c.get("sdpMid"), str) or len(c["sdpMid"]) > 64 or type(c.get("sdpMLineIndex")) is not int or not 0 <= c["sdpMLineIndex"] <= 16 for c in candidates):
            raise ValueError()
    except (ValueError, TypeError):
        return web.json_response({"error": "Invalid media negotiation"}, status=400)
    if len(peers) >= 2:
        return web.json_response({"error": "Media peer capacity reached"}, status=503)
    peer_id = str(uuid.uuid4())
    peer = RTCPeerConnection(RTCConfiguration(iceServers=[], bundlePolicy=RTCBundlePolicy.MAX_BUNDLE))
    peers[peer_id] = peer
    @peer.on("connectionstatechange")
    async def changed():
        if peer.connectionState in ("failed", "closed"):
            await close_peer(peer_id)
    try:
        async with asyncio.timeout(20):
            epoch = time.monotonic()
            track = DesktopVideo(quality, epoch)
            tracks[peer_id] = track
            sender = peer.addTrack(track)
            track.sender = sender
            remote = ParsedSdp.parse(body["sdp"])
            if audio_requested and any(section.kind == "audio" and section.port != 0 and section.direction in ("recvonly", "sendrecv") for section in remote.media):
                audio = DesktopAudio(epoch, enabled=audio_enabled)
                audio_tracks[peer_id] = audio
                peer.addTrack(audio)
            offered = [codec for section in remote.media if section.kind == "video" and section.port != 0
                       for codec in section.rtp.codecs]
            codecs = receiver_preferences(RTCRtpSender.getCapabilities("video").codecs, offered)
            for transceiver in peer.getTransceivers():
                if transceiver.sender == sender:
                    transceiver.setCodecPreferences(codecs)
            await peer.setRemoteDescription(RTCSessionDescription(sdp=body["sdp"], type="offer"))
            for value in candidates:
                candidate = candidate_from_sdp(value["candidate"].removeprefix("candidate:"))
                candidate.sdpMid = value["sdpMid"]
                candidate.sdpMLineIndex = value["sdpMLineIndex"]
                await peer.addIceCandidate(candidate)
            await peer.addIceCandidate(None)
            await peer.setLocalDescription(await peer.createAnswer())
            negotiated = ParsedSdp.parse(peer.localDescription.sdp)
            track.codec = next((codec.mimeType for section in negotiated.media if section.kind == "video"
                                for codec in section.rtp.codecs if codec.mimeType.lower() != "video/rtx"), None)
        async def expire():
            await asyncio.sleep(20)
            if peer.connectionState != "connected":
                await close_peer(peer_id)
            else:
                await asyncio.sleep(3600)
                await close_peer(peer_id)
        task = asyncio.create_task(expire())
        tasks[peer_id] = task
        task.add_done_callback(lambda done: tasks.pop(peer_id, None) if tasks.get(peer_id) is done else None)
        return web.json_response({"peerId": peer_id, "type": "answer", "sdp": peer.localDescription.sdp, "audio": peer_id in audio_tracks, "qualityControl": True})
    except (Exception, asyncio.CancelledError) as error:
        await close_peer(peer_id)
        if isinstance(error, asyncio.CancelledError):
            raise
        return web.json_response({"error": "Invalid media negotiation"}, status=400)

async def close(request):
    try:
        body = await request.json()
        await close_peer(body.get("peerId"))
        return web.json_response({"ok": True})
    except (ValueError, TypeError, AttributeError):
        return web.json_response({"error": "Invalid close request"}, status=400)

async def audio_control(request):
    try:
        value = await request.json()
        if (not isinstance(value, dict) or not isinstance(value.get('peerId'), str)
                or type(value.get('enabled')) is not bool or type(value.get('sequence')) is not int
                or not 1 <= value['sequence'] <= 2147483647):
            raise ValueError()
        track = audio_tracks.get(value['peerId'])
        if track is None or track.closed:
            return web.json_response({'error': 'Audio peer unavailable'}, status=404)
        await track.set_enabled(value['enabled'], value['sequence'])
        return web.json_response({'enabled': track.enabled, 'sequence': track.sequence})
    except (ValueError, TypeError):
        return web.json_response({'error': 'Invalid audio control'}, status=400)

async def quality_control(request):
    try:
        value = await request.json()
        if (not isinstance(value, dict) or not isinstance(value.get('peerId'), str)
                or type(value.get('quality')) is not int or value['quality'] not in range(4)
                or type(value.get('paused', False)) is not bool
                or type(value.get('sequence')) is not int or not 1 <= value['sequence'] <= 2147483647):
            raise ValueError()
        track = tracks.get(value['peerId'])
        if track is None or track.readyState != 'live':
            return web.json_response({'error': 'Video peer unavailable'}, status=404)
        if value['sequence'] > track.quality_sequence:
            if track.policy.quality != value['quality']:
                track.policy = QualityPolicy(value['quality'], time.monotonic())
            track.presentation_paused = value.get('paused', False)
            track.quality_sequence = value['sequence']
        return web.json_response({'quality': track.policy.quality, 'sequence': track.quality_sequence, 'paused': track.presentation_paused})
    except (ValueError, TypeError):
        return web.json_response({'error': 'Invalid quality control'}, status=400)

async def health(request):
    return web.json_response({"ok": True, "peers": len(peers), "codecs": ["H264", "VP8"], "streams": [
        {"peerId": key, "codec": track.codec, "preset": track.policy.preset, "level": track.policy.level,
         "quality": track.policy.quality, "feedbackCount": track.feedback_count,
         "feedback": track.feedback, "frames": track.frames,
         "audio": {"status": audio_tracks[key].status, "frames": audio_tracks[key].frames, "dropped": audio_tracks[key].dropped, "restarts": audio_tracks[key].restarts} if key in audio_tracks else {"status": "disabled"},
         "captureFrames": track.source.captured, "replacedFrames": track.source.replaced}
        for key, track in tracks.items()]})

async def shutdown(app):
    pending = list(tasks.values())
    for task in pending:
        task.cancel()
    await asyncio.gather(*pending, return_exceptions=True)
    tasks.clear()
    await asyncio.gather(*(close_peer(key) for key in list(peers)))

def create_app():
    app = web.Application(client_max_size=256000, middlewares=[authentication])
    app.router.add_get("/health", health)
    app.router.add_post("/offer", offer)
    app.router.add_post("/close", close)
    app.router.add_post("/audio", audio_control)
    app.router.add_post("/quality", quality_control)
    app.on_shutdown.append(shutdown)
    return app

app = create_app()
if __name__ == "__main__":
    web.run_app(app, host="127.0.0.1", port=int(os.environ["TARS_MEDIA_PORT"]), access_log=None, print=None)
