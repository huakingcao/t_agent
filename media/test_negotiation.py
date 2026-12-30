"""Real SDP negotiation without accessing any desktop or joining a network."""
import os
import secrets
import unittest

os.environ["TARS_MEDIA_TOKEN"] = secrets.token_hex(32)
from aiohttp.test_utils import TestClient, TestServer
from aiortc import RTCConfiguration, RTCPeerConnection, RTCRtpReceiver
from aiortc.sdp import SessionDescription
import host


class NegotiationTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.client = TestClient(TestServer(host.create_app()))
        await self.client.start_server()
        self.peer = RTCPeerConnection(RTCConfiguration(iceServers=[]))

    async def asyncTearDown(self):
        await self.peer.close()
        await self.client.close()

    async def offer(self, name):
        transceiver = self.peer.addTransceiver("video", direction="recvonly")
        codecs = [codec for codec in RTCRtpReceiver.getCapabilities("video").codecs
                  if codec.mimeType.lower() == "video/" + name.lower()]
        transceiver.setCodecPreferences(codecs)
        description = await self.peer.createOffer()
        return {"type": "offer", "sdp": description.sdp, "quality": 0, "candidates": []}

    async def test_real_sdp_codecs_and_failed_negotiation_cleanup(self):
        # One app lifecycle keeps aiortc's event-loop ownership explicit.
        for name in ("VP8", "H264"):
            with self.subTest(codec=name):
                body = await self.offer(name)
                response = await self.client.post('/offer', json=body,
                    headers={"Authorization": "Bearer " + host.TOKEN})
                self.assertEqual(response.status, 200, await response.text())
                answer = await response.json()
                parsed = SessionDescription.parse(answer['sdp'])
                video = next(section for section in parsed.media if section.kind == "video")
                self.assertEqual(video.rtp.codecs[0].mimeType.lower(), "video/" + name.lower())
                self.assertEqual(host.tracks[answer['peerId']].codec.lower(), "video/" + name.lower())
                await host.close_peer(answer['peerId'])
                await self.peer.close()
                self.peer = RTCPeerConnection(RTCConfiguration(iceServers=[]))
        body = await self.offer("VP8")
        body['sdp'] = body['sdp'].replace('VP8/90000', 'UNKNOWN/90000')
        response = await self.client.post('/offer', json=body,
            headers={"Authorization": "Bearer " + host.TOKEN})
        self.assertEqual(response.status, 400)
        self.assertEqual(host.peers, {})
        self.assertEqual(host.tracks, {})
        self.assertEqual(host.tasks, {})

    async def test_audio_is_explicit_receive_only_and_cleaned_with_its_peer(self):
        for enabled in (False, True):
            body = await self.offer('VP8')
            if enabled:
                self.peer.addTransceiver('audio', direction='recvonly')
                body['sdp'] = (await self.peer.createOffer()).sdp
            body['audio'] = enabled
            response = await self.client.post('/offer', json=body,
                headers={'Authorization': 'Bearer ' + host.TOKEN})
            self.assertEqual(response.status, 200, await response.text())
            answer = await response.json()
            self.assertIs(answer['audio'], enabled)
            parsed = SessionDescription.parse(answer['sdp'])
            audio = [section for section in parsed.media if section.kind == 'audio']
            self.assertEqual(len(audio), int(enabled))
            if enabled:
                self.assertEqual(audio[0].direction, 'sendonly')
                self.assertIn('audio/opus', [c.mimeType.lower() for c in audio[0].rtp.codecs])
                track = host.audio_tracks[answer['peerId']]
                self.assertIsNone(track.process)
                control = await self.client.post('/audio', json={
                    'peerId': answer['peerId'], 'enabled': False, 'sequence': 3},
                    headers={'Authorization': 'Bearer ' + host.TOKEN})
                self.assertEqual(await control.json(), {'enabled': False, 'sequence': 3})
                control = await self.client.post('/audio', json={
                    'peerId': answer['peerId'], 'enabled': True, 'sequence': 2},
                    headers={'Authorization': 'Bearer ' + host.TOKEN})
                self.assertEqual(await control.json(), {'enabled': False, 'sequence': 3})
            await host.close_peer(answer['peerId'])
            self.assertEqual(host.audio_tracks, {})
            await self.peer.close()
            self.peer = RTCPeerConnection(RTCConfiguration(iceServers=[]))

    async def test_quality_controls_preserve_peer_audio_and_ignore_stale_sequences(self):
        body = await self.offer('VP8')
        self.peer.addTransceiver('audio', direction='recvonly')
        body.update(sdp=(await self.peer.createOffer()).sdp, audio=True)
        headers = {'Authorization': 'Bearer ' + host.TOKEN}
        response = await self.client.post('/offer', json=body, headers=headers)
        self.assertEqual(response.status, 200)
        answer = await response.json()
        self.assertTrue(answer['qualityControl'])
        key = answer['peerId']
        peer, audio = host.peers[key], host.audio_tracks[key]
        for quality, sequence, expected in [(3, 3, 3), (1, 2, 3), (0, 4, 0)]:
            response = await self.client.post('/quality', json={'peerId': key, 'quality': quality, 'sequence': sequence}, headers=headers)
            self.assertEqual(response.status, 200)
            self.assertEqual((await response.json())['quality'], expected)
            self.assertIs(host.peers[key], peer)
            self.assertIs(host.audio_tracks[key], audio)
        for quality, sequence in [(True, 5), (4, 5), (1, 0), (1, 1.5)]:
            response = await self.client.post('/quality', json={'peerId': key, 'quality': quality, 'sequence': sequence}, headers=headers)
            self.assertEqual(response.status, 400)
        video = host.tracks[key]
        policy, epoch = video.policy, video.start
        for paused, sequence, expected in [(True, 5, True), (False, 4, True), (False, 6, False)]:
            response = await self.client.post('/quality', json={'peerId': key, 'quality': 0, 'sequence': sequence, 'paused': paused}, headers=headers)
            self.assertEqual(response.status, 200)
            self.assertEqual((await response.json())['paused'], expected)
            self.assertIs(video.policy, policy)
            self.assertEqual(video.start, epoch)
            self.assertEqual(video.source.preset()[2], 2 if expected else policy.preset[2])
            self.assertIs(host.audio_tracks[key], audio)
        response = await self.client.post('/quality', json={'peerId': key, 'quality': 0, 'sequence': 7, 'paused': 'false'}, headers=headers)
        self.assertEqual(response.status, 400)
        response = await self.client.post('/quality', json={'peerId': 'unknown', 'quality': 1, 'sequence': 1}, headers=headers)
        self.assertEqual(response.status, 404)
        await host.close_peer(key)

        body = await self.offer('VP8')
        body['audio'] = 'true'
        response = await self.client.post('/offer', json=body,
            headers={'Authorization': 'Bearer ' + host.TOKEN})
        self.assertEqual(response.status, 400)
        self.assertEqual(host.peers, {})


if __name__ == '__main__':
    unittest.main()
