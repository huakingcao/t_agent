"""Bounded DTLS 1.2 compatibility experiment for pinned aiortc 1.14.

OpenSSL's memory BIO is a byte stream. Cutting it at an arbitrary byte count
does not preserve DTLS record boundaries. This adapter never disables peer
fingerprint validation and rejects oversized records instead of slicing them.
"""
from OpenSSL import SSL


class RecordBuffer:
    def __init__(self, payload_limit=1200):
        self.pending = bytearray()
        self.payload_limit = payload_limit

    def feed(self, data):
        if len(self.pending) + len(data) > 65536:
            raise ValueError("DTLS BIO buffer exceeds limit")
        self.pending.extend(data)
        records = []
        while len(self.pending) >= 13:
            if not 20 <= self.pending[0] < 64 or self.pending[1:3] not in (b"\xfe\xff", b"\xfe\xfd"):
                raise ValueError("Unexpected DTLS record framing")
            size = 13 + int.from_bytes(self.pending[11:13], "big")
            if size > self.payload_limit:
                raise ValueError("DTLS record exceeds private-network payload limit")
            if len(self.pending) < size:
                break
            records.append(bytes(self.pending[:size]))
            del self.pending[:size]
        return records


def install():
    from aiortc.rtcdtlstransport import RTCCertificate, RTCDtlsTransport
    if getattr(RTCDtlsTransport, "_agent_compat_installed", False):
        return
    context_original = RTCCertificate._create_ssl_context
    handshake_original = RTCDtlsTransport._do_handshake

    def context(self, srtp_profiles):
        result = context_original(self, srtp_profiles)
        result.set_min_proto_version(0xFEFD)
        result.set_max_proto_version(0xFEFD)
        result.set_options(SSL.OP_NO_QUERY_MTU)
        return result

    async def handshake(self):
        self._ssl.set_options(SSL.OP_NO_QUERY_MTU)
        self._ssl.set_ciphertext_mtu(1200)
        self._agent_record_buffer = RecordBuffer()
        await handshake_original(self)

    async def write(self):
        try:
            data = self._ssl.bio_read(65536)
        except SSL.Error:
            return
        if not data:
            return
        for record in self._agent_record_buffer.feed(data):
            await self.transport._send(record)
            self._RTCDtlsTransport__tx_bytes += len(record)
            self._RTCDtlsTransport__tx_packets += 1

    RTCCertificate._create_ssl_context = context
    RTCDtlsTransport._do_handshake = handshake
    RTCDtlsTransport._write_ssl = write
    RTCDtlsTransport._agent_compat_installed = True
