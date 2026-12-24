"""Isolated media feasibility experiment. Never captures the user's desktop."""
import asyncio
import os
import time
import logging
from aiohttp import web
from aiortc import RTCConfiguration, RTCBundlePolicy, RTCPeerConnection, RTCSessionDescription, RTCRtpSender, VideoStreamTrack
from av import VideoFrame
from aiortc.sdp import candidate_from_sdp
import mss
import aiortc.codecs.h264
import ipaddress
from dtls_compat import install as install_dtls_compat

# aiortc 1.14 does not set DTLS MTU. New OpenSSL defaults can emit a record
# larger than its 1500-byte BIO read, splitting records across UDP datagrams.
# Constrain record size before the handshake; keep certificate verification intact.
install_dtls_compat()
aiortc.codecs.h264.PACKET_MAX = 1100

if os.environ.get("TARS_TEST_ISOLATED_DESKTOP") != "true" or os.environ.get("DISPLAY") != ":98":
    raise RuntimeError("Media prototype requires owned isolated :98 display")

peers = set()
watchdogs = set()
maximum_datagram = 0
logging.basicConfig(level=logging.INFO)
# Emulator-only loopback UDP route experiment; never enabled for product deployments.
if os.environ.get("TARS_POC_ANDROID_EMULATOR") == "true":
    import aioice.ice
    poc_host = os.environ.get("TARS_POC_HOST_IP", "127.0.0.1")
    if os.environ.get("TARS_POC_PRIVATE_NETWORK") == "true" and not ipaddress.ip_address(poc_host) in ipaddress.ip_network("100.64.0.0/10"):
        raise RuntimeError("Private media PoC requires a local Tailscale address")
    aioice.ice.get_host_addresses = lambda use_ipv4, use_ipv6: [poc_host]
    original_send_data = aioice.ice.StunProtocol.send_data
    async def diagnostic_send_data(self, data, addr):
        global maximum_datagram
        maximum_datagram = max(maximum_datagram, len(data))
        if len(data) > 1200:
            raise ValueError("Media datagram exceeds private-network payload budget")
        await original_send_data(self, data, addr)
    aioice.ice.StunProtocol.send_data = diagnostic_send_data



def capture():
    with mss.mss() as screen:
        shot = screen.grab({"left": 0, "top": 0, "width": 1280, "height": 720})
    frame = VideoFrame(shot.width, shot.height, "bgra")
    frame.planes[0].update(shot.bgra)
    return frame.reformat(format="yuv420p")


class IsolatedVideo(VideoStreamTrack):
    async def recv(self):
        pts, base = await self.next_timestamp()
        frame = await asyncio.to_thread(capture)
        frame.pts, frame.time_base = pts, base
        return frame


async def offer(request):
    try:
        body = await request.json()
    except (ValueError, TypeError):
        raise web.HTTPBadRequest()
    if not isinstance(body, dict) or body.get("type") != "offer" or not isinstance(body.get("sdp"),str) or not 1 <= len(body["sdp"]) <= 200000:
        raise web.HTTPBadRequest()
    candidates = body.get("candidates", [])
    if not isinstance(candidates,list) or len(candidates) > 32 or any(not isinstance(v,dict) or not isinstance(v.get("candidate"),str) or len(v["candidate"]) > 2048 for v in candidates):
        raise web.HTTPBadRequest()
    if len(peers) >= 2:
        raise web.HTTPServiceUnavailable()
    peer = RTCPeerConnection(RTCConfiguration(iceServers=[], bundlePolicy=RTCBundlePolicy.MAX_BUNDLE))
    peers.add(peer)
    try:
        async with asyncio.timeout(20):
            response = await negotiate_offer(body, peer)
        async def expire():
            await asyncio.sleep(20)
            if peer.connectionState != "connected":
                await peer.close()
                peers.discard(peer)
        task = asyncio.create_task(expire())
        watchdogs.add(task)
        task.add_done_callback(watchdogs.discard)
        return response
    except (Exception, asyncio.CancelledError) as error:
        await peer.close()
        peers.discard(peer)
        if isinstance(error, asyncio.CancelledError):
            raise
        raise web.HTTPBadRequest(text="Invalid media negotiation") from None


async def negotiate_offer(body, peer):

    @peer.on("connectionstatechange")
    async def changed():
        if peer.connectionState in ("failed", "closed"):
            await peer.close()
            peers.discard(peer)

    @peer.on("datachannel")
    def datachannel(channel):
        @channel.on("message")
        def echo(value):
            # Protocol PoC echoes bounded markers; never arbitrary commands or desktop input.
            if isinstance(value, str) and len(value) <= 1000:
                channel.send(value)

    sender = peer.addTrack(IsolatedVideo())
    codecs = [c for c in RTCRtpSender.getCapabilities("video").codecs if c.mimeType == "video/H264"]
    for transceiver in peer.getTransceivers():
        if transceiver.sender == sender:
            transceiver.setCodecPreferences(codecs)
    await peer.setRemoteDescription(RTCSessionDescription(sdp=body["sdp"], type="offer"))
    for value in body.get("candidates", []):
        candidate = candidate_from_sdp(value["candidate"].removeprefix("candidate:"))
        candidate.sdpMid = value["sdpMid"]
        candidate.sdpMLineIndex = value["sdpMLineIndex"]
        await peer.addIceCandidate(candidate)
    await peer.addIceCandidate(None)
    await peer.setLocalDescription(await peer.createAnswer())
    sdp = peer.localDescription.sdp
    if os.environ.get("TARS_POC_ANDROID_EMULATOR") == "true" and poc_host == "127.0.0.1":
        sdp = sdp.replace("127.0.0.1", "10.0.2.2")
    logging.info("Answer codecs: %s", [line for line in sdp.splitlines() if line.startswith("a=rtpmap:")])
    return web.json_response({"sdp": sdp, "type": peer.localDescription.type})


async def health(_):
    return web.json_response({"stage": "isolated-media-poc", "display": ":98", "peers": len(peers), "maximumDatagram": maximum_datagram})


async def shutdown(_):
    for task in list(watchdogs):
        task.cancel()
    await asyncio.gather(*watchdogs, return_exceptions=True)
    watchdogs.clear()
    await asyncio.gather(*(peer.close() for peer in list(peers)))
    peers.clear()


app = web.Application(client_max_size=250000)
app.router.add_post("/offer", offer)
app.router.add_get("/health", health)
app.on_shutdown.append(shutdown)
class UdpEcho(asyncio.DatagramProtocol):
    def connection_made(self, transport):
        self.transport = transport
    def datagram_received(self, data, addr):
        if data == b"TARS_UDP_POC":
            self.transport.sendto(data, addr)

async def udp_start(app):
    if os.environ.get("TARS_POC_ANDROID_EMULATOR") == "true":
        app["udp"] = (await asyncio.get_running_loop().create_datagram_endpoint(UdpEcho, local_addr=(poc_host,int(os.environ.get("TARS_POC_UDP_PORT","3105")))))[0]
async def udp_close(app):
    if "udp" in app:
        app["udp"].close()
app.on_startup.append(udp_start)
app.on_cleanup.append(udp_close)
web.run_app(app, host="127.0.0.1", port=int(os.environ.get("TARS_POC_SIGNAL_PORT","3104")), access_log=None)
