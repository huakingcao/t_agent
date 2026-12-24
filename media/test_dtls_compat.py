import unittest
from dtls_compat import RecordBuffer


def record(payload):
    return b"\x16\xfe\xfd" + b"\0" * 8 + len(payload).to_bytes(2, "big") + payload


class RecordTests(unittest.TestCase):
    def test_fragmented_bio_and_coalesced_records_preserve_boundaries(self):
        source = record(b"a" * 800) + record(b"b" * 900) + record(b"c" * 300)
        buffer = RecordBuffer()
        outputs = []
        for offset in range(0, len(source), 1500):
            outputs.extend(buffer.feed(source[offset:offset + 1500]))
        self.assertEqual(outputs, [record(b"a" * 800), record(b"b" * 900), record(b"c" * 300)])
        self.assertFalse(buffer.pending)

    def test_small_chunks_and_partial_header(self):
        buffer = RecordBuffer()
        source = record(b"hello")
        outputs = []
        for byte in source:
            outputs.extend(buffer.feed(bytes([byte])))
        self.assertEqual(outputs, [source])

    def test_oversized_record_is_rejected_without_sending_a_prefix(self):
        with self.assertRaises(ValueError):
            RecordBuffer().feed(record(b"x" * 1200))

    def test_invalid_header_and_unbounded_input_are_rejected(self):
        for source in [b"x" * 20, b"\0" * 65537]:
            with self.assertRaises(ValueError):
                RecordBuffer().feed(source)


if __name__ == "__main__":
    unittest.main()
